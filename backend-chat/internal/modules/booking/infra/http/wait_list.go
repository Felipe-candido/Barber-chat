package http

import (
	"context"
	"errors"
	"net/http"

	"github.com/Felipe-candido/Barber-chat/internal/httpapi/response"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *TimeOffHandler) WaitList(contacts app.CustomerNormalizer) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		scope, ok := staffBookingAuthority(r)
		if !ok {
			response.Error(w, 403, "access_denied", "staff access required")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
		defer cancel()
		var err error
		switch r.Method {
		case http.MethodGet:
			var entries []app.WaitEntry
			entries, err = h.manage.WaitList(ctx, scope)
			if err == nil {
				response.JSON(w, 200, entries)
				return
			}
		case http.MethodPost:
			var in *app.WaitEntry
			if !decode(w, r, &in) {
				return
			}
			if in == nil {
				response.Error(w, 400, "invalid_body", "wait list entry required")
				return
			}
			err = h.manage.AddWait(ctx, scope, *in, contacts)
		case http.MethodDelete:
			id, parseErr := uuid.Parse(chi.URLParam(r, "waitID"))
			if parseErr != nil {
				response.Error(w, 422, "invalid_appointment", "wait list entry required")
				return
			}
			err = h.manage.RemoveWait(ctx, scope, id)
		}
		switch {
		case err == nil:
			w.WriteHeader(204)
		case errors.Is(err, app.ErrWaitListChanged):
			response.Error(w, 409, "wait_list_changed", "reload the wait list")
		case errors.Is(err, app.ErrInvalidCustomer):
			response.Error(w, 422, "invalid_customer", "check contact information")
		case errors.Is(err, app.ErrInvalidAppointment):
			response.Error(w, 422, "invalid_appointment", "check the professional, service and date")
		default:
			h.failure(w, err)
		}
	}
}
