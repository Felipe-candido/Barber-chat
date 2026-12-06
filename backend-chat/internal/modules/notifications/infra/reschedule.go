package infra

import (
	"context"
	"errors"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	booking "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/infra/postgres"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/infra/security"
	"github.com/jackc/pgx/v5"
)

type RescheduleReminder struct {
	queries      *db.Queries
	store        *postgres.PlanningStore
	prepare      *app.PrepareBookingNotifications
	opener       app.PayloadOpener
	notifyChange bool
}

func (r *RescheduleReminder) WithChangeNotice() *RescheduleReminder {
	r.notifyChange = true
	return r
}

func NewRescheduleReminder(q *db.Queries, prepare *app.PrepareBookingNotifications, opener app.PayloadOpener) *RescheduleReminder {
	return &RescheduleReminder{queries: q, store: postgres.NewPlanningStore(q), prepare: prepare, opener: opener}
}

func (r *RescheduleReminder) Prepare(ctx context.Context, edit booking.AppointmentReminderEdit) (func(context.Context) error, error) {
	if r.opener == nil {
		return nil, nil
	}
	scope := edit.Scope
	row, err := r.queries.FindRescheduleNotificationPayload(ctx, db.FindRescheduleNotificationPayloadParams{ShopID: scope.ShopID, AppointmentID: scope.AppointmentID})
	if errors.Is(err, pgx.ErrNoRows) {
		// No current permission or reusable code remains after payload expiry.
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	policy, err := r.store.Policy(ctx, scope.ShopID)
	if err != nil || !policy.Enabled {
		return nil, err
	}
	snapshot, err := r.opener.Open(ctx, edit.ObservedAt, app.PayloadScope{
		ShopID: scope.ShopID, AppointmentID: scope.AppointmentID,
		ScheduleGeneration: row.ScheduleGeneration, ExpiresAt: row.PayloadExpiresAt.Time.UTC(),
	}, app.ProtectedPayload{Version: int(row.PayloadVersion.Int32), KeyID: row.PayloadKeyID.String, Ciphertext: row.EncryptedPayload})
	if errors.Is(err, security.ErrPayloadExpired) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if snapshot.RecipientPhone != row.PhoneE164 {
		return nil, nil
	}
	snapshot.StartsAt, snapshot.EndsAt = edit.Change.StartsAt, edit.Change.EndsAt
	snapshot.ProfessionalName, snapshot.ServiceName = edit.Change.ProfessionalName, edit.Change.Service.Name
	snapshot.PriceCents, snapshot.Currency = edit.Change.Service.PriceCents, edit.Change.Service.Currency
	snapshot.Rescheduled = r.notifyChange
	input := app.PrepareBookingNotificationsInput{
		ShopID: scope.ShopID, AppointmentID: scope.AppointmentID, ScheduleGeneration: edit.Version,
		CreatedAt: edit.ObservedAt, Policy: policy, PermissionGranted: true, Snapshot: snapshot, RetainForRescheduling: r.notifyChange,
	}
	prepared, err := r.prepare.Execute(ctx, input)
	if err == nil && r.notifyChange && prepared.Schedule.Confirmation.Valid() {
		return func(ctx context.Context) error { return r.store.Save(ctx, input, prepared) }, nil
	}
	if err != nil || !prepared.Schedule.Reminder.Valid() {
		return nil, err
	}
	return func(ctx context.Context) error { return r.store.SaveRescheduledReminder(ctx, input, prepared) }, nil
}
