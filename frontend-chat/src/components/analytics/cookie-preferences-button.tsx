"use client";

import { analyticsEnabled } from "@/lib/analytics/config";
import { openConsentPreferences } from "@/lib/analytics/client";

// Reopens the cookie choice. Hidden when no marketing tag is configured.
export function CookiePreferencesButton({ className }: { className?: string }) {
  if (!analyticsEnabled) return null;
  return (
    <button type="button" className={className} onClick={openConsentPreferences}>
      Preferências de cookies
    </button>
  );
}
