// Marketing tags allowed by the policy when their IDs are configured.
export type AnalyticsOrigins = { google: boolean; googleAds: boolean; meta: boolean };
const noAnalytics: AnalyticsOrigins = { google: false, googleAds: false, meta: false };

// Server-only policy construction. No credentials, broad HTTPS wildcard or
// caller-provided forwarding headers are used to select permitted origins.
export function securityHeaders(
  nonce: string,
  apiURL: string,
  supabaseURL: string,
  development: boolean,
  secureSite: boolean,
  analytics: AnalyticsOrigins = noAnalytics,
) {
  const allowedOrigin = (raw: string) => {
    const url = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      !["https:", "http:"].includes(url.protocol) ||
      (secureSite && url.protocol !== "https:")
    )
      throw new Error("Security policy requires configured HTTPS API and Supabase origins.");
    if (url.protocol === "http:" && !local)
      throw new Error("HTTP origins are allowed only for local development.");
    return url.origin;
  };
  const api = allowedOrigin(apiURL),
    supabase = allowedOrigin(supabaseURL);
  const connect = new Set(["'self'", api, supabase, supabase.replace(/^http/, "ws")]);
  if (development) {
    connect.add("ws://localhost:*");
    connect.add("ws://127.0.0.1:*");
  }
  // Tags are inserted by our own nonced bundle, which 'strict-dynamic' trusts;
  // the hosts below cover their network calls, beacons and the Ads frame.
  const scripts = new Set<string>(),
    images = new Set<string>(),
    frames = new Set<string>();
  if (analytics.google || analytics.googleAds) {
    scripts.add("https://www.googletagmanager.com");
    for (const host of [
      "https://www.googletagmanager.com",
      "https://www.google-analytics.com",
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
    ]) {
      connect.add(host);
      images.add(host);
    }
  }
  if (analytics.googleAds) {
    for (const host of [
      "https://googleads.g.doubleclick.net",
      "https://www.google.com",
      "https://www.googleadservices.com",
      "https://pagead2.googlesyndication.com",
    ]) {
      connect.add(host);
      images.add(host);
    }
    images.add("https://www.google.com.br");
    connect.add("https://www.google.com.br");
    connect.add("https://ad.doubleclick.net");
    frames.add("https://td.doubleclick.net");
    frames.add("https://www.googletagmanager.com");
  }
  if (analytics.meta) {
    scripts.add("https://connect.facebook.net");
    connect.add("https://connect.facebook.net");
    connect.add("https://www.facebook.com");
    images.add("https://www.facebook.com");
  }
  const extra = (set: Set<string>) => (set.size ? " " + [...set].join(" ") : "");
  const directives = [
    "default-src 'self'",
    "worker-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${extra(scripts)}${development ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // Existing chart/dialog layout uses React style properties. This exception
    // permits style attributes, while script attributes and style blocks stay restricted.
    "style-src-attr 'unsafe-inline'",
    `connect-src ${[...connect].join(" ")}`,
    `img-src 'self' data: blob:${extra(images)}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    frames.size ? `frame-src${extra(frames)}` : "frame-src 'none'",
  ];
  if (secureSite) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
