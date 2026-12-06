package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/modules/booking/domain"
	"github.com/google/uuid"
)

var (
	ErrInvalidCheckout = errors.New("invalid checkout")
	ErrCheckoutChanged = errors.New("checkout changed")
)

type CheckoutTransfer struct {
	Method string `json:"method"`
	Cents  int64  `json:"cents"`
	Refund bool   `json:"refund,omitempty"`
	Reason string `json:"reason,omitempty"`
}

type CheckoutProduct struct {
	ID         uuid.UUID `json:"product_id"`
	Quantity   int64     `json:"quantity"`
	PriceCents int64     `json:"expected_unit_price_cents"`
	Version    int64     `json:"expected_product_version"`
}

type CheckoutInput struct {
	AppointmentVersion int64              `json:"appointment_version"`
	PriceVersion       int64              `json:"price_version"`
	Revision           int                `json:"revision"`
	ProductsCents      int64              `json:"products_cents"`
	DiscountCents      int64              `json:"discount_cents"`
	TipCents           int64              `json:"tip_cents"`
	Close              bool               `json:"close"`
	Products           []CheckoutProduct  `json:"products"`
	Transfers          []CheckoutTransfer `json:"transfers"`
}

type CheckoutSale struct {
	ID         uuid.UUID          `json:"id"`
	Status     string             `json:"status"`
	TotalCents int64              `json:"total_cents"`
	Items      []CheckoutSaleItem `json:"items"`
}

type CheckoutSaleItem struct {
	Name       string `json:"name"`
	Quantity   int    `json:"quantity"`
	TotalCents int64  `json:"total_cents"`
}

type CheckoutEntry struct {
	Revision         int                `json:"revision"`
	ActorID          uuid.UUID          `json:"actor_id"`
	Key, Fingerprint [32]byte           `json:"-"`
	TipCents         int64              `json:"tip_cents"`
	Transfers        []CheckoutTransfer `json:"transfers"`
	CreatedAt        time.Time          `json:"created_at"`
}

type Checkout struct {
	AppointmentVersion int64           `json:"appointment_version"`
	PriceVersion       int64           `json:"price_version"`
	Status             domain.Status   `json:"status"`
	Service            string          `json:"service"`
	OriginalCents      int64           `json:"original_cents"`
	ServiceCents       int64           `json:"service_cents"`
	ProductsCents      int64           `json:"products_cents"`
	TipCents           int64           `json:"tip_cents"`
	ReceivedCents      int64           `json:"received_cents"`
	TotalCents         int64           `json:"total_cents"`
	BalanceCents       int64           `json:"balance_cents"`
	Revision           int             `json:"revision"`
	Sales              []CheckoutSale  `json:"sales"`
	Entries            []CheckoutEntry `json:"entries"`
}

type AppointmentCheckoutStore interface {
	ListCheckoutSales(context.Context, uuid.UUID, uuid.UUID) ([]CheckoutSale, error)
	ListCheckoutEntries(context.Context, uuid.UUID, uuid.UUID) ([]CheckoutEntry, error)
	AppendCheckoutEntry(context.Context, uuid.UUID, uuid.UUID, CheckoutEntry) error
}
type CheckoutProducts interface {
	RegisterCheckoutProducts(context.Context, LifecycleScope, uuid.UUID, []CheckoutProduct, string) (CheckoutSale, error)
}

func (uc *ManageAppointmentStatus) ReadCheckout(ctx context.Context, scope LifecycleScope, id uuid.UUID) (Checkout, error) {
	var current Checkout
	err := uc.tx.WithinAppointmentLifecycleTx(ctx, func(ctx context.Context, tx AppointmentLifecycleTx) error {
		if err := authorizeAppointment(ctx, tx, scope, id); err != nil {
			return err
		}
		var err error
		current, err = loadCheckout(ctx, tx, scope.ShopID, id)
		return err
	})
	return current, err
}

