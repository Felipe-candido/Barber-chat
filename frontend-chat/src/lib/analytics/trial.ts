import type { CommercialStatus } from "../api/shop-commercial";
import type { SubscriptionCheckout, SubscriptionOffer } from "../api/subscription-checkout";
import { canStoreAnalytics, trackOnce, TRIAL_CHECKOUT_PREFIX } from "./client";

// Allow time for the Stripe webhook after a checkout completes near expiry.
const RETURN_GRACE_MS = 60 * 60 * 1000;
type TrialCheckout = Pick<SubscriptionOffer, "amount_cents" | "currency" | "plan_key"> & {
  expiresAt: number;
};

export function rememberTrialCheckout(offer: SubscriptionOffer, checkout: SubscriptionCheckout) {
  if (!canStoreAnalytics() || !checkout.livemode) return;
  const key = TRIAL_CHECKOUT_PREFIX + offer.shop_id;
  const pending: TrialCheckout = {
    amount_cents: offer.amount_cents,
    currency: offer.currency,
    plan_key: offer.plan_key,
    expiresAt: Date.parse(checkout.expires_at) + RETURN_GRACE_MS,
  };
  try {
    if (offer.trial_days > 0 && !offer.recovering)
      localStorage.setItem(key, JSON.stringify(pending));
    else localStorage.removeItem(key);
  } catch {
    // Checkout is still usable if measurement storage is blocked.
  }
}

export function trackConfirmedTrial(status: CommercialStatus, checkoutReturn: string | null) {
  if (!canStoreAnalytics() || checkoutReturn !== "returned") return;
  const subscription = status.subscription;
  if (
    !status.publication_managed ||
    subscription.reason !== "trial" ||
    !subscription.operation_allowed ||
    !subscription.coverage_until ||
    Date.parse(subscription.coverage_until) <= Date.now()
  )
    return;
  try {
    const key = TRIAL_CHECKOUT_PREFIX + status.shop_id;
    const pending: TrialCheckout | null = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!pending) return;
    if (!(pending.expiresAt > Date.now())) {
      localStorage.removeItem(key);
      return;
    }
    if (
      pending.plan_key !== subscription.plan_key ||
      pending.currency !== "BRL" ||
      !Number.isSafeInteger(pending.amount_cents) ||
      pending.amount_cents <= 0
    )
      return;
    trackOnce(`trial:${status.shop_id}`, {
      name: "start_trial",
      params: {
        value: pending.amount_cents / 100,
        currency: pending.currency,
        plan: subscription.plan_key,
      },
    });
  } catch {
    // The verified subscription and the payment flow are independent of tracking.
  }
}
