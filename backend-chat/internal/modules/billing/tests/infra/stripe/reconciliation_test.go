package stripe_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/Felipe-candido/Barber-chat/internal/modules/billing/application"
	"github.com/Felipe-candido/Barber-chat/internal/modules/billing/domain"
	"github.com/Felipe-candido/Barber-chat/internal/modules/billing/infra/stripe"
	"github.com/google/uuid"
)

func TestAuthoritativeStripeSnapshotAndPaidInvoiceValidation(t *testing.T) {
	for _, billingMode := range []domain.BillingMode{domain.BillingTest, domain.BillingLive} {
		t.Run(string(billingMode), func(t *testing.T) {
			for _, tc := range []struct {
				name   string
				mutate func(map[string]any, map[string]any, map[string]any)
				paid   bool
				status domain.SubscriptionStatus
			}{
				{"paid monthly", func(_, _, _ map[string]any) {}, true, domain.SubscriptionActive},
				{"active without paid invoice", func(_, invoice, _ map[string]any) { invoice["status"] = "open" }, false, domain.SubscriptionActive},
				{"canceled current state", func(sub, _, _ map[string]any) { sub["status"] = "canceled" }, true, domain.SubscriptionCanceled},
				{"collection paused", func(sub, _, _ map[string]any) { sub["pause_collection"] = map[string]any{"behavior": "void"} }, true, domain.SubscriptionSuspended},
				// Trialing maps to active, but without a trial window the store
				// downgrades it to pending: status alone never grants access.
				{"trialing without window", func(sub, _, _ map[string]any) { sub["status"] = "trialing" }, true, domain.SubscriptionActive},
				{"trialing window paused", func(sub, _, _ map[string]any) {
					sub["status"] = "trialing"
					sub["trial_start"], sub["trial_end"] = time.Now().Add(-time.Hour).Unix(), time.Now().Add(time.Hour).Unix()
					sub["pause_collection"] = map[string]any{"behavior": "void"}
				}, true, domain.SubscriptionSuspended},
				{"zero trial invoice is not payment", func(sub, invoice, payments map[string]any) {
					sub["status"] = "trialing"
					invoice["amount_paid"], invoice["amount_due"] = 0, 0
					line := invoice["lines"].(map[string]any)["data"].([]any)[0].(map[string]any)
					line["amount"] = 0
					payments["data"] = []any{}
				}, false, domain.SubscriptionActive},
				{"manual paid not accepted", func(_, _, payments map[string]any) { payments["data"] = []any{} }, false, domain.SubscriptionActive},
				{"full coupon grants coverage", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
				}, true, domain.SubscriptionActive},
				{"zero total without coupon is not coverage", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
					invoice["total_discount_amounts"] = []any{}
				}, false, domain.SubscriptionActive},
				{"partial coupon with nothing charged is not coverage", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
					invoice["total_discount_amounts"] = []any{map[string]any{"amount": 5000, "discount": "di_example"}}
				}, false, domain.SubscriptionActive},
				{"customer balance is not a coupon", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
					invoice["starting_balance"] = -9900
				}, false, domain.SubscriptionActive},
				{"trial ended early opens a paid period", func(_, invoice, _ map[string]any) {
					invoice["billing_reason"] = "subscription_update"
				}, true, domain.SubscriptionActive},
				{"trial ended early with full coupon", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
					invoice["billing_reason"] = "subscription_update"
				}, true, domain.SubscriptionActive},
				{"update proration is not coverage", func(_, invoice, _ map[string]any) {
					invoice["billing_reason"] = "subscription_update"
					line := invoice["lines"].(map[string]any)["data"].([]any)[0].(map[string]any)
					line["parent"].(map[string]any)["subscription_item_details"].(map[string]any)["proration"] = true
				}, false, domain.SubscriptionActive},
				{"coupon on a manual invoice is not coverage", func(_, invoice, payments map[string]any) {
					fullCoupon(invoice, payments)
					invoice["billing_reason"] = "manual"
				}, false, domain.SubscriptionActive},
				{"credit note invalidates", func(_, invoice, _ map[string]any) { invoice["post_payment_credit_notes_amount"] = 100 }, false, domain.SubscriptionActive},
				{"proration not coverage", func(_, invoice, _ map[string]any) {
					line := invoice["lines"].(map[string]any)["data"].([]any)[0].(map[string]any)
					line["parent"].(map[string]any)["subscription_item_details"].(map[string]any)["proration"] = true
				}, false, domain.SubscriptionActive},
			} {
				t.Run(tc.name, func(t *testing.T) {
					shop, attempt := uuid.New(), uuid.New()
					sessionID := "cs_" + string(billingMode) + "_example"
					a := application.CheckoutAttempt{ID: attempt, ShopID: shop, PriceID: "price_example", SessionID: sessionID}
					session := sessionJSON(a)
					session["id"] = sessionID
					session["livemode"] = billingMode.Live()
					session["status"] = "complete"
					session["url"] = nil
					session["subscription"] = "sub_example"
					price := map[string]any{"id": "price_example", "currency": "brl", "type": "recurring", "unit_amount": 9900, "recurring": map[string]any{"interval": "month", "interval_count": 1}}
					sub := map[string]any{"id": "sub_example", "object": "subscription", "customer": "cus_example", "livemode": billingMode.Live(), "status": "active", "currency": "brl", "collection_method": "charge_automatically", "latest_invoice": "in_example",
						"items": map[string]any{"has_more": false, "data": []any{map[string]any{"quantity": 1, "price": price}}}}
					invoice := map[string]any{"id": "in_example", "object": "invoice", "customer": "cus_example", "livemode": billingMode.Live(), "status": "paid", "currency": "brl", "collection_method": "charge_automatically", "billing_reason": "subscription_create", "amount_paid": 9900, "amount_due": 9900, "amount_remaining": 0,
						"parent": map[string]any{"type": "subscription_details", "subscription_details": map[string]any{"subscription": "sub_example"}},
						"lines": map[string]any{"has_more": false, "data": []any{map[string]any{"currency": "brl", "amount": 9900, "quantity": 1, "period": map[string]any{"start": time.Now().Add(-time.Hour).Unix(), "end": time.Now().Add(time.Hour).Unix()},
							"pricing": map[string]any{"type": "price_details", "price_details": map[string]any{"price": "price_example"}},
							"parent":  map[string]any{"type": "subscription_item_details", "subscription_item_details": map[string]any{"subscription": "sub_example", "proration": false}}}}}}
					payments := map[string]any{"object": "list", "has_more": false, "data": []any{map[string]any{"status": "paid", "amount_paid": 9900, "invoice": "in_example", "currency": "brl", "livemode": billingMode.Live(), "payment": map[string]any{"type": "payment_intent", "payment_intent": "pi_example"}}}}
					tc.mutate(sub, invoice, payments)
					client, _ := stripe.NewClientForMode("sk_"+string(billingMode)+"_example", billingMode, &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
						if r.Method != "GET" {
							t.Fatal("reconciliation mutated Stripe")
						}
						switch r.URL.Path {
						case "/v1/checkout/sessions":
							if r.URL.Query().Get("subscription") != "sub_example" || r.URL.Query().Get("limit") != "2" {
								t.Fatal("unscoped Session recovery query")
							}
							return jsonResponse(map[string]any{"object": "list", "has_more": false, "data": []any{session}}), nil
						case "/v1/checkout/sessions/" + sessionID:
							return jsonResponse(session), nil
						case "/v1/subscriptions/sub_example":
							return jsonResponse(sub), nil
						case "/v1/invoices/in_example":
							return jsonResponse(invoice), nil
						case "/v1/invoice_payments":
							if r.URL.Query().Get("invoice") != "in_example" {
								t.Fatal("wrong invoice payment query")
							}
							return jsonResponse(payments), nil
						default:
							t.Fatal("unexpected request", r.URL.Path)
							return nil, nil
						}
					})})
					target := application.ReconciliationTarget{Account: application.CheckoutAccount{ShopID: shop, CustomerID: "cus_example"}, Attempt: a, SubscriptionID: "sub_example"}
					if tc.name == "paid monthly" {
						target.Attempt.SessionID = ""
					}
					got, err := client.ReadSubscriptionSnapshot(context.Background(), target)
					if err != nil || got.Status != tc.status || len(got.Invoices) != 1 || got.Invoices[0].Eligible != tc.paid {
						t.Fatal(got, err)
					}
				})
			}
		})
	}
}

