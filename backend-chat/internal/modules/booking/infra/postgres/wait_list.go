package postgres

import (
	"context"
	"errors"
	"time"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func waitEntry(r db.BookingWaitList) app.WaitEntry {
	date := ""
	if r.PreferredDate.Valid {
		date = r.PreferredDate.Time.Format("2006-01-02")
	}
	return app.WaitEntry{ID: r.ID, ProfessionalID: r.ProfessionalID, ServiceID: r.ServiceID, FirstName: r.FirstName,
		LastName: r.LastName, Phone: r.PhoneE164, PreferredDate: date, CreatedAt: r.CreatedAt.Time}
}
func (r *Repository) ListWait(ctx context.Context, shop, professional uuid.UUID) ([]app.WaitEntry, error) {
	rows, err := r.queries.ListBookingWaitList(ctx, db.ListBookingWaitListParams{ShopID: shop, Professional: pgtype.UUID{Bytes: professional, Valid: professional != uuid.Nil}})
	if err != nil {
		return nil, err
	}
	out := make([]app.WaitEntry, 0, len(rows))
	for _, row := range rows {
		entry := waitEntry(db.BookingWaitList{ID: row.ID, ProfessionalID: row.ProfessionalID, ServiceID: row.ServiceID, FirstName: row.FirstName, LastName: row.LastName, PhoneE164: row.PhoneE164, PreferredDate: row.PreferredDate, CreatedAt: row.CreatedAt})
		entry.ProfessionalName, entry.ServiceName = row.ProfessionalName, row.ServiceName
		out = append(out, entry)
	}
	return out, nil
}
func (r *Repository) InsertWait(ctx context.Context, shop uuid.UUID, e app.WaitEntry) (bool, error) {
	var date pgtype.Date
	if e.PreferredDate != "" {
		at, err := time.Parse("2006-01-02", e.PreferredDate)
		if err != nil {
			return false, err
		}
		date = pgtype.Date{Time: at, Valid: true}
	}
	n, err := r.queries.InsertBookingWait(ctx, db.InsertBookingWaitParams{ID: e.ID, ShopID: shop, ProfessionalID: e.ProfessionalID, ServiceID: e.ServiceID, FirstName: e.FirstName, LastName: e.LastName, PhoneE164: e.Phone, PreferredDate: date})
	return n == 1, err
}
func (r *Repository) FindWait(ctx context.Context, shop, id uuid.UUID) (app.WaitEntry, bool, error) {
	row, err := r.queries.ReadBookingWait(ctx, db.ReadBookingWaitParams{ShopID: shop, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return app.WaitEntry{}, false, nil
	}
	return waitEntry(row), err == nil, err
}
func (r *Repository) RemoveWait(ctx context.Context, shop uuid.UUID, e app.WaitEntry) error {
	return r.queries.RemoveBookingWait(ctx, db.RemoveBookingWaitParams{ShopID: shop, ID: e.ID, ProfessionalID: e.ProfessionalID})
}
func (r *Repository) FulfillWait(ctx context.Context, a domain.Appointment, id uuid.UUID, phone string) error {
	n, err := r.queries.FulfillBookingWait(ctx, db.FulfillBookingWaitParams{ShopID: a.ShopID, WaitID: id, ProfessionalID: a.ProfessionalID,
		ServiceID: a.ServiceID, Phone: phone, Appointment: pgtype.UUID{Bytes: a.ID, Valid: true}})
	if err == nil && n != 1 {
		return app.ErrWaitListChanged
	}
	return err
}