func loadCheckout(ctx context.Context, tx AppointmentLifecycleTx, shopID, id uuid.UUID) (Checkout, error) {
	if tx.Checkout == nil {
		return Checkout{}, ErrInconsistentBookingData
	}
	detail, err := tx.Store.ReadDetail(ctx, shopID, id)
	if err != nil {
		return Checkout{}, err
	}
	sales, err := tx.Checkout.ListCheckoutSales(ctx, shopID, id)
	if err != nil {
		return Checkout{}, err
	}
	entries, err := tx.Checkout.ListCheckoutEntries(ctx, shopID, id)
	if err != nil {
		return Checkout{}, err
	}
	a := detail.Appointment
	out := Checkout{AppointmentVersion: a.Version, PriceVersion: a.PriceVersion, Status: a.Appointment.Status,
		Service: a.Appointment.Service.Name, OriginalCents: a.Appointment.Service.PriceCents, ServiceCents: a.ServicePriceCents,
		Sales: sales, Entries: entries}
	if out.Status == domain.StatusCancelled || out.Status == domain.StatusNoShow {
		out.ServiceCents = 0
	}
	for _, sale := range sales {
		if sale.Status == "recorded" {
			if sale.TotalCents < 0 || sale.TotalCents > maxAppointmentPriceValue-out.ProductsCents {
				return Checkout{}, ErrInvalidCheckout
			}
			out.ProductsCents += sale.TotalCents
		}
	}
	for _, entry := range entries {
		out.Revision = entry.Revision
		out.TipCents = entry.TipCents
		for _, transfer := range entry.Transfers {
			if transfer.Refund {
				out.ReceivedCents -= transfer.Cents
			} else {
				out.ReceivedCents += transfer.Cents
			}
		}
	}
	if out.ServiceCents+out.ProductsCents+out.TipCents > maxAppointmentPriceValue {
		return Checkout{}, ErrInvalidCheckout
	}
	out.TotalCents = out.ServiceCents + out.ProductsCents + out.TipCents
	out.BalanceCents = out.TotalCents - out.ReceivedCents
	return out, nil
}

