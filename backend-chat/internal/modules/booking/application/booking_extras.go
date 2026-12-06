package application

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
)

type BookingExtrasStore interface {
	SaveBookingExtras(context.Context, domain.Appointment, []BookableSelection, uuid.UUID, string) error
	FulfillWait(context.Context, domain.Appointment, uuid.UUID, string) error
}

func selectBookingServices(ctx context.Context, catalog BookableCatalogReader, shop, professional, first uuid.UUID, additional []uuid.UUID) (BookableSelection, []BookableSelection, error) {
	selection, err := findSelection(ctx, catalog, shop, first, professional)
	if err != nil || len(additional) == 0 {
		return selection, nil, err
	}
	if len(additional) > 7 {
		return BookableSelection{}, nil, ErrInvalidAppointment
	}
	lines := []BookableSelection{selection}
	names := []string{selection.Service.Name}
	seen := map[uuid.UUID]bool{first: true}
	for _, id := range additional {
		if id == uuid.Nil || seen[id] {
			return BookableSelection{}, nil, ErrInvalidAppointment
		}
		seen[id] = true
		line, err := findSelection(ctx, catalog, shop, id, professional)
		if err != nil {
			return BookableSelection{}, nil, err
		}
		selection.Service.DurationMinutes += line.Service.DurationMinutes
		selection.Service.PriceCents += line.Service.PriceCents
		if selection.Service.DurationMinutes > 1440 || selection.Service.PriceCents > maxAppointmentPriceValue {
			return BookableSelection{}, nil, ErrInvalidAppointment
		}
		names = append(names, line.Service.Name)
		lines = append(lines, line)
	}
	selection.Service.Name = strings.Join(names, " + ")
	if utf8.RuneCountInString(selection.Service.Name) > 100 {
		name := []rune(names[0])
		if len(name) > 82 {
			name = name[:82]
		}
		selection.Service.Name = fmt.Sprintf("%s + %d serviços", string(name), len(additional))
	}
	return selection, lines, nil
}

func receiveWalkIn(ctx context.Context, tx BookingTx, staff *StaffBookingScope) error {
	if staff == nil || staff.ProfessionalID != uuid.Nil || tx.Staff == nil {
		return ErrStaffBookingAccessDenied
	}
	owner, err := tx.Staff.CanCreateBooking(ctx, staff.UserID, staff.ShopID, uuid.Nil)
	if err != nil {
		return err
	}
	if !owner {
		return ErrStaffBookingAccessDenied
	}
	return nil
}

func validateWalkInReason(reason string) bool {
	return utf8.ValidString(reason) && utf8.RuneCountInString(reason) <= 300 && !strings.ContainsFunc(reason, unicode.IsControl)
}

func bookingSlots(calendar domain.Calendar, date, zone string, duration int, now time.Time, walkIn bool) ([]domain.Interval, error) {
	if walkIn {
		return calendar.WalkInSlots(date, zone, duration, now)
	}
	return calendar.AvailableSlots(date, zone, duration, now)
}
