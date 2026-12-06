package infra

import (
	"context"
	"errors"
	"time"

	booking "github.com/Felipe-candido/Barber-chat/internal/modules/booking/application"
	sales "github.com/Felipe-candido/Barber-chat/internal/modules/sales/application"
	salesdomain "github.com/Felipe-candido/Barber-chat/internal/modules/sales/domain"
	"github.com/google/uuid"
)

// The appointment workflow owns the transaction. Product sales and stock mutations join it.
type checkoutSaleTransaction struct{ sales.SalesTx }

func NewAppointmentCheckout(tx sales.SalesTx) booking.CheckoutProducts {
	return checkoutSaleTransaction{tx}
}

func (tx checkoutSaleTransaction) WithinSalesTx(ctx context.Context, fn func(context.Context, sales.SalesTx) error) error {
	return fn(ctx, tx.SalesTx)
}

func (tx checkoutSaleTransaction) RegisterCheckoutProducts(ctx context.Context, scope booking.LifecycleScope, id uuid.UUID, lines []booking.CheckoutProduct, key string) (booking.CheckoutSale, error) {
	items := make([]sales.SaleItemInput, len(lines))
	for i, p := range lines {
		items[i] = sales.SaleItemInput{ProductID: p.ID, Quantity: p.Quantity, ExpectedProductVersion: p.Version, ExpectedUnitPriceCents: p.PriceCents}
	}
	result, err := sales.NewRegisterSale(tx, time.Now).Execute(ctx, sales.RegisterSaleInput{Scope: sales.SalesScope{ActorID: scope.ActorID, ShopID: scope.ShopID}, AppointmentID: id, Items: items, IdempotencyKey: key})
	switch {
	case errors.Is(err, sales.ErrSaleStockUnavailable), errors.Is(err, sales.ErrSalePriceChanged), errors.Is(err, sales.ErrSaleProductUnavailable):
		return booking.CheckoutSale{}, booking.ErrCheckoutChanged
	case errors.Is(err, salesdomain.ErrInvalidSaleItem):
		return booking.CheckoutSale{}, booking.ErrInvalidCheckout
	case errors.Is(err, sales.ErrSaleSubscriptionRequired):
		return booking.CheckoutSale{}, booking.ErrBookingSubscriptionRequired
	}
	return booking.CheckoutSale{ID: result.ID, Status: string(result.Status), TotalCents: result.TotalCents}, err
}
