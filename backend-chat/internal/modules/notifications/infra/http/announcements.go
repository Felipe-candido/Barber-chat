package http

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/httpapi/response"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/notifications/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/notifications/domain"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type AnnouncementHandler struct {
	announcements *app.ManageAnnouncements
	timeout       time.Duration
}

func NewAnnouncementHandler(announcements *app.ManageAnnouncements, timeout time.Duration) *AnnouncementHandler {
	if timeout <= 0 {
		timeout = 20 * time.Second
	}
	return &AnnouncementHandler{announcements, timeout}
}

type announcementJSON struct {
	ID         uuid.UUID  `json:"id"`
	Body       string     `json:"body"`
	State      string     `json:"state"`
	CreatedAt  time.Time  `json:"created_at"`
	FinishedAt *time.Time `json:"finished_at"`
	Total      int        `json:"total"`
	Sent       int        `json:"sent"`
	Failed     int        `json:"failed"`
	Pending    int        `json:"pending"`
	Canceled   int        `json:"canceled"`
}

type announcementsJSON struct {
	Available     bool               `json:"available"`
	Connected     bool               `json:"connected"`
	MaxRecipients int                `json:"max_recipients"`
	DailyLimit    int                `json:"daily_limit"`
	MaxBodyRunes  int                `json:"max_body_length"`
	Variables     []string           `json:"variables"`
	Announcements []announcementJSON `json:"announcements"`
}

func (h *AnnouncementHandler) List(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	scope, ok := connectionScope(r)
	if !ok {
		announcementFailure(w, app.ErrDeliveryAccessDenied)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	overview, err := h.announcements.Overview(ctx, scope)
	if err != nil {
		announcementFailure(w, err)
		return
	}
	body := announcementsJSON{Available: overview.Available, Connected: overview.Connected, MaxRecipients: app.MaxAnnouncementRecipients,
		DailyLimit: app.AnnouncementDailyLimit, MaxBodyRunes: domain.MaxMessageBodyRunes, Variables: domain.AnnouncementVariables, Announcements: []announcementJSON{}}
	for _, a := range overview.Announcements {
		body.Announcements = append(body.Announcements, announcementJSON{a.ID, a.Body, a.State, a.CreatedAt, a.FinishedAt, a.Total, a.Sent, a.Failed, a.Pending, a.Canceled})
	}
	response.JSON(w, 200, body)
}

func (h *AnnouncementHandler) Create(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	scope, ok := connectionScope(r)
	if !ok {
		announcementFailure(w, app.ErrDeliveryAccessDenied)
		return
	}
	var body *struct {
		Body        *string     `json:"body"`
		Recipients  string      `json:"recipients"`
		CustomerIDs []uuid.UUID `json:"customer_ids"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64*1024)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(&body) != nil || body == nil || body.Body == nil || (body.Recipients != "all" && body.Recipients != "selected") || d.Decode(new(any)) != io.EOF {
		response.Error(w, 400, "invalid_body", "message body and recipients (all or selected) required")
		return
	}
	input := app.AnnouncementInput{Body: *body.Body, All: body.Recipients == "all"}
	if !input.All {
		input.CustomerIDs = body.CustomerIDs
	} else if len(body.CustomerIDs) > 0 {
		response.Error(w, 400, "invalid_body", "customer_ids only with selected recipients")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	id, count, err := h.announcements.Create(ctx, scope, input)
	if err != nil {
		announcementFailure(w, err)
		return
	}
	response.JSON(w, 201, struct {
		ID         uuid.UUID `json:"id"`
		Recipients int       `json:"recipients"`
	}{id, count})
}

func (h *AnnouncementHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	scope, ok := connectionScope(r)
	if !ok {
		announcementFailure(w, app.ErrDeliveryAccessDenied)
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "announcementID"))
	if err != nil || id == uuid.Nil {
		announcementFailure(w, app.ErrAnnouncementNotFound)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	if err := h.announcements.Cancel(ctx, scope, id); err != nil {
		announcementFailure(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func announcementFailure(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, app.ErrDeliveryAccessDenied) || errors.Is(err, app.ErrConnectionAccessDenied):
		response.Error(w, 403, "access_denied", "announcement access denied")
	case errors.Is(err, app.ErrInvalidAnnouncement):
		response.Error(w, 400, "invalid_announcement", "check the message, its variables and the chosen contacts")
	case errors.Is(err, app.ErrAnnouncementNoRecipient):
		response.Error(w, 400, "no_recipients", "no contacts to send to")
	case errors.Is(err, app.ErrAnnouncementTooLarge):
		response.Error(w, 400, "too_many_recipients", "too many contacts for one announcement")
	case errors.Is(err, app.ErrAnnouncementBusy):
		response.Error(w, 409, "announcement_in_progress", "another announcement is still sending")
	case errors.Is(err, app.ErrAnnouncementNotFound):
		response.Error(w, 404, "announcement_not_found", "announcement not found or already finished")
	case errors.Is(err, app.ErrAnnouncementUnavailable):
		response.Error(w, 503, "announcements_unavailable", "automatic sending is not available right now")
	default:
		response.Error(w, 503, "temporarily_unavailable", "announcement request could not be completed; check current status before retrying")
	}
}
