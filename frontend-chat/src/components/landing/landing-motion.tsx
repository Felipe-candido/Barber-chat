"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import styles from "./landing.module.css";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const plain = new Intl.NumberFormat("pt-BR");

function countUp(root: Element) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-count]")) {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target)) continue;
    const format = el.dataset.format === "brl" ? brl : plain;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1100);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = target * eased;
      el.textContent = format.format(el.dataset.format === "brl" ? value : Math.round(value));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

// Adds data-shown to [data-reveal] blocks as they enter the screen and keeps the
// booking walkthrough in step with the text being read. Without JavaScript, or
// with reduced motion, every block is simply shown as it is in the HTML.
export function LandingMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-landing]");
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const supported = "IntersectionObserver" in window;

    const flow = root.querySelector<HTMLElement>("[data-flow]");
    const steps = flow ? [...flow.querySelectorAll<HTMLElement>("[data-step]")] : [];
    let stepObserver: IntersectionObserver | undefined;
    if (flow && supported) {
      stepObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries)
            if (entry.isIntersecting)
              flow.dataset.active = (entry.target as HTMLElement).dataset.step;
        },
        { rootMargin: "-45% 0px -45% 0px" },
      );
      steps.forEach((step) => stepObserver!.observe(step));
    }

    if (reduce || !supported) return () => stepObserver?.disconnect();

    root.dataset.motion = "on";
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.dataset.shown = "";
          countUp(el);
          reveal.unobserve(el);
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
    );
    root.querySelectorAll("[data-reveal]").forEach((el) => reveal.observe(el));
    return () => {
      reveal.disconnect();
      stepObserver?.disconnect();
    };
  }, []);
  return null;
}

// Segmented control that swaps the device shown, as in the app's own tabs.
export function DeviceTabs({ tabs }: { tabs: { label: string; text: string; art: ReactNode }[] }) {
  const [active, setActive] = useState(0);
  return (
    <div className={styles.tabs}>
      <div
        role="tablist"
        aria-label="Onde usar o Na Regua"
        className={styles.tabList}
        style={{ "--tab": active, "--tabs": tabs.length } as CSSProperties}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const next = (active + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
          setActive(next);
          document.getElementById(`device-tab-${next}`)?.focus();
        }}
      >
        <span className={styles.tabPill} aria-hidden="true" />
        {tabs.map((tab, n) => (
          <button
            key={tab.label}
            id={`device-tab-${n}`}
            type="button"
            role="tab"
            aria-selected={n === active}
            aria-controls={`device-panel-${n}`}
            tabIndex={n === active ? 0 : -1}
            className={styles.tab}
            onClick={() => setActive(n)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, n) => (
        <div
          key={tab.label}
          id={`device-panel-${n}`}
          role="tabpanel"
          aria-labelledby={`device-tab-${n}`}
          hidden={n !== active}
          className={styles.tabPanel}
        >
          <div className={styles.tabArt}>{tab.art}</div>
          <p className={styles.tabText}>{tab.text}</p>
        </div>
      ))}
    </div>
  );
}
