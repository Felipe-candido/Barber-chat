package application

import (
	"context"
	"errors"
	"log/slog"
	"math/rand/v2"
	"strings"
	"time"
	"unicode"

	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	"github.com/google/uuid"
)

// Announcements are owner-written notices sent from the shop's own WhatsApp to
// contacts the owner chose. The worker sends them one at a time with a random
// gap and a daily cap per shop, because the unofficial WhatsApp connection can
// be banned for bursts. An uncertain send is never retried (no duplicates).
const (
	MaxAnnouncementRecipients = 1000
	AnnouncementDailyLimit    = 300
	AnnouncementMinGap        = 15 * time.Second
	AnnouncementMaxGap        = 30 * time.Second
)

var (
	ErrInvalidAnnouncement     = errors.New("invalid announcement")
	ErrAnnouncementBusy        = errors.New("another announcement is still sending")
	ErrAnnouncementNoRecipient = errors.New("announcement has no recipients")
	ErrAnnouncementTooLarge    = errors.New("announcement has too many recipients")
	ErrAnnouncementNotFound    = errors.New("announcement not found or already finished")
	ErrAnnouncementUnavailable = errors.New("announcement sending unavailable")
)

type AnnouncementInput struct {
	Body        string
	All         bool
	CustomerIDs []uuid.UUID
}

type AnnouncementSummary struct {
	ID                                     uuid.UUID
	Body, State                            string
	CreatedAt                              time.Time
	FinishedAt                             *time.Time
	Total, Sent, Failed, Pending, Canceled int
}

type AnnouncementOverview struct {
	Available     bool
	Connected     bool
	Announcements []AnnouncementSummary
}

type AnnouncementStore interface {
	// Create checks the owner, the one-at-a-time rule and the size limit, and
	// stores the announcement with its recipients in one transaction.
	Create(context.Context, ConnectionScope, uuid.UUID, AnnouncementInput, int) (int, error)
	List(context.Context, ConnectionScope) ([]AnnouncementSummary, error)
	Cancel(context.Context, ConnectionScope, uuid.UUID) error
	Connected(context.Context, ConnectionScope) (bool, error)
	WorkerAvailable(context.Context) (bool, error)
}

type ManageAnnouncements struct {
	store   AnnouncementStore
	enabled bool
}

// enabled means delivery and the automatic worker are configured for this deployment.
func NewManageAnnouncements(store AnnouncementStore, enabled bool) *ManageAnnouncements {
	return &ManageAnnouncements{store, enabled}
}

func (u *ManageAnnouncements) available(ctx context.Context) (bool, error) {
	if u == nil || u.store == nil || !u.enabled {
		return false, nil
	}
	return u.store.WorkerAvailable(ctx)
}

func (u *ManageAnnouncements) Overview(ctx context.Context, scope ConnectionScope) (AnnouncementOverview, error) {
	if u == nil || u.store == nil {
		return AnnouncementOverview{}, ErrAnnouncementUnavailable
	}
	list, err := u.store.List(ctx, scope)
	if err != nil {
		return AnnouncementOverview{}, err
	}
	connected, err := u.store.Connected(ctx, scope)
	if err != nil {
		return AnnouncementOverview{}, err
	}
	available, err := u.available(ctx)
	if err != nil {
		return AnnouncementOverview{}, err
	}
	return AnnouncementOverview{Available: available, Connected: connected, Announcements: list}, nil
}

func (u *ManageAnnouncements) Create(ctx context.Context, scope ConnectionScope, input AnnouncementInput) (uuid.UUID, int, error) {
	if !domain.ValidMessageBody(input.Body, domain.AnnouncementVariables) || input.Body == "" {
		return uuid.Nil, 0, ErrInvalidAnnouncement
	}
	if input.All == (len(input.CustomerIDs) > 0) || len(input.CustomerIDs) > MaxAnnouncementRecipients {
		return uuid.Nil, 0, ErrInvalidAnnouncement
	}
	seen := make(map[uuid.UUID]bool, len(input.CustomerIDs))
	for _, id := range input.CustomerIDs {
		if id == uuid.Nil || seen[id] {
			return uuid.Nil, 0, ErrInvalidAnnouncement
		}
		seen[id] = true
	}
	if u == nil || u.store == nil {
		return uuid.Nil, 0, ErrAnnouncementUnavailable
	}
	// List first: it authorizes the owner before revealing runtime capability.
	if _, err := u.store.List(ctx, scope); err != nil {
		return uuid.Nil, 0, err
	}
	if ok, err := u.available(ctx); err != nil || !ok {
		if err != nil {
			return uuid.Nil, 0, err
		}
		return uuid.Nil, 0, ErrAnnouncementUnavailable
	}
	id, err := uuid.NewRandom()
	if err != nil {
		return uuid.Nil, 0, err
	}
	count, err := u.store.Create(ctx, scope, id, input, MaxAnnouncementRecipients)
	return id, count, err
}

