"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Lightbulb, X } from "lucide-react";
import { adminShopPath } from "@/lib/api/config";
import {
  getCommercialStatus,
  hasCurrentCoverage,
  type CommercialStatus,
} from "@/lib/api/shop-commercial";
import { TRIAL_DAYS } from "../landing/landing-config";
import styles from "./setup-guide.module.css";

// One short "next step" box on the setup pages until the booking link is live,
// then a single tip to share it. Owners only; refreshed after each setup change
// (nr:setup-changed).
type Step = "service" | "professional" | "subscription" | "publish" | "share";

const ORDER: Step[] = ["service", "professional", "subscription", "publish"];
// Setup pages only: the agenda stays light, and Configurações already shows
// what the subscription and the link still need.
const PAGES = ["/servicos", "/barbeiros"];

function nextStep(status: CommercialStatus): Step {
  if (!status.readiness.service) return "service";
  if (!status.readiness.professional || !status.readiness.schedule) return "professional";
  if (!hasCurrentCoverage(status)) return "subscription";
  if (!status.public_booking_enabled) return "publish";
  return "share";
}

function content(step: Step) {
  switch (step) {
    case "service":
      return {
        title: "Primeiro, cadastre um serviço",
        text: "Comece pelo mais pedido, como o corte. O preço e a duração aparecem para o cliente no link.",
        page: "/servicos",
        action: "Cadastrar serviço",
        here: "Use o botão Adicionar serviço.",
      };
    case "professional":
      return {
        title: "Agora, cadastre um barbeiro",
        text: "Marque os serviços que ele faz e os dias de trabalho. É daí que saem os horários livres do link.",
        page: "/barbeiros",
        action: "Cadastrar barbeiro",
        here: "Preencha o cadastro ao lado da equipe.",
      };
    case "subscription":
      return {
        title: "Falta assinar para publicar",
        text: TRIAL_DAYS
          ? `Os primeiros ${TRIAL_DAYS} dias são grátis e nada é cobrado hoje.`
          : "A assinatura libera o link de agendamento para os clientes.",
        page: "/configuracoes",
        action: "Ver assinatura",
        here: "Use Prosseguir para a assinatura, na aba Assinatura.",
      };
    case "publish":
      return {
        title: "Último passo: publicar o link",
        text: "Com o link no ar, os clientes já podem agendar sozinhos.",
        page: "/configuracoes",
        action: "Publicar link",
        here: "Use Publicar barbearia, na aba Assinatura.",
      };
    case "share":
      return {
        title: "Seu link está no ar",
        text: "Coloque na bio do Instagram e mande para os clientes no WhatsApp.",
        page: "/configuracoes",
        action: "Copiar link",
        here: "Use Copiar link de agendamento, na aba Assinatura.",
      };
  }
}

export function SetupGuide({
  slug,
  shopID,
  userID,
  pathname,
}: {
  slug: string;
  shopID: string;
  userID: string;
  pathname: string;
}) {
  const [status, setStatus] = useState<CommercialStatus | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const base = adminShopPath(slug);
  const page = pathname.startsWith(base) ? pathname.slice(base.length) : null;
  const visible = page !== null && PAGES.includes(page);

  useEffect(() => {
    try {
      setHidden(JSON.parse(localStorage.getItem("nr-setup-hidden") ?? "[]"));
    } catch {
      setHidden([]);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    let abort = new AbortController();
    const load = () => {
      abort.abort();
      abort = new AbortController();
      getCommercialStatus(slug, shopID, userID, abort.signal)
        .then(setStatus)
        .catch(() => {
          if (!abort.signal.aborted) setStatus(null);
        });
    };
    load();
    window.addEventListener("nr:setup-changed", load);
    return () => {
      abort.abort();
      window.removeEventListener("nr:setup-changed", load);
    };
  }, [slug, shopID, userID, visible, pathname]);

  if (!visible || !status) return null;
  const step = nextStep(status);
  const key = `${shopID}:${step}`;
  if (hidden.includes(key)) return null;
  const tip = content(step);
  const index = ORDER.indexOf(step);
  const onPage = page === tip.page;
  const dismiss = () => {
    const next = [...hidden, key];
    setHidden(next);
    try {
      localStorage.setItem("nr-setup-hidden", JSON.stringify(next));
    } catch {
      // Hidden for this visit only.
    }
  };

  return (
    <aside className={styles.guide} aria-label="Próximo passo">
      <span className={styles.icon} aria-hidden="true">
        <Lightbulb size={18} />
      </span>
      <div className={styles.body}>
        {index >= 0 && (
          <p className={styles.progress}>
            <span className={styles.steps} aria-hidden="true">
              {ORDER.map((s, n) => (
                <i key={s} className={n <= index ? styles.on : ""} />
              ))}
            </span>
            Passo {index + 1} de {ORDER.length}
          </p>
        )}
        <h2 className={styles.title}>{tip.title}</h2>
        <p className={styles.text}>
          {tip.text} {onPage && <span className={styles.here}>{tip.here}</span>}
        </p>
      </div>
      {!onPage && (
        <Link href={base + tip.page} className={styles.action}>
          {tip.action}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
      <button
        type="button"
        className={styles.close}
        aria-label="Ocultar esta dica"
        onClick={dismiss}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  );
}

// Lets forms and settings ask the guide to check the setup again.
export function setupChanged() {
  window.dispatchEvent(new Event("nr:setup-changed"));
}