func TestTrialWindowComesFromStripeSubscription(t *testing.T) {
	start, end := time.Now().Add(-time.Hour).Truncate(time.Second), time.Now().Add(7*24*time.Hour).Truncate(time.Second)
	for _, tc := range []struct {
		name       string
		start, end any
		want       domain.Coverage
	}{
		{"window", start.Unix(), end.Unix(), domain.Coverage{From: start.UTC(), Until: end.UTC()}},
		{"missing", nil, nil, domain.Coverage{}},
		{"inverted", end.Unix(), start.Unix(), domain.Coverage{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			shop, attempt := uuid.New(), uuid.New()
			a := application.CheckoutAttempt{ID: attempt, ShopID: shop, PriceID: "price_example", SessionID: "cs_test_example"}
			session := sessionJSON(a)
			session["id"], session["status"], session["url"], session["subscription"] = "cs_test_example", "complete", nil, "sub_example"
			price := map[string]any{"id": "price_example", "currency": "brl", "type": "recurring", "unit_amount": 3990, "recurring": map[string]any{"interval": "month", "interval_count": 1}}
			sub := map[string]any{"id": "sub_example", "object": "subscription", "customer": "cus_example", "livemode": false, "status": "trialing", "currency": "brl", "collection_method": "charge_automatically",
				"trial_start": tc.start, "trial_end": tc.end, "items": map[string]any{"has_more": false, "data": []any{map[string]any{"quantity": 1, "price": price}}}}
			client, _ := stripe.NewClientForMode("sk_test_example", domain.BillingTest, &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
				switch r.URL.Path {
				case "/v1/checkout/sessions/cs_test_example":
					return jsonResponse(session), nil
				case "/v1/subscriptions/sub_example":
					return jsonResponse(sub), nil
				default:
					t.Fatal("unexpected request", r.URL.Path)
					return nil, nil
				}
			})})
			got, err := client.ReadSubscriptionSnapshot(context.Background(), application.ReconciliationTarget{Account: application.CheckoutAccount{ShopID: shop, CustomerID: "cus_example"}, Attempt: a, SubscriptionID: "sub_example"})
			if err != nil || got.Status != domain.SubscriptionActive || !got.Trial.From.Equal(tc.want.From) || !got.Trial.Until.Equal(tc.want.Until) {
				t.Fatal(got.Status, got.Trial, err)
			}
		})
	}
}

// fullCoupon models a cycle invoice zeroed by a 100% coupon: Stripe marks it
// paid with no payment and records the discount against the whole line.
func fullCoupon(invoice, payments map[string]any) {
	invoice["billing_reason"] = "subscription_cycle"
	invoice["amount_paid"], invoice["amount_due"], invoice["amount_remaining"], invoice["total"] = 0, 0, 0, 0
	invoice["total_discount_amounts"] = []any{map[string]any{"amount": 9900, "discount": "di_example"}}
	payments["data"] = []any{}
}
