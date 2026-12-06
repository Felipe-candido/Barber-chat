package application

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
)

var ErrWaitListChanged = errors.New("wait list entry changed")

type WaitEntry struct {
	ID               uuid.UUID `json:"id"`
	ProfessionalID   uuid.UUID `json:"professional_id"`
	ServiceID        uuid.UUID `json:"service_id"`
	ProfessionalName string    `json:"professional_name"`
	ServiceName      string    `json:"service_name"`
	FirstName        string    `json:"first_name"`
	LastName         string    `json:"last_name"`
	Phone            string    `json:"phone"`
	PreferredDate    string    `json:"preferred_date"`
	CreatedAt        time.Time `json:"created_at"`
}

type WaitListStore interface {
	ListWait(context.Context, uuid.UUID, uuid.UUID) ([]WaitEntry, error)
	InsertWait(context.Context, uuid.UUID, WaitEntry) (bool, error)
	FindWait(context.Context, uuid.UUID, uuid.UUID) (WaitEntry, bool, error)
	RemoveWait(context.Context, uuid.UUID, WaitEntry) error
}

func (uc *ManageTimeOff) WaitList(ctx context.Context, scope StaffBookingScope) ([]WaitEntry, error) {
	var out []WaitEntry
	err := uc.transactions.WithinTimeOffTx(ctx, func(ctx context.Context, tx TimeOffTx) error {
		if err := requireTimeOffAccess(ctx, tx, scope, scope.ProfessionalID); err != nil {
			return err
		}
		var err error
		out, err = tx.WaitList.ListWait(ctx, scope.ShopID, scope.ProfessionalID)
		return err
	})
	return out, err
}
func (uc *ManageTimeOff) AddWait(ctx context.Context, scope StaffBookingScope, input WaitEntry, contacts CustomerNormalizer) error {
	if input.ID == uuid.Nil || input.ProfessionalID == uuid.Nil || input.ServiceID == uuid.Nil {
		return ErrInvalidAppointment
	}
	customer, err := contacts.Normalize(CustomerInput{FirstName: input.FirstName, LastName: input.LastName, Phone: input.Phone, PhoneCountry: "BR"})
	if err != nil {
		return err
	}
	input.FirstName, input.LastName, input.Phone = customer.FirstName, customer.LastName, customer.Phone
	return uc.transactions.WithinTimeOffTx(ctx, func(ctx context.Context, tx TimeOffTx) error {
		if err := tx.Store.LockProfessionalSchedule(ctx, scope.ShopID, input.ProfessionalID); err != nil {
			return err
		}
		if err := requireTimeOffAccess(ctx, tx, scope, input.ProfessionalID); err != nil {
			return err
		}
		if _, err := findSelection(ctx, tx.Catalog, scope.ShopID, input.ServiceID, input.ProfessionalID); err != nil {
			return err
		}
		if input.PreferredDate != "" {
			shop, found, err := tx.Shops.FindAgendaShop(ctx, scope.ShopID)
			if err != nil {
				return err
			}
			if !found || !validBookingDate(input.PreferredDate, shop.Timezone, uc.clock.Now()) {
				return ErrInvalidAppointment
			}
		}
		ok, err := tx.WaitList.InsertWait(ctx, scope.ShopID, input)
		if err != nil || ok {
			return err
		}
		row, found, err := tx.WaitList.FindWait(ctx, scope.ShopID, input.ID)
		if err != nil {
			return err
		}
		if !found || row.ProfessionalID != input.ProfessionalID || row.ServiceID != input.ServiceID || row.Phone != input.Phone ||
			row.FirstName != input.FirstName || row.LastName != input.LastName || row.PreferredDate != input.PreferredDate {
			return ErrWaitListChanged
		}
		return nil
	})
}
func (uc *ManageTimeOff) RemoveWait(ctx context.Context, scope StaffBookingScope, id uuid.UUID) error {
	return uc.transactions.WithinTimeOffTx(ctx, func(ctx context.Context, tx TimeOffTx) error {
		row, found, err := tx.WaitList.FindWait(ctx, scope.ShopID, id)
		if err != nil {
			return err
		}
		if !found {
			return ErrWaitListChanged
		}
		if err := requireTimeOffAccess(ctx, tx, scope, row.ProfessionalID); err != nil {
			return err
		}
		return tx.WaitList.RemoveWait(ctx, scope.ShopID, row)
	})
}
