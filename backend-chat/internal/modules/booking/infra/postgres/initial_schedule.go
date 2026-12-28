package postgres

import (
	"context"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	catalog "github.com/Felipe-candido/Barber-chat/internal/modules/catalog/application"
	"github.com/google/uuid"
)

// ConfigureInitialSchedule implements catalog's onboarding port. Booking owns
// the policy/calendar and validates them before persistence in the shared tx.
func (r *Repository) ConfigureInitialSchedule(ctx context.Context, input catalog.InitialSchedule) error {
	policy, err := domain.NewSlotPolicy(input.IntervalMinutes, input.BufferMinutes)
	if err != nil || input.ShopID == uuid.Nil || input.ProfessionalID == uuid.Nil || len(input.Weekdays) == 0 || len(input.Weekdays) > 7 {
		return catalog.ErrInvalidProfessionalSchedule
	}
	periods := []catalog.InitialPeriod{{OpensAtMinute: input.OpensAtMinute, ClosesAtMinute: input.ClosesAtMinute}}
	if second := input.SecondPeriod; second != nil {
		if second.OpensAtMinute < input.ClosesAtMinute {
			return catalog.ErrInvalidProfessionalSchedule
		}
		periods = append(periods, *second)
	}
	for _, period := range periods {
		starts, err := policy.CandidateStartMinutes(period.OpensAtMinute, period.ClosesAtMinute, 1)
		if err != nil || len(starts) == 0 {
			return catalog.ErrInvalidProfessionalSchedule
		}
	}
	seen := map[int]bool{}
	weekdays := make([]int32, 0, len(input.Weekdays))
	for _, day := range input.Weekdays {
		if day < 0 || day > 6 || seen[day] {
			return catalog.ErrInvalidProfessionalSchedule
		}
		seen[day] = true
		weekdays = append(weekdays, int32(day))
	}
	if err := r.LockProfessionalSchedule(ctx, input.ShopID, input.ProfessionalID); err != nil {
		return err
	}
	if err := r.queries.InsertInitialSlotPolicy(ctx, db.InsertInitialSlotPolicyParams{ShopID: input.ShopID, ProfessionalID: input.ProfessionalID, IntervalMinutes: int32(input.IntervalMinutes), BufferMinutes: int32(input.BufferMinutes)}); err != nil {
		return err
	}
	for _, period := range periods {
		if err := r.queries.InsertInitialWorkingWeek(ctx, db.InsertInitialWorkingWeekParams{
			ShopID: input.ShopID, ProfessionalID: input.ProfessionalID, Weekdays: weekdays,
			OpensAtMinute: int32(period.OpensAtMinute), ClosesAtMinute: int32(period.ClosesAtMinute),
		}); err != nil {
			return err
		}
	}
	return nil
}
