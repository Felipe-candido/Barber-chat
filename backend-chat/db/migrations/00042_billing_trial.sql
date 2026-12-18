-- +goose Up
-- The trial length is frozen per checkout attempt, like the price, so a retry
-- after a crash sends the same Stripe parameters. 0 keeps the old behavior.
ALTER TABLE public.billing_checkout_attempts
    ADD COLUMN trial_days SMALLINT NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 730);

-- Trial window reported by Stripe for the subscription ([from, until)). It is
-- access coverage without payment and is never stored as a paid invoice.
ALTER TABLE public.billing_subscriptions
    ADD COLUMN trial_from TIMESTAMPTZ,
    ADD COLUMN trial_until TIMESTAMPTZ,
    ADD CONSTRAINT billing_subscription_trial CHECK (
        (trial_from IS NULL AND trial_until IS NULL)
        OR (trial_from IS NOT NULL AND trial_until IS NOT NULL
            AND isfinite(trial_from) AND isfinite(trial_until) AND trial_until > trial_from));
-- Active now means confirmed paid coverage OR a provider trial window.
-- Pending (incomplete Checkout) still carries neither.
ALTER TABLE public.billing_subscriptions DROP CONSTRAINT billing_subscription_active_coverage,
    ADD CONSTRAINT billing_subscription_active_coverage CHECK (status <> 'active' OR paid_from IS NOT NULL OR trial_from IS NOT NULL),
    ADD CONSTRAINT billing_subscription_pending_trial CHECK (status <> 'pending' OR trial_from IS NULL);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.billing_subscriptions WHERE trial_from IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.billing_checkout_attempts WHERE trial_days <> 0) THEN
  RAISE EXCEPTION 'Billing trial rollback requires no recorded trials';
 END IF;
END $$;
-- +goose StatementEnd
ALTER TABLE public.billing_subscriptions DROP CONSTRAINT billing_subscription_pending_trial,
    DROP CONSTRAINT billing_subscription_active_coverage,
    ADD CONSTRAINT billing_subscription_active_coverage CHECK (status <> 'active' OR paid_from IS NOT NULL),
    DROP CONSTRAINT billing_subscription_trial,
    DROP COLUMN trial_until, DROP COLUMN trial_from;
ALTER TABLE public.billing_checkout_attempts DROP COLUMN trial_days;