func (u *ManageAnnouncements) Cancel(ctx context.Context, scope ConnectionScope, id uuid.UUID) error {
	if id == uuid.Nil {
		return ErrAnnouncementNotFound
	}
	if u == nil || u.store == nil {
		return ErrAnnouncementUnavailable
	}
	return u.store.Cancel(ctx, scope, id)
}

// AnnouncementSend is one claimed recipient. The phone and names are read at
// send time, so edits to a contact before its turn are respected.
type AnnouncementSend struct {
	AnnouncementID, CustomerID, AttemptID uuid.UUID
	Body, ShopName, FirstName, Phone      string
	InstanceName                          string
}

func (AnnouncementSend) String() string         { return "[redacted announcement send]" }
func (s AnnouncementSend) GoString() string     { return s.String() }
func (s AnnouncementSend) LogValue() slog.Value { return slog.StringValue(s.String()) }

type AnnouncementQueue interface {
	// Maintain marks long-running sends uncertain and closes finished announcements.
	Maintain(context.Context) error
	// Claim selects the next due recipient respecting the gap and daily cap and
	// marks it sending with the attempt ID, in one committed transaction.
	Claim(ctx context.Context, gap time.Duration, dailyLimit int, attempt uuid.UUID) (AnnouncementSend, bool, error)
	Finish(context.Context, AnnouncementSend, string, string) error
}

type OutboundText struct {
	AttemptID           uuid.UUID
	InstanceName, Phone string
	Text                string
}

func (OutboundText) String() string         { return "[redacted outbound text]" }
func (m OutboundText) GoString() string     { return m.String() }
func (m OutboundText) LogValue() slog.Value { return slog.StringValue(m.String()) }

type TextSender interface {
	SendText(context.Context, OutboundText) (domain.SendOutcome, error)
}

type SendAnnouncements struct {
	queue  AnnouncementQueue
	sender TextSender
	gap    func() time.Duration
}

func NewSendAnnouncements(queue AnnouncementQueue, sender TextSender) *SendAnnouncements {
	return &SendAnnouncements{queue, sender, func() time.Duration {
		return AnnouncementMinGap + time.Duration(rand.Int64N(int64(AnnouncementMaxGap-AnnouncementMinGap)))
	}}
}

// WithGap is for tests; production uses a random gap between the bounds.
func (u *SendAnnouncements) WithGap(gap time.Duration) *SendAnnouncements {
	u.gap = func() time.Duration { return gap }
	return u
}

func (u *SendAnnouncements) Maintain(ctx context.Context) error { return u.queue.Maintain(ctx) }

// SendNext makes at most one external attempt. It returns false when nothing is due.
func (u *SendAnnouncements) SendNext(ctx context.Context) (bool, error) {
	if u == nil || u.queue == nil || u.sender == nil {
		return false, ErrAnnouncementUnavailable
	}
	attempt, err := uuid.NewRandom()
	if err != nil {
		return false, err
	}
	send, found, err := u.queue.Claim(ctx, u.gap(), AnnouncementDailyLimit, attempt)
	if err != nil || !found {
		return false, err
	}
	text, ok := domain.RenderMessageBody(send.Body, domain.AnnouncementVariables, map[string]string{
		"cliente": announcementValue(send.FirstName), "barbearia": announcementValue(send.ShopName),
	})
	if !ok || text == "" {
		return true, u.queue.Finish(ctx, send, "failed", "invalid_message")
	}
	outcome, err := u.sender.SendText(ctx, OutboundText{AttemptID: send.AttemptID, InstanceName: send.InstanceName, Phone: send.Phone, Text: text})
	outcome = outcome.Normalize()
	state, reason := "uncertain", string(outcome.Reason)
	switch {
	case err != nil:
		state, reason = "uncertain", "transport_unknown"
	case outcome.Disposition == domain.SendAccepted:
		state, reason = "sent", ""
	case outcome.Disposition == domain.SendNotSent && outcome.Reason == domain.ReasonProviderUnavailable:
		// Nothing left the server: try again on a later turn (the gap still applies).
		state = "pending"
	case outcome.Disposition == domain.SendNotSent:
		state = "failed"
	}
	finish := context.WithoutCancel(ctx)
	return true, u.queue.Finish(finish, send, state, reason)
}

func announcementValue(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return ' '
		}
		return r
	}, s)
	return strings.Join(strings.Fields(s), " ")
}
