package http

import (
	"context"
	"errors"
	"net/http"

	"github.com/Felipe-candido/Barber-chat/internal/httpapi/response"
	app "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
)

func (h *LifecycleHandler) Checkout(w http.ResponseWriter, r *http.Request) {
	scope, id, ok := lifecycleScope(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	var out app.Checkout
	var err error
	if r.Method == http.MethodGet {
		out, err = h.manage.ReadCheckout(ctx, scope, id)
	} else {
		var input *app.CheckoutInput
		if !decode(w, r, &input) {
			return
		}
		keys := r.Header.Values("Idempotency-Key")
		if input == nil || len(keys) != 1 {
			response.Error(w, 400, "invalid_body", "checkout and idempotency key required")
			return
		}
		out, err = h.manage.SaveCheckout(ctx, scope, id, *input, keys[0])
	}
	switch {
	case err == nil:
		response.JSON(w, 200, out)
	case errors.Is(err, app.ErrInvalidCheckout):
		response.Error(w, 422, "invalid_checkout", "review checkout values and transfers")
	case errors.Is(err, app.ErrCheckoutChanged), errors.Is(err, domain.ErrAppointmentVersionConflict):
		response.Error(w, 409, "checkout_changed", "reload the checkout before continuing")
	case errors.Is(err, app.ErrBookingSubscriptionRequired):
		response.Error(w, 402, "shop_subscription_required", "active subscription required to record products")
	default:
		h.fail(w, r, err)
	}
}
