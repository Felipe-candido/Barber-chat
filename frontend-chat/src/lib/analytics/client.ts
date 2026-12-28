// Browser side of marketing measurement (Google Analytics 4, Google Ads and
// Meta Pixel). Tags load only after the visitor accepts cookies; until then,
// events of the current page view wait in memory and are dropped on refusal.
// Nothing personal is sent: no names, e-mails, phones or booking codes.
import { analyticsConfig, analyticsEnabled, analyticsExcluded } from "./config";

export type ConsentChoice = "granted" | "denied";
type Params = Record<string, string | number | boolean | undefined>;

export type AnalyticsEvent =
  | { name: "cta_click"; params: { cta: string; location: string } }
  | { name: "contact_whatsapp"; params: { location: string } }
  | { name: "view_pricing" }
  | { name: "faq_open"; params: { question: string } }
  | { name: "sign_up" }
  | { name: "shop_created" }
  | { name: "setup_step"; params: { step: "service" | "professional" } }
  | { name: "begin_checkout"; params: { value: number; currency: string; plan: string } }
  | { name: "start_trial"; params: { value: number; currency: string; plan: string } }
  | { name: "publish_booking_link" }
  | { name: "share_booking_link"; params: { method: "copy" } };

const CONSENT_KEY = "nr-consent";
const ATTRIBUTION_KEY = "nr-attribution";
const ATTRIBUTION_FIELDS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
] as const;
const ATTRIBUTION_TTL = 30 * 24 * 60 * 60 * 1000;
const TRACKED_PREFIX = "nr-tracked:";
export const TRIAL_CHECKOUT_PREFIX = "nr-trial-checkout:";

type Win = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  fbq?: ((...args: unknown[]) => void) & {
    queue?: unknown[];
    loaded?: boolean;
    version?: string;
    callMethod?: (...a: unknown[]) => void;
    push?: unknown;
  };
  _fbq?: unknown;
};

let loaded = false;
let consentOverride: ConsentChoice | null = null;
let tagsConsent: ConsentChoice | null = null;
let pending: { event: AnalyticsEvent; key?: string }[] = [];
const dispatched = new Set<string>();
const listeners = new Set<() => void>();

export function readConsent(): ConsentChoice | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return consentOverride ?? (value === "granted" || value === "denied" ? value : null);
  } catch {
    return consentOverride;
  }
}

export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setConsent(choice: ConsentChoice) {
  consentOverride = choice;
  try {
    localStorage.setItem(CONSENT_KEY, choice);
    consentOverride = null;
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  syncConsent();
}

function bestEffort<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    // Measurement must never interrupt the application.
  }
}

function updateTagsConsent(choice: ConsentChoice) {
  if (!loaded || tagsConsent === choice) return;
  const w = window as Win;
  bestEffort(() => w.gtag?.("consent", "update", googleConsent(choice)));
  bestEffort(() => w.fbq?.("consent", choice === "granted" ? "grant" : "revoke"));
  tagsConsent = choice;
}

function googleConsent(choice: ConsentChoice) {
  return {
    ad_storage: choice,
    analytics_storage: choice,
    ad_user_data: choice,
    ad_personalization: choice,
  };
}

function clearAnalyticsStorage() {
  bestEffort(() => {
    localStorage.removeItem(ATTRIBUTION_KEY);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(TRACKED_PREFIX) || key?.startsWith(TRIAL_CHECKOUT_PREFIX))
        localStorage.removeItem(key);
    }
  });
}

export function syncConsent() {
  const queued = pending;
  pending = [];
  if (readConsent() === "granted" && canMeasure()) {
    bestEffort(() => {
      captureAttribution();
      if (!loaded) loadTags();
      else if (tagsConsent !== "granted") {
        updateTagsConsent("granted");
        pageView();
      }
    });
    for (const { event, key } of queued) {
      if (key) trackOnce(key, event);
      else track(event);
    }
  } else {
    if (readConsent() !== "granted") clearAnalyticsStorage();
    updateTagsConsent("denied");
  }
  listeners.forEach((l) => l());
}

function canMeasure() {
  if (!analyticsEnabled || typeof window === "undefined") return false;
  const { pathname, search, hash } = window.location;
  if (analyticsExcluded(pathname)) return false;
  // Supabase consumes the code on this page. Wait until the URL is clean.
  const query = new URLSearchParams(search);
  return !(
    pathname === "/cadastro/barbearia" &&
    (hash || ["code", "error", "error_code", "error_description"].some((key) => query.has(key)))
  );
}

