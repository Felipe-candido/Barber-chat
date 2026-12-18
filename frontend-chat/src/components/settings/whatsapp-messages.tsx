"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import {
  bookingMessageVariables,
  getNotificationDashboard,
  maxMessageBodyLength,
  unknownMessageVariables,
  type MessageTemplates,
  type NotificationDashboardRow,
  type WhatsAppConnection,
} from "@/lib/api/notifications";
import type { ShopRequest } from "@/lib/api/products";
import { Alert, Button, TextareaField } from "../ui";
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

const sample: Record<string, string> = {
  cliente: "Rafael Souza",
  barbearia: "Minha Barbearia",
  servico: "Corte",
  profissional: "Bruno",
  data: "12/12/2026",
  dia_semana: "sábado",
  hora: "14:00",
  valor: "R$ 50,00",
  endereco: "Rua da Barbearia, 10",
  codigo: "EXEMPLO01",
};
const variableLabels: Record<string, string> = {
  cliente: "nome do cliente",
  barbearia: "nome da barbearia",
  servico: "serviço",
  profissional: "profissional",
  data: "data",
  dia_semana: "dia da semana",
  hora: "horário",
  valor: "valor",
  endereco: "endereço",
  codigo: "código do agendamento",
};

function defaultBody(title: string, greeting: string) {
  return `*${title}*

Olá, {cliente}! ${greeting}

Barbearia: {barbearia}
Serviço: {servico}
Profissional: {profissional}
Data: {data} ({dia_semana})
Horário: {hora}
Valor: {valor}
Endereço: {endereco}

Código do agendamento: {codigo}

Guarde este código para consultar ou cancelar na página de agendamento da barbearia. Não compartilhe o código com outras pessoas.`;
}

export function fillVariables(body: string, values: Record<string, string>) {
  return body.replace(/\{([a-z_]+)\}/g, (match, name: string) => values[name] ?? match).trim();
}

export function VariableChips({
  variables,
  disabled,
  onInsert,
}: {
  variables: readonly string[];
  disabled: boolean;
  onInsert: (token: string) => void;
}) {
  return (
    <div className={styles.variableChips} aria-label="Inserir informação na mensagem">
      {variables.map((name) => (
        <button
          key={name}
          type="button"
          className={styles.variableChip}
          disabled={disabled}
          title={"Inserir " + (variableLabels[name] ?? name)}
          onClick={() => onInsert("{" + name + "}")}
        >
          {"{" + name + "}"}
        </button>
      ))}
    </div>
  );
}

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
      <summary>Personalizar mensagens e ver prévia</summary>
      <div className={styles.stack}>
        <p>
          Escreva a mensagem inteira do seu jeito. As informações entre chaves, como {"{cliente}"} e{" "}
          {"{hora}"}, são trocadas pelos dados de cada agendamento. Sem texto próprio, o app usa a
          mensagem padrão.
        </p>
        {messages.map((message) => {
          const bodyKey = `${message.kind}_body` as const;
          const greetingKey = `${message.kind}_greeting` as const;
          const closingKey = `${message.kind}_closing` as const;
          const body = value[bodyKey] ?? "";
          const wrong = unknownMessageVariables(body, bookingMessageVariables);
          const length = Array.from(body).length;
          const preview = body.trim()
            ? fillVariables(body, sample)
            : fillVariables(
                defaultBody(message.title, value[greetingKey]?.trim() || message.greeting) +
                  (value[closingKey]?.trim() ? "\n\n" + value[closingKey].trim() : ""),
                sample,
              );
          return (
            <fieldset key={message.kind} className={styles.templateFields}>
              <legend>{message.label}</legend>
              {body ? (
                <>
                  <TextareaField
                    label="Mensagem completa"
                    rows={12}
                    maxLength={maxMessageBodyLength}
                    value={body}
                    disabled={disabled}
                    hint={`${length}/${maxMessageBodyLength} caracteres. Use *texto* para negrito no WhatsApp.`}
                    error={
                      wrong.length
                        ? `Informação desconhecida: ${wrong.join(", ")}. Use os botões abaixo.`
                        : !body.trim()
                          ? "Escreva a mensagem ou volte ao texto padrão."
                          : undefined
                    }
                    onChange={(event) => onChange({ ...value, [bodyKey]: event.target.value })}
                  />
                  <VariableChips
                    variables={bookingMessageVariables}
                    disabled={disabled}
                    onInsert={(token) => onChange({ ...value, [bodyKey]: body + token })}
                  />
                  <div className={styles.actions}>
                    <Button
                      variant="quiet"
                      disabled={disabled}
                      onClick={() => onChange({ ...value, [bodyKey]: "" })}
                    >
                      Voltar ao texto padrão
                    </Button>
                  </div>
                </>
              ) : (
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        ...value,
                        [bodyKey]:
                          defaultBody(
                            message.title,
                            value[greetingKey]?.trim() || message.greeting,
                          ) + (value[closingKey]?.trim() ? "\n\n" + value[closingKey].trim() : ""),
                        [greetingKey]: "",
                        [closingKey]: "",
                      })
                    }
                  >
                    Editar mensagem completa
                  </Button>
                </div>
              )}
              <div
                className={styles.messagePreview}
                aria-label={`Prévia de ${message.label.toLowerCase()}`}
              >
                {preview}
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
