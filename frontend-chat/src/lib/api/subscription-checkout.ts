import { ApiError, requestJSON } from "./client";
import { shopPathSegment } from "./config";

export type SubscriptionOffer = {
  shop_id: string;
  offer_id: string;
  plan_key: string;
  amount_cents: number;
  currency: "BRL";
  interval: "month";
  interval_count: 1;
  livemode: boolean;
  recovering: boolean;
  // Free days before the first charge; 0 when the shop is not eligible.
  trial_days: number;
};
export type SubscriptionCheckout = {
  attempt_id: string;
  intent: "publish" | "manual_booking";
  url: string;
  expires_at: string;
  livemode: boolean;
};
const hex = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function invalid(): never {
  throw new ApiError(
    "invalid_response",
    "Não conseguimos preparar o pagamento com segurança. Confira sua assinatura antes de tentar novamente.",
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
export function parseSubscriptionOffer(value: unknown, shopID: string): SubscriptionOffer {
  const o = record(value);
  // Older API versions omit the field: no trial.
  const trialDays = o.trial_days === undefined ? 0 : o.trial_days;
  if (!Number.isSafeInteger(trialDays) || Number(trialDays) < 0 || Number(trialDays) > 730)
    invalid();
  if (
    o.shop_id !== shopID ||
    typeof o.offer_id !== "string" ||
    !hex.test(o.offer_id) ||
    typeof o.plan_key !== "string" ||
    !o.plan_key.trim() ||
    o.plan_key.length > 100 ||
    !Number.isSafeInteger(o.amount_cents) ||
    Number(o.amount_cents) <= 0 ||
    o.currency !== "BRL" ||
    o.interval !== "month" ||
    o.interval_count !== 1 ||
    typeof o.livemode !== "boolean" ||
    typeof o.recovering !== "boolean"
  )
    invalid();
  return {
    shop_id: shopID,
    offer_id: o.offer_id,
    plan_key: o.plan_key,
    amount_cents: Number(o.amount_cents),
    currency: "BRL",
    interval: "month",
    interval_count: 1,
    livemode: o.livemode,
    recovering: o.recovering,
    trial_days: Number(trialDays),
  };
}
export function parseSubscriptionCheckout(value: unknown): SubscriptionCheckout {
  const o = record(value);
  if (
    typeof o.attempt_id !== "string" ||
    !uuid.test(o.attempt_id) ||
    o.attempt_id === "00000000-0000-0000-0000-000000000000" ||
    !["publish", "manual_booking"].includes(String(o.intent)) ||
    typeof o.livemode !== "boolean" ||
    typeof o.url !== "string" ||
    o.url.length > 8192 ||
    typeof o.expires_at !== "string" ||
    !Number.isFinite(Date.parse(o.expires_at)) ||
    Date.parse(o.expires_at) <= Date.now() + 30_000
  )
    invalid();
  let url: URL;
  try {
    url = new URL(o.url);
  } catch {
    invalid();
  }
  if (
    url.protocol !== "https:" ||
    url.host !== "checkout.stripe.com" ||
    url.username ||
    url.password ||
    // Stripe hosts Checkout under /c/ and, since late 2026, also under /g/.
    !(url.pathname.startsWith("/c/") || url.pathname.startsWith("/g/"))
  )
    invalid();
  return {
    attempt_id: o.attempt_id,
    intent: o.intent as SubscriptionCheckout["intent"],
    url: url.href,
    expires_at: o.expires_at,
    livemode: o.livemode,
  };
}
export async function getSubscriptionOffer(
  slug: string,
  shopID: string,
  userID: string,
  signal: AbortSignal,
) {
  return parseSubscriptionOffer(
    await requestJSON(`/api/v1/admin/shops/${shopPathSegment(slug)}/billing/offer`, {
      authenticated: true,
      expectedUserID: userID,
      signal,
    }),
    shopID,
  );
}
export async function startSubscriptionCheckout(
  slug: string,
  userID: string,
  offerID: string,
  signal: AbortSignal,
  intent: SubscriptionCheckout["intent"] = "publish",
) {
  if (!hex.test(offerID)) invalid();
  return parseSubscriptionCheckout(
    await requestJSON(`/api/v1/admin/shops/${shopPathSegment(slug)}/billing/checkout`, {
      method: "POST",
      authenticated: true,
      expectedUserID: userID,
      body: { intent, offer_id: offerID },
      signal,
    }),
  );
}
