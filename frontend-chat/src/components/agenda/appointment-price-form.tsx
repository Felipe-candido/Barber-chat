"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api/client";
import { priceCents } from "@/lib/api/products";
import { Alert, Button, TextField } from "../ui";
import styles from "../commerce/commerce.module.css";

export function AppointmentPriceForm({
  current,
  onSave,
  onCancel,
  onReload,
  onBusyChange,
}: {
  current: number;
  onSave: (cents: number, signal: AbortSignal) => Promise<void>;
  onCancel: () => void;
  onReload: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const cents = String(current).padStart(3, "0");
  const [value, setValue] = useState(cents.slice(0, -2) + "," + cents.slice(-2));
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function save() {
    if (request.current || reloadRequired) return;
    let amount: number;
    try {
      amount = priceCents(value, 0);
      setFieldError("");
    } catch (cause) {
      setFieldError(errorMessage(cause));
      return;
    }
    const operation = new AbortController();
    request.current = operation;
    setError("");
    setBusy(true);
    onBusyChange(true);
    try {
      await onSave(amount, operation.signal);
    } catch (cause) {
      if (operation.signal.aborted) return;
      setError(errorMessage(cause));
      setReloadRequired(
        cause instanceof ApiError &&
          ["appointment_price_changed", "appointment_price_closed"].includes(cause.code),
      );
    } finally {
      request.current = null;
      if (!operation.signal.aborted) setBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h3>Ajustar valor do serviço</h3>
      <TextField
        label="Novo valor do serviço (R$)"
        hint="Informe o valor final do serviço. Para cortesia, use 0,00."
        inputMode="decimal"
        autoFocus
        required
        value={value}
        error={fieldError}
        disabled={busy || reloadRequired}
        onChange={(event) => {
          setValue(event.target.value);
          setFieldError("");
        }}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className={styles.actions}>
        {reloadRequired ? (
          <Button onClick={onReload}>Conferir valor atual</Button>
        ) : (
          <Button type="submit" loading={busy} disabled={busy}>
            Salvar valor
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Voltar aos detalhes
        </Button>
      </div>
    </form>
  );
}
