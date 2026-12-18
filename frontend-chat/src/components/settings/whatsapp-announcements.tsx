"use client";

import { Megaphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelAnnouncement,
  createAnnouncement,
  getAnnouncements,
  type Announcement,
  type AnnouncementOverview,
} from "@/lib/api/announcements";
import { errorMessage } from "@/lib/api/client";
import { contactPhone, listContacts, type Contact } from "@/lib/api/contacts";
import { unknownMessageVariables } from "@/lib/api/notifications";
import type { ShopRequest } from "@/lib/api/products";
import { Alert, Badge, Button, TextareaField, TextField } from "../ui";
import { fillVariables, VariableChips } from "./whatsapp-messages";
import styles from "./whatsapp-settings.module.css";

const stateLabels: Record<Announcement["state"], string> = {
  sending: "Enviando",
  completed: "Concluído",
  canceled: "Cancelado",
};
const stateTones = { sending: "info", completed: "success", canceled: "neutral" } as const;

// Average of the 15–30 s gap the server keeps between messages of one shop.
function estimate(count: number) {
  const minutes = Math.max(1, Math.round((count * 22) / 60));
  return minutes < 60 ? `cerca de ${minutes} min` : `cerca de ${Math.round(minutes / 6) / 10} h`;
}

export function WhatsAppAnnouncements({ scope }: { scope: ShopRequest }) {
  const [overview, setOverview] = useState<AnnouncementOverview | null>(null);
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"all" | "selected">("all");
  const [selected, setSelected] = useState<Map<string, Contact>>(new Map());
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const alive = useRef(true);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const next = await getAnnouncements(scope, signal);
        if (!signal?.aborted && alive.current) setOverview(next);
      } catch (cause) {
        if (!signal?.aborted && alive.current) setError(errorMessage(cause));
      }
    },
    [scope],
  );

  useEffect(() => {
    alive.current = true;
    const c = new AbortController();
    void refresh(c.signal);
    return () => {
      alive.current = false;
      c.abort();
    };
  }, [refresh]);

  const sending = overview?.announcements.some((a) => a.state === "sending") ?? false;
  useEffect(() => {
    if (!sending) return;
    const timer = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(timer);
  }, [sending, refresh]);

  const loadContacts = useCallback(
    async (reset: boolean, name: string, after: string | null) => {
      setLoadingContacts(true);
      try {
        const page = await listContacts(scope, {
          name: name.trim() || undefined,
          cursor: reset ? undefined : (after ?? undefined),
          limit: 50,
        });
        if (!alive.current) return;
        setContacts((current) => (reset ? page.items : [...current, ...page.items]));
        setCursor(page.next_cursor);
      } catch (cause) {
        if (alive.current) setError(errorMessage(cause));
      } finally {
        if (alive.current) setLoadingContacts(false);
      }
    },
    [scope],
  );

  useEffect(() => {
    if (audience !== "selected") return;
    const timer = setTimeout(() => void loadContacts(true, search, null), 300);
    return () => clearTimeout(timer);
  }, [audience, search, loadContacts]);

  if (!overview) {
    return (
      <div className={styles.stack}>
        <h2 id="announcements-title">Enviar aviso aos clientes</h2>
        {error ? <Alert tone="error">{error}</Alert> : <p role="status">Carregando avisos…</p>}
      </div>
    );
  }

  const variables = overview.variables;
  const wrong = unknownMessageVariables(body, variables);
  const length = Array.from(body).length;
  const count = audience === "all" ? null : selected.size;
  const canSend =
    overview.available &&
    !sending &&
    !busy &&
    consent &&
    body.trim() !== "" &&
    wrong.length === 0 &&
    length <= overview.max_body_length &&
    (audience === "all" || (selected.size > 0 && selected.size <= overview.max_recipients));

  function toggle(contact: Contact) {
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(contact.id)) next.delete(contact.id);
      else next.set(contact.id, contact);
      return next;
    });
  }

  async function send() {
    const who =
      audience === "all"
        ? "todos os contatos da barbearia"
        : `${selected.size} ${selected.size === 1 ? "contato" : "contatos"}`;
    if (
      !window.confirm(
        `Enviar este aviso para ${who}? As mensagens saem uma por vez, com intervalo, para proteger o seu número.`,
      )
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await createAnnouncement(
        scope,
        audience === "all"
          ? { body, recipients: "all" }
          : { body, recipients: "selected", customer_ids: [...selected.keys()] },
      );
      if (!alive.current) return;
      setNotice(
        `Aviso agendado para ${result.recipients} ${result.recipients === 1 ? "contato" : "contatos"}. Envio previsto em ${estimate(result.recipients)}${result.recipients > overview!.daily_limit ? ", em mais de um dia por causa do limite diário" : ""}.`,
      );
      setBody("");
      setSelected(new Map());
      setConsent(false);
      await refresh();
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function cancel(id: string) {
    if (!window.confirm("Cancelar o envio? Quem ainda não recebeu não vai receber este aviso."))
      return;
    setBusy(true);
    setError("");
    try {
      await cancelAnnouncement(scope, id);
      if (alive.current) setNotice("Envio cancelado.");
      await refresh();
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  return (
    <div className={styles.stack}>
      <div className={styles.heading}>
        <Megaphone size={22} aria-hidden="true" />
        <h2 id="announcements-title">Enviar aviso aos clientes</h2>
      </div>
      <p className={styles.muted}>
        Mande um recado do WhatsApp da barbearia para todos os contatos ou só para os que você
        escolher, como um aviso de feriado ou de horário diferente. Os avisos saem um por vez, com
        intervalo de 15 a 30 segundos, e no máximo {overview.daily_limit} por dia, para reduzir o
        risco de bloqueio do número.
      </p>
      {!overview.available && (
        <Alert tone="warning">
          O envio de avisos precisa do envio automático do WhatsApp ativo. Fale com o suporte para
          ativar.
        </Alert>
      )}
      {overview.available && !overview.connected && (
        <Alert tone="warning">
          O WhatsApp da barbearia não está conectado. Os avisos ficam aguardando e saem quando a
          conexão voltar.
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <p role="status">{notice}</p>}

      <TextareaField
        label="Texto do aviso"
        rows={6}
        maxLength={overview.max_body_length}
        value={body}
        disabled={busy || !overview.available}
        placeholder="Oi {cliente}! A {barbearia} vai fechar no feriado de sexta. Já pode agendar para sábado."
        hint={`${length}/${overview.max_body_length} caracteres. Use *texto* para negrito.`}
        error={
          wrong.length ? `Informação desconhecida: ${wrong.join(", ")}. Use os botões abaixo.` : ""
        }
        onChange={(event) => setBody(event.target.value)}
      />
      <VariableChips
        variables={variables}
        disabled={busy || !overview.available}
        onInsert={(token) => setBody((current) => current + token)}
      />
      {body.trim() && wrong.length === 0 && (
        <div className={styles.messagePreview} aria-label="Prévia do aviso">
          {fillVariables(body, { cliente: "Rafael", barbearia: "Minha Barbearia" })}
        </div>
      )}

      <fieldset className={styles.templateFields}>
        <legend>Quem recebe</legend>
        <label className={styles.check}>
          <input
            type="radio"
            name="announcement-audience"
            checked={audience === "all"}
            disabled={busy}
            onChange={() => setAudience("all")}
          />
          <span>Todos os contatos da barbearia</span>
        </label>
        <label className={styles.check}>
          <input
            type="radio"
            name="announcement-audience"
            checked={audience === "selected"}
            disabled={busy}
            onChange={() => setAudience("selected")}
          />
          <span>Escolher contatos</span>
        </label>
        {audience === "selected" && (
          <div className={styles.stack}>
            <TextField
              label="Buscar contato pelo nome"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className={styles.actions}>
              <Button
                variant="quiet"
                disabled={busy || contacts.length === 0}
                onClick={() =>
                  setSelected((current) => {
                    const next = new Map(current);
                    for (const c of contacts) next.set(c.id, c);
                    return next;
                  })
                }
              >
                Marcar todos da lista
              </Button>
              <Button
                variant="quiet"
                disabled={busy || selected.size === 0}
                onClick={() => setSelected(new Map())}
              >
                Desmarcar todos
              </Button>
              <span className={styles.muted}>
                {selected.size} {selected.size === 1 ? "selecionado" : "selecionados"}
              </span>
            </div>
            <div className={styles.contactPicker} aria-label="Contatos">
              {contacts.map((c) => (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    disabled={busy}
                    onChange={() => toggle(c)}
                  />
                  <span>
                    {c.name} <small>{contactPhone(c.phone)}</small>
                  </span>
                </label>
              ))}
              {!loadingContacts && contacts.length === 0 && (
                <p className={styles.muted}>Nenhum contato encontrado.</p>
              )}
              {loadingContacts && <p role="status">Carregando contatos…</p>}
              {cursor && !loadingContacts && (
                <Button variant="quiet" onClick={() => void loadContacts(false, search, cursor)}>
                  Carregar mais contatos
                </Button>
              )}
            </div>
          </div>
        )}
      </fieldset>

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={consent}
          disabled={busy || !overview.available}
          onChange={(event) => setConsent(event.target.checked)}
        />
        <span>
          Confirmo que esses clientes conhecem a barbearia e esperam receber recados dela por
          WhatsApp.
        </span>
      </label>
      <div className={styles.actions}>
        <Button disabled={!canSend} loading={busy} onClick={() => void send()}>
          {count === null
            ? "Enviar aviso para todos"
            : `Enviar aviso para ${count} ${count === 1 ? "contato" : "contatos"}`}
        </Button>
        {sending && (
          <span className={styles.muted}>Aguarde o aviso atual terminar para enviar outro.</span>
        )}
      </div>

      {overview.announcements.length > 0 && (
        <div className={styles.stack}>
          <h3>Últimos avisos</h3>
          <ul className={styles.announcementList}>
            {overview.announcements.map((a) => (
              <li key={a.id} className={styles.announcementItem}>
                <div className={styles.actions}>
                  <Badge tone={stateTones[a.state]}>{stateLabels[a.state]}</Badge>
                  <span className={styles.muted}>
                    {new Date(a.created_at).toLocaleString("pt-BR")}
                  </span>
                </div>
                <p className={styles.announcementBody}>{a.body}</p>
                <p className={styles.muted}>
                  {a.sent} de {a.total} enviados
                  {a.failed > 0 ? ` · ${a.failed} sem confirmação ou com falha` : ""}
                  {a.state === "sending" && a.pending > 0 ? ` · ${a.pending} aguardando` : ""}
                  {a.canceled > 0 ? ` · ${a.canceled} cancelados` : ""}
                </p>
                {a.state === "sending" && (
                  <div className={styles.actions}>
                    <Button variant="quiet" disabled={busy} onClick={() => void cancel(a.id)}>
                      Cancelar envio
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
