package application

import (
	"bytes"
	"context"
	"errors"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
)

var (
	ErrAppointmentEditClosed      = errors.New("appointment schedule can no longer change")
	ErrAppointmentHasSales        = errors.New("appointment professional is linked to recorded sales")
	ErrAppointmentHasServiceItems = errors.New("appointment has multiple service snapshots")
)

type AppointmentEditScope struct {
	LifecycleScope
	AppointmentID uuid.UUID
}

type AppointmentEditSelection struct {
	ServiceID      uuid.UUID
	ProfessionalID uuid.UUID
}

type AppointmentScheduleChange struct {
	AppointmentEditSelection
	ProfessionalName string
	Service          domain.ServiceSnapshot
	StartsAt, EndsAt time.Time
}

type AppointmentScheduleStore interface {
	SaveAppointmentSchedule(context.Context, AppointmentEditScope, int64, AppointmentScheduleChange) error
}

type AppointmentReminderEdit struct {
	Scope      AppointmentEditScope
	Version    int64
	ObservedAt time.Time
	Change     AppointmentScheduleChange
}

// Prepare locks current consent and policy before the old jobs are invalidated.
// The returned write runs after the appointment update in the same transaction.
type AppointmentReminderRescheduler interface {
	Prepare(context.Context, AppointmentReminderEdit) (save func(context.Context) error, err error)
}

type ManageAppointmentEdit struct {
	tx AppointmentLifecycleTransactor
}

func NewManageAppointmentEdit(tx AppointmentLifecycleTransactor) *ManageAppointmentEdit {
	return &ManageAppointmentEdit{tx: tx}
}

func validateAppointmentEdit(scope AppointmentEditScope, desired AppointmentEditSelection) error {
	if scope.ActorID == uuid.Nil || scope.ShopID == uuid.Nil {
		return ErrAppointmentAccessDenied
	}
	if scope.AppointmentID == uuid.Nil || desired.ProfessionalID == uuid.Nil || desired.ServiceID == uuid.Nil {
		return ErrInvalidAppointment
	}
	return nil
}

func lockEditableAppointment(ctx context.Context, tx AppointmentLifecycleTx, scope AppointmentEditScope, target uuid.UUID) (AppointmentLifecycleOutput, time.Time, error) {
	var detail AppointmentLifecycleOutput
	source, found, err := tx.Store.ReadReference(ctx, scope.ShopID, scope.AppointmentID)
	if err != nil {
		return detail, time.Time{}, err
	}
	if !found {
		return detail, time.Time{}, ErrAppointmentNotFound
	}

	// Crossed transfers lock both calendars in PostgreSQL UUID order.
	first, second := source, target
	if bytes.Compare(first[:], second[:]) > 0 {
		first, second = second, first
	}
	if err := tx.Schedule.LockProfessionalSchedule(ctx, scope.ShopID, first); err != nil {
		return detail, time.Time{}, err
	}
	if second != first {
		if err := tx.Schedule.LockProfessionalSchedule(ctx, scope.ShopID, second); err != nil {
			return detail, time.Time{}, err
		}
	}
	if err := tx.Access.RequireAppointmentAccess(ctx, scope.LifecycleScope, source); err != nil {
		return detail, time.Time{}, err
	}
	if target != source {
		if err := tx.Access.RequireAppointmentAccess(ctx, scope.LifecycleScope, target); err != nil {
			return detail, time.Time{}, err
		}
	}
	row, found, err := tx.Store.LockAppointment(ctx, scope.ShopID, scope.AppointmentID)
	if err != nil {
		return detail, time.Time{}, err
	}
	if !found {
		return detail, time.Time{}, ErrAppointmentNotFound
	}
	if row.ProfessionalID != source {
		return detail, time.Time{}, domain.ErrAppointmentVersionConflict
	}
	now, err := tx.Store.Now(ctx)
	if err != nil {
		return detail, time.Time{}, err
	}
	if (row.Status != domain.StatusScheduled && row.Status != domain.StatusConfirmed) || !row.StartsAt.After(now) {
		return detail, time.Time{}, ErrAppointmentEditClosed
	}
	detail, err = tx.Store.ReadDetail(ctx, scope.ShopID, scope.AppointmentID)
	if err == nil && detail.HasServiceItems && target != source {
		err = ErrAppointmentHasServiceItems
	}
	if err == nil && detail.HasLinkedSales && target != source {
		err = ErrAppointmentHasSales
	}
	return detail, now, err
}

