package application

import (
	"context"
	"errors"

	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
)

var (
	ErrInvalidAppointmentPrice = errors.New("invalid appointment price or version")
	ErrAppointmentPriceChanged = errors.New("appointment price changed")
	ErrAppointmentPriceClosed  = errors.New("appointment does not allow price adjustments")
)

const maxAppointmentPriceValue = 9007199254740991

func (uc *ManageAppointmentStatus) AdjustPrice(ctx context.Context, scope LifecycleScope, id uuid.UUID, priceCents, expectedVersion int64) (AppointmentLifecycleOutput, error) {
	if scope.ActorID == uuid.Nil || scope.ShopID == uuid.Nil {
		return AppointmentLifecycleOutput{}, ErrAppointmentAccessDenied
	}
	if id == uuid.Nil {
		return AppointmentLifecycleOutput{}, ErrAppointmentNotFound
	}
	if priceCents < 0 || priceCents > maxAppointmentPriceValue || expectedVersion < 0 || expectedVersion > maxAppointmentPriceValue {
		return AppointmentLifecycleOutput{}, ErrInvalidAppointmentPrice
	}

	var out AppointmentLifecycleOutput
	err := uc.tx.WithinAppointmentLifecycleTx(ctx, func(ctx context.Context, tx AppointmentLifecycleTx) error {
		// Serialize with lifecycle operations and recheck the staff membership.
		if err := authorizeAppointment(ctx, tx, scope, id); err != nil {
			return err
		}
		current, found, err := tx.Store.LockAppointment(ctx, scope.ShopID, id)
		if err != nil {
			return err
		}
		if !found {
			return ErrAppointmentNotFound
		}
		if current.Status != domain.StatusScheduled && current.Status != domain.StatusConfirmed && current.Status != domain.StatusCompleted {
			return ErrAppointmentPriceClosed
		}
		out, err = tx.Store.ReadDetail(ctx, scope.ShopID, id)
		if err != nil {
			return err
		}
		if out.Appointment.ServicePriceCents == priceCents {
			// A repeated request can confirm an already saved price without another audit row.
			return nil
		}
		version := out.Appointment.PriceVersion
		if version != expectedVersion || version == maxAppointmentPriceValue {
			return ErrAppointmentPriceChanged
		}
		if err := tx.Store.AppendPriceAdjustment(ctx, scope, id, version+1, priceCents); err != nil {
			return err
		}
		out.Appointment.ServicePriceCents = priceCents
		out.Appointment.PriceVersion = version + 1
		return nil
	})
	if err != nil {
		return AppointmentLifecycleOutput{}, err
	}
	return out, nil
}