export function canStoreAnalytics() {
  return canMeasure() && readConsent() === "granted";
}

// Opens the consent banner again (footer link "Preferências de cookies").
export function openConsentPreferences() {
  window.dispatchEvent(new Event("nr:consent-open"));
}

function addScript(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.append(script);
}

function loadTags() {
  if (loaded || !canStoreAnalytics()) return;
  loaded = true;
  tagsConsent = "granted";
  const w = window as Win;
  const { gaId, adsId, metaPixelId } = analyticsConfig;
  if (gaId || adsId) {
    w.dataLayer = w.dataLayer || [];
    // gtag.js reads the arguments object, as in Google's own snippet.
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
    w.gtag("consent", "default", googleConsent("granted"));
    w.gtag("js", new Date());
    if (gaId) w.gtag("config", gaId, { send_page_view: false, ...attribution() });
    if (adsId) w.gtag("config", adsId, { send_page_view: false });
    addScript(`https://www.googletagmanager.com/gtag/js?id=${gaId || adsId}`);
  }
  if (metaPixelId) {
    // Meta's loader queue, written out instead of pasted minified code.
    type Fbq = NonNullable<Win["fbq"]> & { queue: unknown[] };
    const fbq: Fbq = Object.assign(
      (...args: unknown[]) => {
        if (fbq.callMethod) fbq.callMethod(...args);
        else fbq.queue.push(args);
      },
      { queue: [] as unknown[] },
    );
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.push = fbq;
    w.fbq = fbq;
    if (!w._fbq) w._fbq = fbq;
    fbq("set", "autoConfig", false, metaPixelId);
    fbq("init", metaPixelId);
    addScript("https://connect.facebook.net/en_US/fbevents.js");
  }
  pageView();
}

// Address without query strings or hashes, except campaign parameters.
function cleanLocation() {
  const url = new URL(window.location.href);
  const kept = new URLSearchParams();
  for (const field of ATTRIBUTION_FIELDS) {
    const value = campaignValue(url.searchParams.get(field));
    if (value) kept.set(field, value);
  }
  const query = kept.toString();
  return url.origin + url.pathname + (query ? "?" + query : "");
}

export function pageView() {
  if (!loaded || !canStoreAnalytics()) return;
  const w = window as Win;
  if (analyticsConfig.gaId)
    bestEffort(() =>
      w.gtag?.("event", "page_view", {
        page_location: cleanLocation(),
        page_title: document.title,
        send_to: analyticsConfig.gaId,
      }),
    );
  bestEffort(() => w.fbq?.("track", "PageView"));
}

function campaignValue(value: string | null) {
  return value && /^[\p{L}\p{N} _.-]{1,100}$/u.test(value) ? value : "";
}

function storedAttribution() {
  const record = JSON.parse(localStorage.getItem(ATTRIBUTION_KEY) ?? "null");
  if (!record || !(record.expiresAt > Date.now())) {
    localStorage.removeItem(ATTRIBUTION_KEY);
    return null;
  }
  return record;
}

function captureAttribution() {
  if (!canStoreAnalytics()) return;
  try {
    const url = new URL(window.location.href);
    const found: Record<string, string> = {};
    for (const field of ATTRIBUTION_FIELDS) {
      const value = campaignValue(url.searchParams.get(field));
      if (value) found[field] = value;
    }
    const stored = storedAttribution();
    if (!Object.keys(found).length) return;
    localStorage.setItem(
      ATTRIBUTION_KEY,
      JSON.stringify({
        first: stored?.first ?? found,
        expiresAt: stored?.expiresAt ?? Date.now() + ATTRIBUTION_TTL,
      }),
    );
  } catch {
    // Storage unavailable: attribution is best effort.
  }
}

function attribution(): Params {
  try {
    const first = storedAttribution()?.first ?? {};
    return {
      campaign_source: first.utm_source,
      campaign_medium: first.utm_medium,
      campaign_name: first.utm_campaign,
      campaign_content: first.utm_content,
      campaign_term: first.utm_term,
    };
  } catch {
    return {};
  }
}

export function track(event: AnalyticsEvent) {
  if (!canMeasure()) return;
  const consent = readConsent();
  if (consent === "denied") return;
  if (consent === null) {
    enqueue({ event });
    return;
  }
  bestEffort(() => dispatch(event));
}

