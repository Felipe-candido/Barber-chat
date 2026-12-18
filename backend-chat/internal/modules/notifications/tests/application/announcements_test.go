package application_test

import (
	"context"
	"errors"
	"testing"
	"time"

	app "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	"github.com/google/uuid"
)

type queueFake struct {
	send     app.AnnouncementSend
	found    bool
	finished []string
}

func (q *queueFake) Maintain(context.Context) error { return nil }
func (q *queueFake) Claim(_ context.Context, _ time.Duration, _ int, attempt uuid.UUID) (app.AnnouncementSend, bool, error) {
	q.send.AttemptID = attempt
	return q.send, q.found, nil
}
func (q *queueFake) Finish(_ context.Context, _ app.AnnouncementSend, state, reason string) error {
	q.finished = append(q.finished, state+":"+reason)
	return nil
}

type textFake struct {
	outcome domain.SendOutcome
	err     error
	got     []app.OutboundText
}

func (f *textFake) SendText(_ context.Context, m app.OutboundText) (domain.SendOutcome, error) {
	f.got = append(f.got, m)
	if f.outcome.Disposition == domain.SendAccepted {
		f.outcome.ProviderMessageID = "3EB0" + "ABCDEF0123456789"
	}
	return f.outcome, f.err
}

func TestAnnouncementOutcomes(t *testing.T) {
	for _, tc := range []struct {
		name    string
		outcome domain.SendOutcome
		err     error
		want    string
	}{
		{"accepted", domain.SendOutcome{Disposition: domain.SendAccepted}, nil, "sent:"},
		{"nothing left the server retries later", domain.SendOutcome{Disposition: domain.SendNotSent, Reason: domain.ReasonProviderUnavailable}, nil, "pending:provider_unavailable"},
		{"rejected number fails", domain.SendOutcome{Disposition: domain.SendNotSent, Reason: domain.ReasonProviderRejected}, nil, "failed:provider_rejected"},
		{"ambiguous never retried", domain.SendOutcome{Disposition: domain.SendUnknown, Reason: domain.ReasonTransportUnknown}, nil, "uncertain:transport_unknown"},
		{"adapter error is ambiguous", domain.SendOutcome{}, errors.New("boom"), "uncertain:transport_unknown"},
		{"malformed outcome is ambiguous", domain.SendOutcome{Disposition: domain.SendNotSent}, nil, "uncertain:invalid_response"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := &queueFake{found: true, send: app.AnnouncementSend{Body: "Oi {cliente}, {barbearia}", FirstName: " Ana\u200b ", ShopName: "Navalha", Phone: "+5511990000001", InstanceName: "bc_0123456789abcdef0123456789abcdef"}}
			s := &textFake{outcome: tc.outcome, err: tc.err}
			sent, err := app.NewSendAnnouncements(q, s).SendNext(context.Background())
			if err != nil || !sent || len(q.finished) != 1 || q.finished[0] != tc.want {
				t.Fatal(sent, err, q.finished)
			}
			if s.got[0].Text != "Oi Ana, Navalha" || s.got[0].AttemptID == uuid.Nil {
				t.Fatalf("%q", s.got[0].Text)
			}
		})
	}
	q := &queueFake{}
	if sent, err := app.NewSendAnnouncements(q, &textFake{}).SendNext(context.Background()); sent || err != nil {
		t.Fatal("sent with nothing due")
	}
}

func TestAnnouncementInputValidation(t *testing.T) {
	m := app.NewManageAnnouncements(nil, true)
	scope := app.ConnectionScope{ActorID: uuid.New(), ShopID: uuid.New()}
	id := uuid.New()
	for _, input := range []app.AnnouncementInput{
		{Body: "", All: true},
		{Body: "Oi {codigo}", All: true},
		{Body: "Oi"},
		{Body: "Oi", All: true, CustomerIDs: []uuid.UUID{id}},
		{Body: "Oi", CustomerIDs: []uuid.UUID{id, id}},
		{Body: "Oi", CustomerIDs: []uuid.UUID{uuid.Nil}},
		{Body: "Oi", CustomerIDs: make([]uuid.UUID, app.MaxAnnouncementRecipients+1)},
	} {
		if _, _, err := m.Create(context.Background(), scope, input); !errors.Is(err, app.ErrInvalidAnnouncement) {
			t.Fatal("invalid input accepted", input.Body, err)
		}
	}
}