func editSlots(ctx context.Context, tx AppointmentLifecycleTx, scope AppointmentEditScope, current AdminAppointment, selected AppointmentEditSelection, date string, now time.Time) (AppointmentScheduleChange, []domain.Interval, error) {
	a := current.Appointment
	if !validBookingDate(date, a.ShopTimezone, now) {
		return AppointmentScheduleChange{}, nil, ErrInvalidAppointment
	}
	selection, err := findSelection(ctx, tx.Catalog, scope.ShopID, selected.ServiceID, selected.ProfessionalID)
	if err != nil {
		return AppointmentScheduleChange{}, nil, err
	}
	change := AppointmentScheduleChange{AppointmentEditSelection: selected, ProfessionalName: selection.ProfessionalName, Service: selection.Service}
	if selected.ServiceID == current.ServiceID {
		change.Service = a.Service
	}
	if selected.ProfessionalID == a.ProfessionalID {
		change.ProfessionalName = a.ProfessionalName
	}
	calendar, found, err := tx.Schedule.LoadCalendar(ctx, AvailabilityQuery{
		ShopID: scope.ShopID, ServiceID: selected.ServiceID, ProfessionalID: selected.ProfessionalID,
		ShopTimezone: a.ShopTimezone, LocalDate: date, ExcludeAppointmentID: scope.AppointmentID,
	})
	if err != nil {
		return AppointmentScheduleChange{}, nil, err
	}
	if !found {
		return change, []domain.Interval{}, nil
	}
	slots, err := calendar.AvailableSlots(date, a.ShopTimezone, change.Service.DurationMinutes, now)
	return change, slots, err
}

func (uc *ManageAppointmentEdit) Availability(ctx context.Context, scope AppointmentEditScope, selected AppointmentEditSelection, date string) (AvailabilityOutput, error) {
	if err := validateAppointmentEdit(scope, selected); err != nil {
		return AvailabilityOutput{}, err
	}
	var out AvailabilityOutput
	err := uc.tx.WithinAppointmentLifecycleTx(ctx, func(ctx context.Context, tx AppointmentLifecycleTx) error {
		current, now, err := lockEditableAppointment(ctx, tx, scope, selected.ProfessionalID)
		if err != nil {
			return err
		}
		if current.HasServiceItems && (selected.ServiceID != current.Appointment.ServiceID || selected.ProfessionalID != current.Appointment.Appointment.ProfessionalID) {
			return ErrAppointmentHasServiceItems
		}
		_, slots, err := editSlots(ctx, tx, scope, current.Appointment, selected, date, now)
		if err != nil {
			return err
		}
		out = AvailabilityOutput{ShopTimezone: current.Appointment.Appointment.ShopTimezone, Slots: make([]AvailabilitySlot, 0, len(slots))}
		for _, slot := range slots {
			out.Slots = append(out.Slots, AvailabilitySlot(slot))
		}
		return nil
	})
	return out, err
}

func (uc *ManageAppointmentEdit) Save(ctx context.Context, scope AppointmentEditScope, selected AppointmentEditSelection, startsAt time.Time, expectedVersion int64) (AppointmentLifecycleOutput, error) {
	if err := validateAppointmentEdit(scope, selected); err != nil {
		return AppointmentLifecycleOutput{}, err
	}
	if startsAt.IsZero() || startsAt.Second() != 0 || startsAt.Nanosecond() != 0 || expectedVersion < 1 {
		return AppointmentLifecycleOutput{}, ErrInvalidAppointment
	}
	var out AppointmentLifecycleOutput
	err := uc.tx.WithinAppointmentLifecycleTx(ctx, func(ctx context.Context, tx AppointmentLifecycleTx) error {
		current, now, err := lockEditableAppointment(ctx, tx, scope, selected.ProfessionalID)
		if err != nil {
			return err
		}
		a := current.Appointment.Appointment
		if current.HasServiceItems && (selected.ServiceID != current.Appointment.ServiceID || selected.ProfessionalID != a.ProfessionalID) {
			return ErrAppointmentHasServiceItems
		}
		if selected.ServiceID == current.Appointment.ServiceID && selected.ProfessionalID == a.ProfessionalID && startsAt.Equal(a.StartsAt) {
			out = current
			out.Replayed = true
			return nil
		}
		if expectedVersion != current.Appointment.Version || expectedVersion >= 9007199254740991 {
			return domain.ErrAppointmentVersionConflict
		}
		location, err := time.LoadLocation(a.ShopTimezone)
		if err != nil {
			return ErrInconsistentBookingData
		}
		date := startsAt.In(location).Format("2006-01-02")
		change, slots, err := editSlots(ctx, tx, scope, current.Appointment, selected, date, now)
		if err != nil {
			return err
		}
		for _, slot := range slots {
			if startsAt.Equal(slot.StartsAt) {
				change.StartsAt, change.EndsAt = slot.StartsAt, slot.EndsAt
				break
			}
		}
		if change.EndsAt.IsZero() {
			return ErrSlotUnavailable
		}
		var saveReminder func(context.Context) error
		if tx.Reminders != nil {
			saveReminder, err = tx.Reminders.Prepare(ctx, AppointmentReminderEdit{scope, expectedVersion + 1, now, change})
			if err != nil {
				return err
			}
		}
		if err := tx.Edit.SaveAppointmentSchedule(ctx, scope, expectedVersion, change); err != nil {
			return err
		}
		if saveReminder != nil {
			if err := saveReminder(ctx); err != nil {
				return err
			}
		}
		out, err = tx.Store.ReadDetail(ctx, scope.ShopID, scope.AppointmentID)
		return err
	})
	return out, err
}