function enqueue(entry: (typeof pending)[number]) {
  if (pending.length < 50) pending.push(entry);
}

function dispatch(event: AnalyticsEvent, eventID?: string) {
  loadTags();
  updateTagsConsent("granted");
  let sent = false;
  const emit = (run: () => void) => {
    bestEffort(() => {
      run();
      sent = true;
    });
  };
  const w = window as Win;
  const { gaId, adsId, adsSignupLabel, adsTrialLabel } = analyticsConfig;
  const params: Params = "params" in event ? { ...event.params } : {};
  const ga = (name: string, extra: Params = {}) => {
    if (gaId && w.gtag)
      emit(() =>
        w.gtag?.("event", name, {
          ...params,
          ...extra,
          page_location: cleanLocation(),
          send_to: gaId,
        }),
      );
  };
  const ads = (label: string, extra: Params = {}) => {
    if (adsId && label && w.gtag)
      emit(() =>
        w.gtag?.("event", "conversion", {
          send_to: `${adsId}/${label}`,
          page_location: cleanLocation(),
          transaction_id: eventID,
          ...extra,
        }),
      );
  };
  const meta = (standard: string | null, custom: string, extra: Params = {}) => {
    if (!w.fbq) return;
    emit(() => {
      const args = [
        standard ? "track" : "trackCustom",
        standard ?? custom,
        { ...params, ...extra },
      ];
      if (eventID) args.push({ eventID });
      w.fbq?.(...args);
    });
  };
  switch (event.name) {
    case "cta_click":
      ga("cta_click");
      meta(null, "CTAClick");
      break;
    case "contact_whatsapp":
      ga("generate_lead", { method: "whatsapp" });
      meta("Contact", "");
      break;
    case "view_pricing":
      ga("view_pricing");
      meta("ViewContent", "", { content_name: "Preço" });
      break;
    case "faq_open":
      ga("faq_open");
      meta(null, "FAQOpen");
      break;
    case "sign_up":
      ga("sign_up", { method: "email", ...attribution() });
      meta("CompleteRegistration", "", { status: "account_created" });
      ads(adsSignupLabel);
      break;
    case "shop_created":
      ga("shop_created");
      meta(null, "ShopCreated");
      break;
    case "setup_step":
      ga("setup_step");
      meta(null, "SetupStep");
      break;
    case "begin_checkout":
      ga("begin_checkout");
      meta("InitiateCheckout", "", { content_name: event.params.plan });
      break;
    case "start_trial": {
      const { value, currency } = event.params;
      ga("start_trial", attribution());
      meta("StartTrial", "");
      ads(adsTrialLabel, { value, currency });
      break;
    }
    case "publish_booking_link":
      ga("publish_booking_link");
      meta(null, "PublishBookingLink");
      break;
    case "share_booking_link":
      ga("share", { content_type: "booking_link" });
      meta(null, "ShareBookingLink");
      break;
  }
  return sent;
}

// Runs once per page load: tags for returning visitors who already accepted.
export function startAnalytics() {
  if (!analyticsEnabled) return;
  syncConsent();
}

// Used by the route listener: loaded tags need a page view per navigation.
export function routeChanged() {
  pending = [];
  if (!canStoreAnalytics()) {
    updateTagsConsent("denied");
    return;
  }
  bestEffort(() => {
    captureAttribution();
    if (!loaded) loadTags();
    else {
      updateTagsConsent("granted");
      pageView();
    }
  });
}

// A one-off event per device and key (trial started, link published), so a
// page refresh does not count the same conversion twice.
export function trackOnce(key: string, event: AnalyticsEvent) {
  if (!canMeasure()) return;
  const choice = readConsent();
  if (choice === null) {
    if (!pending.some((entry) => entry.key === key)) enqueue({ event, key });
    return;
  }
  if (choice !== "granted") return;
  void (async () => {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`na-regua:${key}`),
    );
    const id = Array.from(new Uint8Array(bytes).slice(0, 16), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    if (!canStoreAnalytics()) return;
    const storageKey = `${TRACKED_PREFIX}${id}`;
    if (dispatched.has(id) || bestEffort(() => localStorage.getItem(storageKey))) return;
    if (dispatch(event, id)) {
      dispatched.add(id);
      bestEffort(() => localStorage.setItem(storageKey, "1"));
    }
  })().catch(() => {});
}
