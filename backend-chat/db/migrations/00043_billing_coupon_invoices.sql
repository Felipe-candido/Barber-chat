-- +goose Up
-- A subscription invoice zeroed by a 100% coupon (applied by the operator in
-- Stripe) is confirmed coverage with nothing charged. The Stripe adapter only
-- accepts zero when the discounts account for the whole subscription line.
ALTER TABLE public.billing_paid_invoices DROP CONSTRAINT billing_paid_invoices_amount_paid_check,
    ADD CONSTRAINT billing_paid_invoices_amount_paid_check CHECK (amount_paid >= 0);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.billing_paid_invoices WHERE amount_paid = 0) THEN
  RAISE EXCEPTION 'Coupon invoice rollback requires no fully discounted invoices';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE public.billing_paid_invoices DROP CONSTRAINT billing_paid_invoices_amount_paid_check,
    ADD CONSTRAINT billing_paid_invoices_amount_paid_check CHECK (amount_paid > 0);
