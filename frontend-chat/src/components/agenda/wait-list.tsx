"use client";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, requestJSON } from "@/lib/api/client";
import { shopPathSegment } from "@/lib/api/config";
import { listTimeOff, type TimeOffData } from "@/lib/api/time-off";
import { useServices } from "@/hooks/use-services";
import { useSelectedShop, useSelectedShopAccess } from "../shop-panel";
import { Alert, Button, Modal, SelectField, TextField } from "../ui";
import styles from "../commerce/commerce.module.css";

export type WaitEntry = {
  id: string;
  professional_id: string;
  service_id: string;
  professional_name: string;
  service_name: string;
  first_name: string;
  last_name: string;
  phone: string;
  preferred_date: string;
};

export function WaitList({
  onClose,
  onBook,
}: {
  onClose: () => void;
  onBook: (entry: WaitEntry) => void;
}) {
  const shop = useSelectedShop(),
    access = useSelectedShopAccess();
  const own = access.role === "barber" ? access.professional_id : null;
  const { services, error: serviceError } = useServices(shop.slug, "admin");
  const path = "/api/v1/admin/shops/" + shopPathSegment(shop.slug) + "/wait-list";
  const [entries, setEntries] = useState<WaitEntry[]>([]),
    [team, setTeam] = useState<TimeOffData | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [adding, setAdding] = useState(false),
    [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<WaitEntry | null>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const [rows, roster] = await Promise.all([
          requestJSON(path, { authenticated: true, signal }),
          listTimeOff(shop.slug, own, signal),
        ]);
        if (signal?.aborted) return;
        if (!Array.isArray(rows)) throw new Error("Não foi possível conferir a lista de espera.");
        setEntries(rows);
        setTeam(roster);
      } catch (cause) {
        if (!signal?.aborted) setError(errorMessage(cause));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [path, own, shop.slug],
  );
  useEffect(() => {
    const c = new AbortController();
    void load(c.signal);
    return () => c.abort();
  }, [load]);
  async function add(body: WaitEntry) {
    setBusy(true);
    setError("");
    try {
      await requestJSON(path, {
        method: "POST",
        body,
        authenticated: true,
        expectedNoContent: true,
      });
      setPending(null);
      setAdding(false);
      await load();
    } catch (cause) {
      setPending(body);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  async function remove(row: WaitEntry) {
    setBusy(true);
    setError("");
    try {
      await requestJSON(path + "/" + encodeURIComponent(row.id), {
        method: "DELETE",
        authenticated: true,
        expectedNoContent: true,
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title="Lista de espera"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className={styles.stack}>
        {(error || serviceError) && <Alert tone="error">{error || serviceError}</Alert>}
        {loading && <p role="status">Consultando lista de espera…</p>}
        {!loading && !entries.length && <p>Ninguém na lista de espera.</p>}
        {!adding && (
          <Button
            disabled={busy || !team?.professionals.length || !services.length}
            onClick={() => setAdding(true)}
          >
            Adicionar à lista
          </Button>
        )}
        {adding && team && (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (busy) return;
              if (pending) {
                void add(pending);
                return;
              }
              const f = new FormData(e.currentTarget);
              void add({
                id: crypto.randomUUID(),
                first_name: String(f.get("first")),
                last_name: String(f.get("last")),
                phone: String(f.get("phone")),
                professional_id: String(f.get("professional")),
                service_id: String(f.get("service")),
                preferred_date: String(f.get("date")),
                professional_name: "",
                service_name: "",
              });
            }}
          >
            <fieldset className={styles.fields} disabled={busy || !!pending}>
              <TextField name="first" label="Nome" required maxLength={100} />
              <TextField name="last" label="Sobrenome (opcional)" maxLength={100} />
              <TextField name="phone" label="Telefone com DDD" type="tel" required maxLength={32} />
              <SelectField name="professional" label="Barbeiro">
                {team.professionals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
              <SelectField name="service" label="Serviço">
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
              <TextField
                name="date"
                label="Data de preferência (opcional)"
                type="date"
                min={team.today}
              />
            </fieldset>
            <Button type="submit" loading={busy}>
              {pending ? "Repetir confirmação" : "Salvar na lista"}
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setAdding(false);
                setPending(null);
                void load();
              }}
            >
              Voltar para a lista
            </Button>
          </form>
        )}
        <ul className={styles.history}>
          {entries.map((row) => (
            <li key={row.id}>
              <strong>
                {row.first_name} {row.last_name}
              </strong>
              <p>
                {row.service_name} · {row.professional_name}
                {row.preferred_date && " · " + row.preferred_date.split("-").reverse().join("/")}
              </p>
              <a href={"tel:" + row.phone}>{row.phone}</a>
              <div className={styles.actions}>
                <Button variant="secondary" disabled={busy} onClick={() => onBook(row)}>
                  Agendar
                </Button>
                <Button variant="quiet" disabled={busy} onClick={() => void remove(row)}>
                  Retirar da lista
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
