package http

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/httpapi/response"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
)

type AppointmentEditHandler struct {
	edit         *application.ManageAppointmentEdit
	timeout      time.Duration
	logger       *slog.Logger
	confirmation application.BookingConfirmationDispatcher
}

func (h *AppointmentEditHandler) WithBookingConfirmation(dispatcher application.BookingConfirmationDispatcher) {
	h.confirmation = dispatcher
}

func NewAppointmentEditHandler(edit *application.ManageAppointmentEdit, timeout time.Duration, logger *slog.Logger) *AppointmentEditHandler {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &AppointmentEditHandler{edit: edit, timeout: timeout, logger: logger}
}

func (h *AppointmentEditHandler) Availability(w http.ResponseWriter, r *http.Request) {
	scope, id, ok := appointmentStaffScope(w, r)
	if !ok {
		return
	}
	query, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || len(query) != 3 || len(query["service_id"]) != 1 || len(query["professional_id"]) != 1 || len(query["date"]) != 1 {
		h.fail(w, r, application.ErrInvalidAppointment)
		return
	}
	service, serviceErr := uuid.Parse(query.Get("service_id"))
	professional, professionalErr := uuid.Parse(query.Get("professional_id"))
	if serviceErr != nil || professionalErr != nil {
		h.fail(w, r, application.ErrInvalidAppointment)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	out, err := h.edit.Availability(ctx, application.AppointmentEditScope{LifecycleScope: scope, AppointmentID: id}, application.AppointmentEditSelection{ServiceID: service, ProfessionalID: professional}, query.Get("date"))
	if err != nil {
		h.fail(w, r, err)
		return
	}
	type slot struct {
		StartsAt time.Time `json:"starts_at"`
		EndsAt   time.Time `json:"ends_at"`
	}
	slots := make([]slot, 0, len(out.Slots))
	for _, s := range out.Slots {
		slots = append(slots, slot(s))
	}
	response.JSON(w, 200, struct {
		Timezone string `json:"shop_timezone"`
		Slots    []slot `json:"slots"`
	}{out.ShopTimezone, slots})
}

func (h *AppointmentEditHandler) Save(w http.ResponseWriter, r *http.Request) {
	scope, id, ok := lifecycleScope(w, r)
	if !ok {
		return
	}
	var input *struct {
		ServiceID       uuid.UUID `json:"service_id"`
		ProfessionalID  uuid.UUID `json:"professional_id"`
		StartsAt        time.Time `json:"starts_at"`
		ExpectedVersion int64     `json:"expected_version"`
	}
	if !decode(w, r, &input) {
		return
	}
	if input == nil {
		h.fail(w, r, application.ErrInvalidAppointment)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	out, err := h.edit.Save(ctx, application.AppointmentEditScope{LifecycleScope: scope, AppointmentID: id}, application.AppointmentEditSelection{ServiceID: input.ServiceID, ProfessionalID: input.ProfessionalID}, input.StartsAt, input.ExpectedVersion)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	if h.confirmation != nil && !out.Replayed {
		_, _ = h.confirmation.DispatchConfirmation(ctx, scope.ShopID, id, true)
	}
	response.JSON(w, 200, lifecycleReceipt(out))
}

func (h *AppointmentEditHandler) fail(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, application.ErrInvalidAppointment):
		response.Error(w, 422, "invalid_appointment_edit", "valid service, professional, date and version required")
	case errors.Is(err, application.ErrAppointmentAccessDenied):
		response.Error(w, 403, "access_denied", "appointment access denied")
	case errors.Is(err, application.ErrAppointmentNotFound):
		response.Error(w, 404, "appointment_not_found", "appointment not found in this shop")
	case errors.Is(err, application.ErrBookingOptionNotFound):
		response.Error(w, 409, "appointment_edit_option_unavailable", "service or professional unavailable")
	case errors.Is(err, application.ErrAppointmentEditClosed):
		response.Error(w, 409, "appointment_edit_closed", "only upcoming appointments can be edited")
	case errors.Is(err, application.ErrAppointmentHasSales):
		response.Error(w, 409, "appointment_edit_has_sales", "linked sales prevent transferring this appointment")
	case errors.Is(err, application.ErrAppointmentHasServiceItems):
		response.Error(w, 409, "appointment_edit_has_services", "only the time can change for a combined booking")
	case errors.Is(err, domain.ErrAppointmentVersionConflict):
		response.Error(w, 409, "appointment_version_changed", "reload the appointment")
	case errors.Is(err, application.ErrSlotUnavailable):
		response.Error(w, 409, "slot_unavailable", "slot is no longer available")
	default:
		h.logger.ErrorContext(r.Context(), "appointment schedule request unavailable", "request_id", chimiddleware.GetReqID(r.Context()))
		response.Error(w, 503, "appointment_edit_unavailable", "could not confirm appointment schedule")
	}
}
