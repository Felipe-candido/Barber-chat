package application

import (
	"context"
	"strings"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
)

type BookingCancellationPolicy interface {
	CancellationHours(context.Context, uuid.UUID) (int, error)
}

func customerMayChange(ctx context.Context, policy BookingCancellationPolicy, a domain.Appointment, now time.Time) (bool, error) {
	if !a.CanCancel(now) {
		return false, nil
	}
	if policy == nil {
		return true, nil
	}
	hours, err := policy.CancellationHours(ctx, a.ShopID)
	return !now.After(a.StartsAt.Add(-time.Duration(hours) * time.Hour)), err
}

// Public moves retain the professional and service snapshots. The secret code
// is checked again under the calendar lock before reviewing or claiming a slot.
func (uc *ManageAppointment) Reschedule(ctx context.Context, input AppointmentCodeInput, date string, start time.Time, version int64) (AppointmentDetails, AvailabilityOutput, error) {
	var out AppointmentDetails
	var options AvailabilityOutput
	digest, err := uc.codes.Hash(input.Code)
	if err != nil {
		return out, options, ErrAppointmentNotFound
	}
	if !start.IsZero() && (start.Second() != 0 || start.Nanosecond() != 0 || version < 1) {
		return out, options, ErrInvalidAppointment
	}
	err = uc.transactions.WithinBookingTx(ctx, func(ctx context.Context, tx BookingTx) error {
		shop, err := resolveShop(ctx, tx.Shops, strings.TrimSpace(input.ShopSlug))
		if err != nil {
			return err
		}
		a, found, err := tx.Appointments.FindByCode(ctx, shop.ShopID, digest)
		if err != nil {
			return err
		}
		if !found {
			return ErrAppointmentNotFound
		}
		if err := tx.Schedule.LockProfessionalSchedule(ctx, shop.ShopID, a.ProfessionalID); err != nil {
			return err
		}
		locked, found, err := tx.Appointments.FindByCode(ctx, shop.ShopID, digest)
		if err != nil {
			return err
		}
		if !found || locked.ProfessionalID != a.ProfessionalID {
			return domain.ErrAppointmentVersionConflict
		}
		a = locked
		now := uc.clock.Now().UTC()
		allowed, err := customerMayChange(ctx, tx.Policy, a, now)
		if err != nil {
			return err
		}
		out = AppointmentDetails{Appointment: receiptOf(a, shop.Name), CanCancel: allowed, CanReschedule: allowed, Version: a.Version, ShopID: shop.ShopID}
		if !start.IsZero() && start.Equal(a.StartsAt) && version+1 == a.Version {
			out.Replayed = true
			return nil
		}
		if !allowed {
			return domain.ErrCancellationClosed
		}
		if !start.IsZero() && (a.Version != version || version >= maxAppointmentPriceValue) {
			return domain.ErrAppointmentVersionConflict
		}
		if !start.IsZero() {
			loc, err := time.LoadLocation(a.ShopTimezone)
			if err != nil {
				return err
			}
			date = start.In(loc).Format("2006-01-02")
		}
		if !validBookingDate(date, a.ShopTimezone, now) {
			return ErrInvalidAvailability
		}
		if _, err := findSelection(ctx, tx.Catalog, shop.ShopID, a.ServiceID, a.ProfessionalID); err != nil {
			return err
		}
		cal, found, err := tx.Schedule.LoadCalendar(ctx, AvailabilityQuery{ShopID: a.ShopID, ServiceID: a.ServiceID, ProfessionalID: a.ProfessionalID, LocalDate: date, ShopTimezone: a.ShopTimezone, ExcludeAppointmentID: a.ID})
		if err != nil {
			return err
		}
		options = AvailabilityOutput{ShopTimezone: a.ShopTimezone, Slots: []AvailabilitySlot{}}
		if !found {
			if !start.IsZero() {
				return ErrSlotUnavailable
			}
			return nil
		}
		slots, err := cal.AvailableSlots(date, a.ShopTimezone, a.Service.DurationMinutes, now)
		if err != nil {
			return err
		}
		if start.IsZero() {
			for _, s := range slots {
				if !s.StartsAt.Equal(a.StartsAt) {
					options.Slots = append(options.Slots, AvailabilitySlot(s))
				}
			}
			return nil
		}
		for _, slot := range slots {
			if !slot.StartsAt.Equal(start) {
				continue
			}
			if tx.PublicEditor == nil {
				return ErrInconsistentBookingData
			}
			scope := AppointmentEditScope{LifecycleScope: LifecycleScope{ShopID: shop.ShopID}, AppointmentID: a.ID}
			change := AppointmentScheduleChange{AppointmentEditSelection: AppointmentEditSelection{ServiceID: a.ServiceID, ProfessionalID: a.ProfessionalID},
				ProfessionalName: a.ProfessionalName, Service: a.Service, StartsAt: slot.StartsAt, EndsAt: slot.EndsAt}
			var after func(context.Context) error
			if tx.Reminders != nil {
				after, err = tx.Reminders.Prepare(ctx, AppointmentReminderEdit{Scope: scope, Version: a.Version + 1, ObservedAt: now, Change: change})
				if err != nil {
					return err
				}
			}
			if err := tx.PublicEditor.SaveAppointmentSchedule(ctx, scope, a.Version, change); err != nil {
				return err
			}
			if after != nil {
				if err := after(ctx); err != nil {
					return err
				}
			}
			a.StartsAt, a.EndsAt = slot.StartsAt, slot.EndsAt
			allowed, err = customerMayChange(ctx, tx.Policy, a, now)
			out.Appointment = receiptOf(a, shop.Name)
			out.Version = a.Version + 1
			out.CanCancel, out.CanReschedule = allowed, allowed
			return err
		}
		return ErrSlotUnavailable
	})
	return out, options, err
}