func (uc *ManageAppointmentStatus) SaveCheckout(ctx context.Context, scope LifecycleScope, id uuid.UUID, input CheckoutInput, key string) (Checkout, error) {
	raw, err := hex.DecodeString(key)
	if err != nil || len(raw) != 32 || hex.EncodeToString(raw) != key || len(input.Products) > 25 || len(input.Transfers) > 12 ||
		input.DiscountCents < 0 || input.TipCents < 0 || input.TipCents > maxAppointmentPriceValue {
		return Checkout{}, ErrInvalidCheckout
	}
	encoded, err := json.Marshal(input)
	if err != nil {
		return Checkout{}, err
	}
	entry := CheckoutEntry{ActorID: scope.ActorID, Key: sha256.Sum256(raw), Fingerprint: sha256.Sum256(encoded), TipCents: input.TipCents, Transfers: input.Transfers}
	if entry.Transfers == nil {
		entry.Transfers = []CheckoutTransfer{}
	}
	var out Checkout
	err = uc.tx.WithinAppointmentLifecycleTx(ctx, func(ctx context.Context, tx AppointmentLifecycleTx) error {
		if err := authorizeAppointment(ctx, tx, scope, id); err != nil {
			return err
		}
		a, found, err := tx.Store.LockAppointment(ctx, scope.ShopID, id)
		if err != nil {
			return err
		}
		if !found {
			return ErrAppointmentNotFound
		}
		current, err := loadCheckout(ctx, tx, scope.ShopID, id)
		if err != nil {
			return err
		}
		for _, existing := range current.Entries {
			if existing.ActorID == entry.ActorID && existing.Key == entry.Key {
				if existing.Fingerprint != entry.Fingerprint {
					return ErrCheckoutChanged
				}
				out = current
				return nil
			}
		}
		if input.Revision != current.Revision || input.AppointmentVersion != current.AppointmentVersion ||
			input.PriceVersion != current.PriceVersion || input.ProductsCents != current.ProductsCents {
			return ErrCheckoutChanged
		}
		if input.DiscountCents > current.ServiceCents {
			return ErrInvalidCheckout
		}
		if a.Status == domain.StatusCancelled || a.Status == domain.StatusNoShow {
			if input.DiscountCents != 0 || input.Close || len(input.Products) != 0 || input.TipCents != current.TipCents || len(input.Transfers) == 0 {
				return ErrInvalidCheckout
			}
			for _, transfer := range input.Transfers {
				if !transfer.Refund {
					return ErrInvalidCheckout
				}
			}
		}
		now, err := tx.Store.Now(ctx)
		if err != nil {
			return err
		}
		if !input.Close && len(input.Products) == 0 && len(input.Transfers) == 0 && input.DiscountCents == 0 && input.TipCents == current.TipCents {
			return ErrInvalidCheckout
		}
		if now.Before(a.StartsAt) {
			return domain.ErrAppointmentTransitionTooEarly
		}
		if input.Close && a.Status != domain.StatusCompleted {
			changed, err := a.ChangeByStaff(scope.ActorID, domain.StatusCompleted, "Atendimento concluído pela comanda", a.Version, now)
			if err != nil {
				return err
			}
			saved, err := tx.Store.SaveStaffStatus(ctx, changed, a.Version)
			if err != nil {
				return err
			}
			if !saved {
				return ErrCheckoutChanged
			}
		}
		service := current.ServiceCents - input.DiscountCents
		if input.DiscountCents != 0 {
			if current.PriceVersion >= maxAppointmentPriceValue {
				return ErrInvalidCheckout
			}
			if err := tx.Store.AppendPriceAdjustment(ctx, scope, id, current.PriceVersion+1, service); err != nil {
				return err
			}
		}
		products := current.ProductsCents
		if len(input.Products) != 0 {
			if tx.Products == nil {
				return ErrInconsistentBookingData
			}
			productKey := sha256.Sum256(append([]byte("appointment-checkout-products:"), raw...))
			sale, err := tx.Products.RegisterCheckoutProducts(ctx, scope, id, input.Products, hex.EncodeToString(productKey[:]))
			if err != nil {
				return err
			}
			if sale.TotalCents < 0 || sale.TotalCents > maxAppointmentPriceValue-products {
				return ErrInvalidCheckout
			}
			products += sale.TotalCents
		}
		total := service + products + input.TipCents
		if total > maxAppointmentPriceValue || !validCheckoutTransfers(current, entry.Transfers, total) {
			return ErrInvalidCheckout
		}
		entry.Revision = current.Revision + 1
		if err := tx.Checkout.AppendCheckoutEntry(ctx, scope.ShopID, id, entry); err != nil {
			return err
		}
		out, err = loadCheckout(ctx, tx, scope.ShopID, id)
		return err
	})
	return out, err
}

func validCheckoutTransfers(current Checkout, transfers []CheckoutTransfer, total int64) bool {
	balance := map[string]int64{"pix": 0, "card": 0, "cash": 0}
	for _, entry := range current.Entries {
		for _, transfer := range entry.Transfers {
			if transfer.Refund {
				balance[transfer.Method] -= transfer.Cents
			} else {
				balance[transfer.Method] += transfer.Cents
			}
		}
	}
	received := current.ReceivedCents
	for _, transfer := range transfers {
		value, ok := balance[transfer.Method]
		if !ok || transfer.Cents < 1 || transfer.Cents > maxAppointmentPriceValue {
			return false
		}
		if transfer.Refund {
			if transfer.Cents > value || !domain.ValidStatusReason(transfer.Reason) {
				return false
			}
			balance[transfer.Method] = value - transfer.Cents
			received -= transfer.Cents
		} else {
			if transfer.Reason != "" || transfer.Cents > total-received {
				return false
			}
			balance[transfer.Method] = value + transfer.Cents
			received += transfer.Cents
		}
	}
	return true
}
