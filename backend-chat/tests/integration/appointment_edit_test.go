//go:build integration

package integration

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	"github.com/Felipe-candido/Barber-chat/internal/httpapi"
	booking "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	bookinghttp "github.com/Felipe-candido/Barber-chat/internal/modules/booking/infra/http"
	bookingpg "github.com/Felipe-candido/Barber-chat/internal/modules/booking/infra/postgres"
	catalogpg "github.com/Felipe-candido/Barber-chat/internal/modules/catalog/infra/postgres"
	identity "github.com/Felipe-candido/Barber-chat/internal/modules/identity/application"
	identitypg "github.com/Felipe-candido/Barber-chat/internal/modules/identity/infra/postgres"
	notifications "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	notificationsinfra "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/infra"
	shopspg "github.com/Felipe-candido/Barber-chat/internal/modules/shops/infra/postgres"
	"github.com/google/uuid"
)

func TestAppointmentScheduleEdit(t *testing.T) {
	n := newNotificationFixture(t)
	owner, barber, target := uuid.New(), uuid.New(), uuid.New()
	n.exec(t, "INSERT INTO professionals(id,shop_id,name) VALUES($1,$2,'Second barber')", target, n.shop)
	n.exec(t, "INSERT INTO users(id,display_name) VALUES($1,'Owner'),($2,'Barber')", owner, barber)
	n.exec(t, "INSERT INTO shop_memberships(user_id,shop_id,role,professional_id) VALUES($1,$3,'owner',NULL),($2,$3,'barber',$4)", owner, barber, n.shop, n.professional)
	n.exec(t, "INSERT INTO professional_services(shop_id,professional_id,service_id) VALUES($1,$2,$3)", n.shop, target, n.longService)
	n.exec(t, "INSERT INTO schedule_settings(shop_id,professional_id,interval_minutes,buffer_minutes) VALUES($1,$2,30,0)", n.shop, target)
	n.exec(t, "INSERT INTO working_hours(id,shop_id,professional_id,weekday,opens_at_minute,closes_at_minute) SELECT gen_random_uuid(),$1,$2,d,570,1110 FROM generate_series(0,6) d", n.shop, target)

	before := n.reserve(t, true, bookingKey())
	id := before.Appointment.ID
	start := before.Appointment.StartsAt.Add(time.Hour)
	location, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		t.Fatal(err)
	}
	date := start.In(location).Format("2006-01-02")
	tx := bookingpg.NewLifecycleTransactor(n.pool, func(q *db.Queries) booking.AppointmentLifecycleTx {
		store := bookingpg.NewLifecycleStore(q)
		return booking.AppointmentLifecycleTx{Store: store, Edit: store, Access: identitypg.NewRepository(q),
			Catalog: catalogpg.NewRepository(q), Schedule: bookingpg.NewRepository(q),
			Reminders: notificationsinfra.NewRescheduleReminder(q, notifications.NewPrepareBookingNotifications(n.cipher), n.cipher)}
	})
	edit := booking.NewManageAppointmentEdit(tx)
	scope := booking.AppointmentEditScope{LifecycleScope: booking.LifecycleScope{ShopID: n.shop, ActorID: owner}, AppointmentID: id}
	selected := booking.AppointmentEditSelection{ServiceID: n.longService, ProfessionalID: target}
	q := db.New(n.pool)
	repo := identitypg.NewRepository(q)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := httpapi.NewHandler(httpapi.HandlerConfig{AppointmentEdit: bookinghttp.NewAppointmentEditHandler(edit, 10*time.Second, logger),
		Authenticate: identity.NewAuthenticate(settingsVerifier{}, repo), AuthorizeShop: identity.NewAuthorizeShopAction(repo, shopspg.NewResolver(q)), Logger: logger})
	path := "/api/v1/admin/shops/" + n.slug + "/appointments/" + id.String() + "/schedule"
	request := func(method, path string, actor uuid.UUID, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+actor.String())
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	available := request("GET", path+"/availability?service_id="+n.service.String()+"&professional_id="+n.professional.String()+"&date="+date, barber, "")
	var slots struct {
		Slots []struct {
			StartsAt time.Time `json:"starts_at"`
		}
	}
	if available.Code != 200 || json.Unmarshal(available.Body.Bytes(), &slots) != nil || len(slots.Slots) == 0 || !slots.Slots[0].StartsAt.Equal(before.Appointment.StartsAt) {
		t.Fatalf("availability counted the current appointment as busy: %d %s", available.Code, available.Body)
	}
	body, err := json.Marshal(map[string]any{"service_id": n.longService, "professional_id": target, "starts_at": start, "expected_version": 1})
	if err != nil {
		t.Fatal(err)
	}
	if w := request("PUT", path, barber, string(body)); w.Code != 403 {
		t.Fatal("barber could transfer own appointment", w.Code, w.Body)
	}
	for range 2 {
		if w := request("PUT", path, owner, string(body)); w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	receipt := bookingResult(t, n.request("POST", "/appointments/lookup", map[string]any{"code": before.Code}, ""), 200)
	if receipt.Appointment.ID != id || !receipt.Appointment.StartsAt.Equal(start) || !receipt.Appointment.EndsAt.Equal(start.Add(90*time.Minute)) || receipt.Appointment.ServiceName != "Long service" {
		t.Fatal("public lookup did not show the new reservation")
	}
	var edits, oldInvalidated, reminders, confirmations int
	err = n.pool.QueryRow(n.ctx, `SELECT
		(SELECT count(*) FROM appointment_schedule_edits WHERE shop_id=$1 AND appointment_id=$2 AND actor_id=$3 AND version=2),
		(SELECT count(*) FROM notification_jobs WHERE shop_id=$1 AND appointment_id=$2 AND schedule_generation=1 AND state='invalidated'),
		(SELECT count(*) FROM notification_jobs WHERE shop_id=$1 AND appointment_id=$2 AND schedule_generation=2 AND kind='booking_reminder' AND due_at=$4 AND state='pending'),
		(SELECT count(*) FROM notification_jobs WHERE shop_id=$1 AND appointment_id=$2 AND schedule_generation=2 AND kind='booking_confirmation')`, n.shop, id, owner, start.Add(-24*time.Hour)).Scan(&edits, &oldInvalidated, &reminders, &confirmations)
	if err != nil || edits != 1 || oldInvalidated != 2 || reminders != 1 || confirmations != 0 {
		t.Fatal("audit or reminder mismatch", edits, oldInvalidated, reminders, confirmations, err)
	}
	newPlan, err := q.FindRescheduleNotificationPayload(n.ctx, db.FindRescheduleNotificationPayloadParams{ShopID: n.shop, AppointmentID: id})
	if err != nil {
		t.Fatal(err)
	}
	snapshot, err := n.cipher.Open(n.ctx, time.Now(), notifications.PayloadScope{ShopID: n.shop, AppointmentID: id, ScheduleGeneration: 2, ExpiresAt: newPlan.PayloadExpiresAt.Time}, notifications.ProtectedPayload{Version: 1, KeyID: newPlan.PayloadKeyID.String, Ciphertext: newPlan.EncryptedPayload})
	if err != nil || snapshot.AppointmentCode != before.Code || snapshot.ServiceName != "Long service" || snapshot.ProfessionalName != "Second barber" || !snapshot.StartsAt.Equal(start) {
		t.Fatal("reminder payload did not reflect the new appointment", err)
	}
	if _, err := edit.Save(n.ctx, scope, selected, start.Add(2*time.Hour), 1); !errors.Is(err, domain.ErrAppointmentVersionConflict) {
		t.Fatal("stale edit accepted", err)
	}
	// The original time is free to book again. Two updates then race for the
	// same new slot in one calendar; only one of them can move there.
	other := bookingResult(t, n.request("POST", "/appointments", n.body(before.Appointment.StartsAt, n.service), bookingKey()), 201)
	gate, results := make(chan struct{}), make(chan error, 2)
	for _, candidate := range []struct {
		id      uuid.UUID
		version int64
	}{{id, 2}, {other.Appointment.ID, 1}} {
		go func() {
			<-gate
			_, err := edit.Save(n.ctx, booking.AppointmentEditScope{LifecycleScope: scope.LifecycleScope, AppointmentID: candidate.id}, selected, start.Add(2*time.Hour), candidate.version)
			results <- err
		}()
	}
	close(gate)
	a, b := <-results, <-results
	if a != nil {
		a, b = b, a
	}
	if a != nil || !errors.Is(b, booking.ErrSlotUnavailable) {
		t.Fatal("concurrent edit did not protect the slot", a, b)
	}
}
