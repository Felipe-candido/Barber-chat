"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import {
  getNotificationDashboard,
  type MessageTemplates,
  type NotificationDashboardRow,
  type WhatsAppConnection,
} from "@/lib/api/notifications";
import type { ShopRequest } from "@/lib/api/products";
import { Alert, Button, TextField } from "../ui";
import styles from "./whatsapp-settings.module.css";

const messages = [
  {
    kind: "confirmation",
    label: "Confirmação",
    title: "Agendamento confirmado",
    greeting: "Seu horário está confirmado.",
  },
  {
    kind: "reminder",
    label: "Lembrete",
    title: "Lembrete do seu agendamento",
    greeting: "Passando para lembrar do seu horário.",
  },
] as const;

export function WhatsAppTemplates({
  value,
  onChange,
  disabled,
}: {
  value: MessageTemplates;
  onChange: (next: MessageTemplates) => void;
  disabled: boolean;
}) {
  return (
    <details className={styles.messageSection}>
      <summary>Personalizar textos e ver prévia</summary>
      <div className={styles.stack}>
        <p>
          O app inclui os dados do agendamento e o código do cliente. Campo em branco usa o texto
          padrão.
        </p>
        {messages.map((message) => {
          const greetingKey = `${message.kind}_greeting` as const;
          const closingKey = `${message.kind}_closing` as const;
          return (
            <fieldset key={message.kind} className={styles.templateFields}>
              <legend>{message.label}</legend>
              <TextField
                label="Texto de abertura"
                placeholder={message.greeting}
                maxLength={280}
                value={value[greetingKey] ?? ""}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, [greetingKey]: event.target.value })}
              />
              <TextField
                label="Texto de encerramento"
                placeholder="Ex.: Até logo!"
                maxLength={280}
                value={value[closingKey] ?? ""}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, [closingKey]: event.target.value })}
              />
              <div
                className={styles.messagePreview}
                aria-label={`Prévia de ${message.label.toLowerCase()}`}
              >
                <strong>{message.title}</strong>
                <p>Olá, Rafael! {value[greetingKey]?.trim() || message.greeting}</p>
                <p>
                  Barbearia: Minha Barbearia
                  <br />
                  Serviço: Corte
                  <br />
                  Profissional: Bruno
                  <br />
                  Data: 12/12/2026 (sábado)
                  <br />
                  Horário: 14:00
                  <br />
                  Valor: R$ 50,00
                  <br />
                  Endereço: Rua da Barbearia, 10
                </p>
                <p>Código do agendamento: EXEMPLO01</p>
                <p>
                  Guarde este código para consultar ou cancelar na página de agendamento da
                  barbearia. Não compartilhe o código com outras pessoas.
                </p>
                {value[closingKey]?.trim() && <p>{value[closingKey].trim()}</p>}
              </div>
            </fieldset>
          );
        })}
      </div>
    </details>
  );
}

const labels: Record<string, string> = {
  ready: "Pendente",
  leased: "Preparando envio",
  sending: "Enviando",
  failed: "Falhou",
  unknown: "Envio sem confirmação",
  expired: "Prazo de envio expirado",
};

export function WhatsAppDashboard({
  scope,
  connection,
}: {
  scope: ShopRequest;
  connection: WhatsAppConnection | null;
}) {
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [rows, setRows] = useState<NotificationDashboardRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void getNotificationDashboard(scope, controller.signal).then(
      (next) => {
        if (controller.signal.aborted) return;
        setRows(next);
        setStatus("ready");
      },
      (cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(cause));
        setStatus("error");
      },
    );
    return () => controller.abort();
  }, [open, refresh, scope]);

  return (
    <details
      className={styles.messageSection}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) setStatus("loading");
      }}
    >
      <summary>Pendências e falhas de envio</summary>
      <div className={styles.stack}>
        {(!connection ||
          connection.state !== "connected" ||
          connection.stale ||
          connection.error_code) && (
          <Alert tone="warning">
            Conexão indisponível ou sem verificação recente. Confira o estado do WhatsApp acima.
          </Alert>
        )}
        <Button
          variant="quiet"
          onClick={() => {
            setStatus("loading");
            setRefresh((current) => current + 1);
          }}
        >
          Atualizar mensagens
        </Button>
        {status === "loading" && <p role="status">Carregando envios…</p>}
        {status === "error" && <Alert tone="error">{error}</Alert>}
        {status === "ready" && rows.length === 0 && (
          <p>Nenhum envio pendente ou com falha recente.</p>
        )}
        {status === "ready" && rows.length > 0 && (
          <ul className={styles.messageRows}>
            {rows.map((row) => (
              <li key={`${row.appointment_id}-${row.kind}`}>
                <strong>
                  {row.kind === "booking_reminder" ? "Lembrete" : "Confirmação ou remarcação"}
                </strong>
                <span>
                  {labels[row.status]} ·{" "}
                  {row.mode === "request" && row.kind === "booking_reminder"
                    ? "Manual"
                    : "Automático"}
                </span>
                <time dateTime={row.due_at}>
                  {new Date(row.due_at).toLocaleString("pt-BR", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
