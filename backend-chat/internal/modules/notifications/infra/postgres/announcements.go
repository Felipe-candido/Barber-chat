package postgres

import (
	"context"
	"errors"
	"time"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

var _ app.AnnouncementStore = (*Announcements)(nil)
var _ app.AnnouncementQueue = (*AnnouncementQueue)(nil)

// Announcements reuses the connection repository's owner-authorized transactions.
type Announcements struct{ owner *Connections }

func NewAnnouncements(owner *Connections) *Announcements { return &Announcements{owner} }

func (s *Announcements) WorkerAvailable(ctx context.Context) (bool, error) {
	return db.New(s.owner.pool).NotificationWorkerAvailable(ctx)
}

func (s *Announcements) Connected(ctx context.Context, scope app.ConnectionScope) (bool, error) {
	connected := false
	err := s.owner.withOwner(ctx, scope, func(q *db.Queries) error {
		r, err := q.ReadWhatsAppConnection(ctx, scope.ShopID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		connected = r.DesiredConnected && domain.ConnectionState(r.State) == domain.ConnectionConnected
		return nil
	})
	return connected, err
}

func (s *Announcements) Create(ctx context.Context, scope app.ConnectionScope, id uuid.UUID, input app.AnnouncementInput, max int) (int, error) {
	count := 0
	err := s.owner.withOwner(ctx, scope, func(q *db.Queries) error {
		busy, err := q.HasSendingWhatsAppAnnouncement(ctx, scope.ShopID)
		if err != nil {
			return err
		}
		if busy {
			return app.ErrAnnouncementBusy
		}
		if input.All {
			total, err := q.CountShopContacts(ctx, scope.ShopID)
			if err != nil {
				return err
			}
			if total > int64(max) {
				return app.ErrAnnouncementTooLarge
			}
		}
		if err := q.CreateWhatsAppAnnouncement(ctx, db.CreateWhatsAppAnnouncementParams{ID: id, ShopID: scope.ShopID, CreatedBy: scope.ActorID, Body: input.Body}); err != nil {
			if isUniqueViolation(err) {
				return app.ErrAnnouncementBusy
			}
			return err
		}
		var n int64
		if input.All {
			n, err = q.AddAllWhatsAppAnnouncementRecipients(ctx, db.AddAllWhatsAppAnnouncementRecipientsParams{AnnouncementID: id, ShopID: scope.ShopID})
		} else {
			n, err = q.AddSelectedWhatsAppAnnouncementRecipients(ctx, db.AddSelectedWhatsAppAnnouncementRecipientsParams{AnnouncementID: id, ShopID: scope.ShopID, Column3: input.CustomerIDs})
		}
		if err != nil {
			return err
		}
		// Every selected contact must belong to this shop; a partial list is refused.
		if n == 0 || (!input.All && n != int64(len(input.CustomerIDs))) {
			if n == 0 {
				return app.ErrAnnouncementNoRecipient
			}
			return app.ErrInvalidAnnouncement
		}
		if n > int64(max) {
			return app.ErrAnnouncementTooLarge
		}
		count = int(n)
		return nil
	})
	return count, err
}

func (s *Announcements) List(ctx context.Context, scope app.ConnectionScope) ([]app.AnnouncementSummary, error) {
	result := []app.AnnouncementSummary{}
	err := s.owner.withOwner(ctx, scope, func(q *db.Queries) error {
		rows, err := q.ListWhatsAppAnnouncements(ctx, scope.ShopID)
		if err != nil {
			return err
		}
		for _, r := range rows {
			item := app.AnnouncementSummary{ID: r.ID, Body: r.Body, State: r.State, CreatedAt: r.CreatedAt.Time.UTC(),
				Total: int(r.Total), Sent: int(r.Sent), Failed: int(r.Failed), Pending: int(r.Pending), Canceled: int(r.Canceled)}
			if r.FinishedAt.Valid {
				finished := r.FinishedAt.Time.UTC()
				item.FinishedAt = &finished
			}
			result = append(result, item)
		}
		return nil
	})
	return result, err
}

func (s *Announcements) Cancel(ctx context.Context, scope app.ConnectionScope, id uuid.UUID) error {
	return s.owner.withOwner(ctx, scope, func(q *db.Queries) error {
		n, err := q.CancelWhatsAppAnnouncement(ctx, db.CancelWhatsAppAnnouncementParams{ShopID: scope.ShopID, ID: id})
		if err != nil {
			return err
		}
		if n != 1 {
			return app.ErrAnnouncementNotFound
		}
		// A recipient already "sending" finishes normally; only waiting ones stop.
		return q.CancelPendingWhatsAppAnnouncementRecipients(ctx, db.CancelPendingWhatsAppAnnouncementRecipientsParams{ShopID: scope.ShopID, AnnouncementID: id})
	})
}

// AnnouncementQueue is the worker side; it is not owner-scoped.
type AnnouncementQueue struct{ pool *pgxpool.Pool }

func NewAnnouncementQueue(pool *pgxpool.Pool) *AnnouncementQueue { return &AnnouncementQueue{pool} }

func (s *AnnouncementQueue) Maintain(ctx context.Context) error {
	q := db.New(s.pool)
	if _, err := q.RecoverStaleWhatsAppAnnouncementSends(ctx); err != nil {
		return err
	}
	_, err := q.CompleteFinishedWhatsAppAnnouncements(ctx)
	return err
}

func (s *AnnouncementQueue) Claim(ctx context.Context, gap time.Duration, dailyLimit int, attempt uuid.UUID) (app.AnnouncementSend, bool, error) {
	if attempt == uuid.Nil || gap < 0 || dailyLimit <= 0 {
		return app.AnnouncementSend{}, false, app.ErrInvalidAnnouncement
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return app.AnnouncementSend{}, false, err
	}
	defer func() {
		c, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(c)
	}()
	q := db.New(tx)
	r, err := q.ClaimNextWhatsAppAnnouncementRecipient(ctx, db.ClaimNextWhatsAppAnnouncementRecipientParams{MinGapSeconds: gap.Seconds(), DailyLimit: int64(dailyLimit)})
	if errors.Is(err, pgx.ErrNoRows) {
		return app.AnnouncementSend{}, false, nil
	}
	if err != nil {
		return app.AnnouncementSend{}, false, err
	}
	n, err := q.StartWhatsAppAnnouncementRecipient(ctx, db.StartWhatsAppAnnouncementRecipientParams{AnnouncementID: r.AnnouncementID, CustomerID: r.CustomerID, AttemptID: pgtype.UUID{Bytes: attempt, Valid: true}})
	if err != nil {
		return app.AnnouncementSend{}, false, err
	}
	if n != 1 {
		return app.AnnouncementSend{}, false, nil
	}
	if err := tx.Commit(ctx); err != nil {
		return app.AnnouncementSend{}, false, err
	}
	return app.AnnouncementSend{AnnouncementID: r.AnnouncementID, CustomerID: r.CustomerID, AttemptID: attempt, Body: r.Body,
		ShopName: r.ShopName, FirstName: r.FirstName, Phone: r.PhoneE164, InstanceName: r.InstanceName}, true, nil
}

func (s *AnnouncementQueue) Finish(ctx context.Context, send app.AnnouncementSend, state, reason string) error {
	switch state {
	case "sent", "failed", "uncertain", "pending":
	default:
		return app.ErrInvalidAnnouncement
	}
	if len(reason) > 40 {
		reason = reason[:40]
	}
	_, err := db.New(s.pool).FinishWhatsAppAnnouncementRecipient(ctx, db.FinishWhatsAppAnnouncementRecipientParams{AnnouncementID: send.AnnouncementID,
		CustomerID: send.CustomerID, AttemptID: pgtype.UUID{Bytes: send.AttemptID, Valid: true}, State: state, Reason: reason})
	return err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
