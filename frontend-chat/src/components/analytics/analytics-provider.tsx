"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { analyticsEnabled, analyticsExcluded } from "@/lib/analytics/config";
import {
  readConsent,
  routeChanged,
  setConsent,
  startAnalytics,
  subscribeConsent,
  syncConsent,
  track,
  type AnalyticsEvent,
} from "@/lib/analytics/client";
import styles from "./consent-banner.module.css";

// Elements opt in with data-track="<event>" (click) or data-track-view="<event>"
// (seen on screen once). Extra values go in data-track-<name> attributes.
function eventFrom(el: HTMLElement, name: string): AnalyticsEvent | null {
  const d = el.dataset;
  switch (name) {
    case "cta_click":
      return { name, params: { cta: d.trackCta ?? "signup", location: d.trackLocation ?? "" } };
    case "contact_whatsapp":
      return { name, params: { location: d.trackLocation ?? "" } };
    case "faq_open":
      return { name, params: { question: (d.trackLabel ?? "").slice(0, 100) } };
    case "view_pricing":
      return { name };
    default:
      return null;
  }
}

export function AnalyticsProvider() {
  const pathname = usePathname();
  const consent = useSyncExternalStore(subscribeConsent, readConsent, () => null);
  const [reopened, setReopened] = useState(false);
  const firstRoute = useRef(true);
  const excluded = analyticsExcluded(pathname);

  useEffect(() => {
    if (!analyticsEnabled) return;
    startAnalytics();
    const chooseInAnotherTab = (event: StorageEvent) => {
      if (event.key === "nr-consent" || event.key === null) syncConsent();
    };
    window.addEventListener("storage", chooseInAnotherTab);
    const reopen = () => setReopened(true);
    window.addEventListener("nr:consent-open", reopen);
    const click = (event: MouseEvent) => {
      const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-track]");
      if (!el) return;
      // A <details> summary counts only when it opens.
      if (el.tagName === "SUMMARY" && (el.parentElement as HTMLDetailsElement | null)?.open) return;
      const parsed = eventFrom(el, el.dataset.track ?? "");
      if (parsed) track(parsed);
    };
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("storage", chooseInAnotherTab);
      window.removeEventListener("nr:consent-open", reopen);
      document.removeEventListener("click", click, true);
    };
  }, []);

  useEffect(() => {
    if (!analyticsEnabled) return;
    if (firstRoute.current) {
      firstRoute.current = false;
    } else routeChanged();
    if (!("IntersectionObserver" in window)) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const parsed = eventFrom(el, el.dataset.trackView ?? "");
          if (parsed) track(parsed);
          seen.unobserve(el);
        }
      },
      { threshold: 0.4 },
    );
    const timer = window.setTimeout(
      () => document.querySelectorAll("[data-track-view]").forEach((el) => seen.observe(el)),
      500,
    );
    return () => {
      window.clearTimeout(timer);
      seen.disconnect();
    };
  }, [pathname]);

  if (!analyticsEnabled || excluded || (consent !== null && !reopened)) return null;
  return (
    <section className={styles.banner} aria-label="Cookies e medição" role="region">
      <p className={styles.text}>
        Usamos cookies para medir as visitas e melhorar os anúncios do Na Regua. Você escolhe se
        quer permitir. <Link href="/cookies">Saiba mais</Link>
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => {
            setConsent("denied");
            setReopened(false);
          }}
        >
          Recusar
        </button>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            setConsent("granted");
            setReopened(false);
          }}
        >
          Aceitar
        </button>
      </div>
    </section>
  );
}
