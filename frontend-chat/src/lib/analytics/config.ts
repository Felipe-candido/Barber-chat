// Marketing measurement settings. Every ID is optional: with none set, no tag
// is loaded, no consent banner is shown and the security policy is unchanged.
// Values are validated so they can be placed in URLs and the CSP safely.
const pick = (value: string | undefined, pattern: RegExp) => {
  const trimmed = (value ?? "").trim();
  return pattern.test(trimmed) ? trimmed : "";
};

export const analyticsConfig = {
  // Google Analytics 4 measurement ID, e.g. G-ABC123XYZ9.
  gaId: pick(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID, /^G-[A-Z0-9]{4,20}$/),
  // Google Ads account tag, e.g. AW-123456789, and the labels of its conversions.
  adsId: pick(process.env.NEXT_PUBLIC_GOOGLE_ADS_ID, /^AW-\d{6,15}$/),
  adsSignupLabel: pick(process.env.NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL, /^[A-Za-z0-9_-]{4,40}$/),
  adsTrialLabel: pick(process.env.NEXT_PUBLIC_GOOGLE_ADS_TRIAL_LABEL, /^[A-Za-z0-9_-]{4,40}$/),
  // Meta (Facebook/Instagram) Pixel ID, digits only.
  metaPixelId: pick(process.env.NEXT_PUBLIC_META_PIXEL_ID, /^\d{6,20}$/),
  // Meta Business domain verification code (the content of its meta tag).
  metaDomainVerification: pick(
    process.env.NEXT_PUBLIC_META_DOMAIN_VERIFICATION,
    /^[a-z0-9]{10,64}$/,
  ),
};

export const analyticsEnabled = Boolean(
  analyticsConfig.gaId || analyticsConfig.adsId || analyticsConfig.metaPixelId,
);

// Pages that never load marketing tags: customers of each barbershop use /b/,
// and the auth pages carry one-time tokens in their address.
export function analyticsExcluded(pathname: string) {
  return /^\/(b|confirmar-email|definir-senha)(\/|$)/.test(pathname);
}
