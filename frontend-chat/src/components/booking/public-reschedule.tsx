"use client";

import { useEffect, useState } from "react";
import {
  bookingTime,
  lookupRescheduleSlots,
  rescheduleAppointment,
  type AppointmentDetails,
  type Slot,
} from "@/lib/api/booking";
import { errorMessage } from "@/lib/api/client";
import { Alert, Button, SelectField, TextField } from "../ui";
import styles from "./booking.module.css";

export function PublicReschedule({
  slug,
  code,
  details,
  onSaved,
  onClose,
  onBusy,
}: {
  slug: string;
  code: string;
  details: AppointmentDetails;
  onSaved: (updated: AppointmentDetails) => void;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const zone = details.appointment.shop_timezone;
  const initialDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(details.appointment.starts_at));
  const [date, setDate] = useState(initialDate),
    [start, setStart] = useState("");
  const [slots, setSlots] = useState<Slot[] | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setSlots(null);
    setStart("");
    setError("");
    if (date)
      void lookupRescheduleSlots(slug, code, date, c.signal)
        .then((result) => {
          if (!c.signal.aborted) setSlots(result.slots);
        })
        .catch((cause) => {
          if (!c.signal.aborted) setError(errorMessage(cause));
        });
    return () => c.abort();
  }, [slug, code, date]);
  async function save() {
    if (busy || !details.version || !start) return;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      onSaved(await rescheduleAppointment(slug, code, start, details.version));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h3>Remarcar atendimento</h3>
      {error && <Alert tone="error">{error}</Alert>}
      <TextField
        label="Nova data"
        type="date"
        required
        value={date}
        disabled={busy}
        onChange={(e) => setDate(e.target.value)}
      />
      {date && !slots && !error && <p role="status">Buscando horários livres…</p>}
      {slots?.length === 0 && <p>Nenhum horário livre nesta data.</p>}
      {!!slots?.length && (
        <SelectField
          label="Novo horário"
          required
          disabled={busy}
          value={start}
          onChange={(e) => setStart(e.target.value)}
        >
          <option value="">Escolha um horário</option>
          {slots.map((s) => (
            <option key={s.starts_at} value={s.starts_at}>
              {bookingTime(s.starts_at, zone)}
            </option>
          ))}
        </SelectField>
      )}
      <Button type="submit" loading={busy} disabled={!start}>
        Confirmar novo horário
      </Button>
      <Button variant="quiet" disabled={busy} onClick={onClose}>
        Voltar ao comprovante
      </Button>
    </form>
  );
}
