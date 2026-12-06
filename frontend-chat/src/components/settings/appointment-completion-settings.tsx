"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getCompletionSettings,
  saveCompletionSettings,
  type CompletionMode,
  type CompletionSettings,
} from "@/lib/api/appointment-completion";
import { ApiError, errorMessage } from "@/lib/api/client";
import { useUnsavedSettings } from "@/hooks/use-unsaved-settings";
import { Alert, Button, SelectField, TextField } from "../ui";
import styles from "./shop-settings.module.css";

export function AppointmentCompletionSettings({
  slug,
  shopID,
  userID,
}: {
  slug: string;
  shopID: string;
  userID: string;
}) {
  const scope = useMemo(() => ({ slug, shopID, userID }), [slug, shopID, userID]);
  const [settings, setSettings] = useState<CompletionSettings | null>(null);
  const [mode, setMode] = useState<CompletionMode>("automatic");
  const [cutoff, setCutoff] = useState("0");
  const [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const controller = useRef<AbortController | null>(null),
    inFlight = useRef(false);
  const currentCutoff = String(settings?.cancellation_hours ?? 0);
  const dirty = !!settings && (mode !== settings.mode || cutoff !== currentCutoff);
  useUnsavedSettings(dirty, busy || uncertain);
  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const current = await getCompletionSettings(scope, c.signal);
      if (!c.signal.aborted) {
        setSettings(current);
        setMode(current.mode);
        setCutoff(String(current.cancellation_hours ?? 0));
        setUncertain(false);
      }
    } catch (cause) {
      if (!c.signal.aborted) {
        setError(
          cause instanceof ApiError && (cause.code === "network_error" || cause.status === 404)
            ? "Não foi possível carregar o modo de fechamento. Consulte novamente em instantes. Se o problema continuar, entre em contato com o suporte."
            : errorMessage(cause),
        );
        setSettings(null);
      }
    } finally {
      if (!c.signal.aborted) {
        setBusy(false);
        inFlight.current = false;
      }
    }
  }, [scope]);
  useEffect(() => {
    inFlight.current = false;
    setSettings(null);
    setUncertain(false);
    void load();
    return () => {
      controller.current?.abort();
    };
  }, [load]);
  async function save() {
    if (!settings || !dirty || inFlight.current || uncertain) return;
    if (!/^\d{1,3}$/.test(cutoff) || Number(cutoff) > 168) {
      setError("Informe de 0 a 168 horas.");
      return;
    }
    inFlight.current = true;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const current = await saveCompletionSettings(
        scope,
        mode,
        settings.version,
        c.signal,
        cutoff === currentCutoff ? undefined : Number(cutoff),
      );
      if (!c.signal.aborted) {
        setSettings(current);
        setMode(current.mode);
        setCutoff(String(current.cancellation_hours ?? 0));
        setNotice(
          cutoff === currentCutoff ? "Modo de fechamento salvo." : "Regras da agenda salvas.",
        );
      }
    } catch (cause) {
      if (!c.signal.aborted) {
        setError(errorMessage(cause));
        setUncertain(true);
      }
    } finally {
      if (!c.signal.aborted) {
        setBusy(false);
        inFlight.current = false;
      }
    }
  }
  return (
    <section className={styles.section} aria-labelledby="appointment-completion-title">
      <h2 id="appointment-completion-title">Fechamento dos atendimentos</h2>
      <p>
        Escolha como os atendimentos desta barbearia são finalizados. A alteração vale para toda a
        equipe.
      </p>
      <form
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {busy && !settings && <p role="status">Carregando o modo de fechamento…</p>}
        {error && <Alert tone="error">{error}</Alert>}
        {notice && (
          <div role="status">
            <Alert tone="success">{notice}</Alert>
          </div>
        )}
        {settings && (
          <>
            <SelectField
              label="Modo de fechamento"
              value={mode}
              disabled={busy || uncertain}
              onChange={(event) => {
                setMode(event.target.value as CompletionMode);
                setNotice("");
              }}
            >
              <option value="automatic">Automático, após o horário reservado</option>
              <option value="manual">Manual, pela equipe</option>
            </SelectField>
            <TextField
              label="Antecedência para cancelamento ou remarcação (horas)"
              type="number"
              min={0}
              max={168}
              value={cutoff}
              disabled={busy || uncertain}
              hint="Use 0 para permitir alterações pelo cliente até o início do atendimento."
              onChange={(e) => setCutoff(e.target.value)}
            />
            <p>
              {mode === "manual"
                ? "Os atendimentos continuam em aberto após o horário. A equipe marca realizado, ausência ou cancelamento na agenda. O registro de produtos continua disponível."
                : "Os atendimentos são concluídos após o fim do horário reservado. Pendências anteriores à reativação do automático exigem fechamento manual. Ausências e cancelamentos podem ser corrigidos pela equipe."}
            </p>
            {mode === "automatic" && settings.mode === "manual" && (
              <Alert tone="warning">
                Ao ativar o automático, pendências de horários já encerrados continuam em aberto
                para revisão manual.
              </Alert>
            )}
          </>
        )}
        {uncertain && (
          <Alert tone="warning">
            O resultado pode ter sido salvo ou alterado por outra pessoa. Consulte o modo atual
            antes de fazer outra alteração.
          </Alert>
        )}
        <div className={styles.actions}>
          <Button type="submit" disabled={!dirty || busy || uncertain}>
            Salvar modo de fechamento
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (
                !dirty ||
                uncertain ||
                window.confirm("Descartar a alteração não salva e consultar o modo atual?")
              )
                void load();
            }}
          >
            {busy ? "Consultando…" : "Consultar modo atual"}
          </Button>
        </div>
      </form>
    </section>
  );
}
