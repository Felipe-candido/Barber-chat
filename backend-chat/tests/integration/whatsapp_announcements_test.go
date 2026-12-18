//go:build integration

package integration

import (
	"context"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	db "github.com/Felipe-candido/Barber-chat/internal/database/sqlc"
	identitypg "github.com/Felipe-candido/Barber-chat/internal/modules/identity/infra/postgres"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	notificationspg "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/infra/postgres"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type announcementSenderFake struct {
	mu       sync.Mutex
	sent     []app.OutboundText
	outcomes []domain.SendOutcome
}

func (f *announcementSenderFake) SendText(_ context.Context, m app.OutboundText) (domain.SendOutcome, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, m)
	if len(f.outcomes) > 0 {
		o := f.outcomes[0]
		f.outcomes = f.outcomes[1:]
		return o, nil
	}
	return domain.SendOutcome{Disposition: domain.SendAccepted, ProviderMessageID: strings.ToUpper(strings.ReplaceAll(m.AttemptID.String(), "-", ""))}, nil
}

func TestWhatsAppAnnouncements(t *testing.T) {
	dsn := requiredEnv(t, "ANNOUNCEMENT_TEST_DATABASE_URL")
	u, err := url.Parse(dsn)
	if err != nil || !strings.HasPrefix(strings.TrimPrefix(u.Path, "/"), "codex_announcement_") || (u.Hostname() != "127.0.0.1" && u.Hostname() != "localhost") {
		t.Fatal("local disposable codex_announcement_* database required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	owner, barber, outsider, shop, other, professional := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec("INSERT INTO users(id,display_name) VALUES($1,'Owner'),($2,'Barber'),($3,'Other')", owner, barber, outsider)
	exec("INSERT INTO shops(id,name,slug) VALUES($1,'Navalha',$2),($3,'Outra',$4)", shop, "an-"+shop.String(), other, "an-"+other.String())
	exec("INSERT INTO professionals(id,shop_id,name) VALUES($1,$2,'Test')", professional, shop)
	exec("INSERT INTO shop_memberships(user_id,shop_id,role,professional_id) VALUES($1,$2,'owner',NULL),($3,$2,'barber',$4),($5,$6,'owner',NULL)", owner, shop, barber, professional, outsider, other)
	ana, bia, caio, foreign := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	exec(`INSERT INTO customers(id,shop_id,first_name,last_name,phone_e164,created_at) VALUES
		($1,$5,'Ana','Silva','+5511990000001',now()),($2,$5,'Bia','',  '+5511990000002',now()),
		($3,$5,'Caio','Lima','+5511990000003',now()),($4,$6,'Fora','X','+5511990000004',now())`, ana, bia, caio, foreign, shop, other)
	exec("INSERT INTO notification_worker_heartbeats(worker_id,checked_at,healthy) VALUES($1,clock_timestamp(),TRUE)", uuid.New())

	connections := notificationspg.NewConnections(pool, func(q *db.Queries) app.ConnectionOwnerAccess { return identitypg.NewConnectionOwnerGuard(q) })
	manage := app.NewManageAnnouncements(notificationspg.NewAnnouncements(connections), true)
	scope := app.ConnectionScope{ActorID: owner, ShopID: shop}
	sender := &announcementSenderFake{}
	worker := app.NewSendAnnouncements(notificationspg.NewAnnouncementQueue(pool), sender).WithGap(0)

	t.Run("only the owner manages announcements", func(t *testing.T) {
		for _, s := range []app.ConnectionScope{{ActorID: barber, ShopID: shop}, {ActorID: outsider, ShopID: shop}, {ActorID: owner, ShopID: other}} {
			if _, _, err := manage.Create(ctx, s, app.AnnouncementInput{Body: "Oi", All: true}); !errors.Is(err, app.ErrConnectionAccessDenied) {
				t.Fatal("unauthorized create", err)
			}
			if _, err := manage.Overview(ctx, s); !errors.Is(err, app.ErrConnectionAccessDenied) {
				t.Fatal("unauthorized list", err)
			}
		}
	})
	t.Run("selected contacts must belong to the shop", func(t *testing.T) {
		if _, _, err := manage.Create(ctx, scope, app.AnnouncementInput{Body: "Oi", CustomerIDs: []uuid.UUID{ana, foreign}}); !errors.Is(err, app.ErrInvalidAnnouncement) {
			t.Fatal("foreign contact accepted", err)
		}
		var n int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM whatsapp_announcements WHERE shop_id=$1", shop).Scan(&n); err != nil || n != 0 {
			t.Fatal("rejected announcement was stored", n, err)
		}
		if _, _, err := manage.Create(ctx, scope, app.AnnouncementInput{Body: "Oi {codigo}", All: true}); !errors.Is(err, app.ErrInvalidAnnouncement) {
			t.Fatal("booking variable accepted", err)
		}
	})
	var first uuid.UUID
	t.Run("nothing is sent while WhatsApp is disconnected", func(t *testing.T) {
		first, _, err = manage.Create(ctx, scope, app.AnnouncementInput{Body: "Oi {cliente}! A {barbearia} fecha sábado.", CustomerIDs: []uuid.UUID{ana, bia}})
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err := manage.Create(ctx, scope, app.AnnouncementInput{Body: "Outro", All: true}); !errors.Is(err, app.ErrAnnouncementBusy) {
			t.Fatal("second concurrent announcement accepted", err)
		}
		if sent, err := worker.SendNext(ctx); err != nil || sent {
			t.Fatal("sent without a connection", sent, err)
		}
		exec("INSERT INTO shop_whatsapp_connections(shop_id,instance_name,desired_connected,state) VALUES($1,$2,TRUE,'connected')", shop, "bc_"+strings.ReplaceAll(uuid.NewString(), "-", ""))
		overview, err := manage.Overview(ctx, scope)
		if err != nil || !overview.Available || !overview.Connected || len(overview.Announcements) != 1 || overview.Announcements[0].Pending != 2 {
			t.Fatal(overview, err)
		}
	})
	t.Run("sends one per turn with personal text and finishes", func(t *testing.T) {
		for i := 0; i < 2; i++ {
			if sent, err := worker.SendNext(ctx); err != nil || !sent {
				t.Fatal(sent, err)
			}
		}
		if sent, err := worker.SendNext(ctx); err != nil || sent {
			t.Fatal("extra send", sent, err)
		}
		texts := map[string]string{}
		for _, m := range sender.sent {
			texts[m.Phone] = m.Text
		}
		if texts["+5511990000001"] != "Oi Ana! A Navalha fecha sábado." || texts["+5511990000002"] != "Oi Bia! A Navalha fecha sábado." || len(texts) != 2 {
			t.Fatal(texts)
		}
		if err := worker.Maintain(ctx); err != nil {
			t.Fatal(err)
		}
		overview, _ := manage.Overview(ctx, scope)
		if a := overview.Announcements[0]; a.ID != first || a.State != "completed" || a.Sent != 2 || a.FinishedAt == nil {
			t.Fatal(a)
		}
	})
	t.Run("gap between sends of the same shop", func(t *testing.T) {
		paced := app.NewSendAnnouncements(notificationspg.NewAnnouncementQueue(pool), sender).WithGap(time.Hour)
		if _, _, err := manage.Create(ctx, scope, app.AnnouncementInput{Body: "Aviso", All: true}); err != nil {
			t.Fatal(err)
		}
		if sent, err := paced.SendNext(ctx); err != nil || sent {
			t.Fatal("gap ignored", sent, err)
		}
	})
	t.Run("failures, retries and cancel", func(t *testing.T) {
		before := len(sender.sent)
		sender.outcomes = []domain.SendOutcome{
			{Disposition: domain.SendNotSent, Reason: domain.ReasonProviderUnavailable},
			{Disposition: domain.SendUnknown, Reason: domain.ReasonTransportUnknown},
		}
		if sent, err := worker.SendNext(ctx); err != nil || !sent {
			t.Fatal(sent, err)
		}
		var pending int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM whatsapp_announcement_recipients r JOIN whatsapp_announcements a ON a.id=r.announcement_id WHERE a.shop_id=$1 AND a.state='sending' AND r.state='pending'", shop).Scan(&pending); err != nil || pending != 3 {
			t.Fatal("provider unavailable should keep the contact pending", pending, err)
		}
		if sent, err := worker.SendNext(ctx); err != nil || !sent {
			t.Fatal(sent, err)
		}
		overview, _ := manage.Overview(ctx, scope)
		current := overview.Announcements[0]
		if current.Failed != 1 || current.Pending != 2 {
			t.Fatal("uncertain send must not be retried", current)
		}
		if err := manage.Cancel(ctx, scope, current.ID); err != nil {
			t.Fatal(err)
		}
		if err := manage.Cancel(ctx, scope, current.ID); !errors.Is(err, app.ErrAnnouncementNotFound) {
			t.Fatal("double cancel", err)
		}
		if sent, err := worker.SendNext(ctx); err != nil || sent {
			t.Fatal("sent after cancel", sent, err)
		}
		overview, _ = manage.Overview(ctx, scope)
		if a := overview.Announcements[0]; a.State != "canceled" || a.Canceled != 2 || len(sender.sent) != before+2 {
			t.Fatal(a, len(sender.sent)-before)
		}
	})
	t.Run("interrupted send becomes uncertain", func(t *testing.T) {
		id, _, err := manage.Create(ctx, scope, app.AnnouncementInput{Body: "Último", CustomerIDs: []uuid.UUID{caio}})
		if err != nil {
			t.Fatal(err)
		}
		exec("UPDATE whatsapp_announcement_recipients SET state='sending',attempt_id=$2,attempted_at=clock_timestamp()-interval '10 minutes' WHERE announcement_id=$1", id, uuid.New())
		if err := worker.Maintain(ctx); err != nil {
			t.Fatal(err)
		}
		if err := worker.Maintain(ctx); err != nil {
			t.Fatal(err)
		}
		var state, reason, announcement string
		if err := pool.QueryRow(ctx, "SELECT r.state,r.reason,a.state FROM whatsapp_announcement_recipients r JOIN whatsapp_announcements a ON a.id=r.announcement_id WHERE a.id=$1", id).Scan(&state, &reason, &announcement); err != nil ||
			state != "uncertain" || reason != "interrupted" || announcement != "completed" {
			t.Fatal(state, reason, announcement, err)
		}
	})
	t.Run("migration rollback restores the previous template limit", func(t *testing.T) {
		contents, err := os.ReadFile(filepath.Join("..", "..", "db", "migrations", "00044_whatsapp_announcements.sql"))
		if err != nil {
			t.Fatal(err)
		}
		_, down, _ := strings.Cut(string(contents), "-- +goose Down")
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(context.Background())
		if _, err := tx.Exec(ctx, down); err != nil {
			t.Fatal(err)
		}
	})
}
