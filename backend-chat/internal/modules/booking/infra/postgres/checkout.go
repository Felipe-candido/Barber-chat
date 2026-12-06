package postgres

import (
	"context"
	"encoding/json"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

func (s *LifecycleStore) ListCheckoutSales(ctx context.Context, shop, appointment uuid.UUID) ([]app.CheckoutSale, error) {
	rows, err := s.q.ListCheckoutSales(ctx, db.ListCheckoutSalesParams{ShopID: shop, AppointmentID: pgtype.UUID{Bytes: appointment, Valid: true}})
	if err != nil {
		return nil, err
	}
	result := make([]app.CheckoutSale, 0, len(rows))
	for _, r := range rows {
		sale := app.CheckoutSale{ID: r.ID, Status: r.Status, TotalCents: r.TotalCents}
		if err := json.Unmarshal(r.Items, &sale.Items); err != nil {
			return nil, err
		}
		result = append(result, sale)
	}
	return result, nil
}

func (s *LifecycleStore) ListCheckoutEntries(ctx context.Context, shop, appointment uuid.UUID) ([]app.CheckoutEntry, error) {
	rows, err := s.q.ListCheckoutEntries(ctx, db.ListCheckoutEntriesParams{ShopID: shop, AppointmentID: appointment})
	if err != nil {
		return nil, err
	}
	result := make([]app.CheckoutEntry, 0, len(rows))
	for _, r := range rows {
		entry := app.CheckoutEntry{Revision: int(r.Revision), ActorID: r.ActorID, TipCents: r.TipCents, CreatedAt: r.CreatedAt.Time}
		if len(r.KeyDigest) != 32 || len(r.Fingerprint) != 32 {
			return nil, app.ErrInconsistentBookingData
		}
		copy(entry.Key[:], r.KeyDigest)
		copy(entry.Fingerprint[:], r.Fingerprint)
		if err := json.Unmarshal(r.Transfers, &entry.Transfers); err != nil {
			return nil, err
		}
		result = append(result, entry)
	}
	return result, nil
}
func (s *LifecycleStore) AppendCheckoutEntry(ctx context.Context, shop, appointment uuid.UUID, entry app.CheckoutEntry) error {
	data, err := json.Marshal(entry.Transfers)
	if err != nil {
		return err
	}
	return s.q.InsertCheckoutEntry(ctx, db.InsertCheckoutEntryParams{ShopID: shop, AppointmentID: appointment, Revision: int32(entry.Revision), ActorID: entry.ActorID, KeyDigest: entry.Key[:], Fingerprint: entry.Fingerprint[:], TipCents: entry.TipCents, Transfers: data})
}
