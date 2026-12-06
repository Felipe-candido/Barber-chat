"use client";

import { useEffect, useRef, useState } from "react";
import { useServices } from "@/hooks/use-services";
import { agendaDate } from "@/lib/api/agenda";
import {
  appointmentScheduleAvailability,
  saveAppointmentSchedule,
  type AppointmentStatusDetail,
} from "@/lib/api/appointment-status";
import { bookingTime, listProfessionals, type Professionals, type Slot } from "@/lib/api/booking";
import { ApiError, errorMessage } from "@/lib/api/client";
import { money } from "@/lib/model";
import { useCommerceScope } from "../commerce/shared";
import { Alert, Button, SelectField, TextField } from "../ui";
import styles from "../commerce/commerce.module.css";

export function AppointmentEditForm({
  detail,
  originalServiceID,
  owner,
  onCancel,
  onReload,
  onSaved,
  onBusyChange,
}: {
  detail: AppointmentStatusDetail;
  originalServiceID: string;
  owner: boolean;
  onCancel: () => void;
  onReload: () => void;
  onSaved: (date: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const appointment = detail.appointment;
  const zone = appointment.shop_timezone;
  const scope = useCommerceScope();
  const catalog = useServices(scope.slug, "admin");
  const canTransfer = owner && !detail.has_linked_sales && !detail.has_service_items;
  const [serviceID, setServiceID] = useState(originalServiceID);
  const [professionalID, setProfessionalID] = useState(appointment.professional_id);
  const [date, setDate] = useState(() => agendaDate(appointment.starts_at, zone));
  const [start, setStart] = useState(appointment.starts_at);
  const [staff, setStaff] = useState<{ serviceID: string; data: Professionals } | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [staffError, setStaffError] = useState("");
  const [slotsError, setSlotsError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [reloadRequired, setReloadRequired] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    setStaff(null);
    setStaffError("");
    void listProfessionals(scope.slug, serviceID, controller.signal, scope.userID)
      .then((data) => {
        if (controller.signal.aborted) return;
        setStaff({ serviceID, data });
        if (canTransfer) {
          setProfessionalID((current) =>
            data.professionals.some((professional) => professional.id === current)
              ? current
              : data.professionals.length === 1
                ? data.professionals[0].id
                : "",
          );
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setStaffError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [scope, serviceID, canTransfer, revision]);

  const staffData = staff?.serviceID === serviceID ? staff.data : undefined;
  const professionalEligible = !!staffData?.professionals.some((p) => p.id === professionalID);
  const dateEligible =
    !!staffData && date >= staffData.today && date <= staffData.last_booking_date;
  useEffect(() => {
    setSlots(null);
    setSlotsError("");
    if (!professionalEligible || !dateEligible) return;
    const controller = new AbortController();
    void appointmentScheduleAvailability(
      scope,
      appointment.id,
      { service_id: serviceID, professional_id: professionalID },
      date,
      controller.signal,
    )
      .then((out) => {
        if (!controller.signal.aborted) setSlots(out.slots);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setSlotsError(errorMessage(cause));
      });
    return () => controller.abort();
  }, [
    scope,
    appointment.id,
    serviceID,
    professionalID,
    date,
    professionalEligible,
    dateEligible,
    revision,
  ]);

  const chosen = slots?.find((slot) => Date.parse(slot.starts_at) === Date.parse(start));
  const dirty =
    serviceID !== originalServiceID ||
    professionalID !== appointment.professional_id ||
    (!!chosen && Date.parse(chosen.starts_at) !== Date.parse(appointment.starts_at));
  const disableInputs = busy || reloadRequired;
  const showSlots = professionalEligible && dateEligible;
  const services = catalog.services.filter((service) => service.active);

  async function save() {
    if (!dirty || !chosen || !showSlots || reloadRequired || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    onBusyChange(true);
    setSaveError("");
    try {
      const out = await saveAppointmentSchedule(
        scope,
        appointment.id,
        {
          service_id: serviceID,
          professional_id: professionalID,
          starts_at: chosen.starts_at,
          expected_version: appointment.version,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) onSaved(agendaDate(out.appointment.starts_at, zone));
    } catch (cause) {
      if (controller.signal.aborted) return;
      setSaveError(errorMessage(cause));
      if (cause instanceof ApiError) {
        if (
          [
            "appointment_version_changed",
            "appointment_edit_closed",
            "appointment_edit_has_sales",
          ].includes(cause.code)
        )
          setReloadRequired(true);
        if (["slot_unavailable", "appointment_edit_option_unavailable"].includes(cause.code)) {
          setStart("");
          setSlots(null);
          setRevision((value) => value + 1);
        }
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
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
      <h3>Editar agendamento</h3>
      <p>
        {appointment.customer_name} · {bookingTime(appointment.starts_at, zone)}
      </p>
      {catalog.error && <Alert tone="error">{catalog.error}</Alert>}
      <SelectField
        label="Serviço"
        value={serviceID}
        disabled={disableInputs || catalog.loading || detail.has_service_items}
        onChange={(event) => {
          setStaff(null);
          setSlots(null);
          setServiceID(event.target.value);
          setSaveError("");
        }}
      >
        {!services.some((service) => service.id === originalServiceID) && (
          <option value={originalServiceID}>{appointment.service_name} · serviço da reserva</option>
        )}
        {services.map((service) => (
          <option key={service.id} value={service.id}>
            {service.name} ·{" "}
            {money(
              service.id === originalServiceID
                ? (appointment.service_price_cents ?? appointment.price_cents)
                : service.price_cents,
            )}
          </option>
        ))}
      </SelectField>
      {detail.has_linked_sales && (
        <p className={styles.muted}>O barbeiro desta reserva está vinculado a uma venda.</p>
      )}
      {detail.has_service_items && (
        <p className={styles.muted}>A alteração mantém os serviços combinados e o barbeiro.</p>
      )}
      {staffError && <Alert tone="error">{staffError}</Alert>}
      {!staffData && !staffError && <p role="status">Buscando barbeiros…</p>}
      {canTransfer ? (
        <SelectField
          label="Barbeiro"
          value={professionalID}
          disabled={disableInputs || !staffData}
          onChange={(event) => {
            setSlots(null);
            setProfessionalID(event.target.value);
            setSaveError("");
          }}
        >
          <option value="">Selecione um barbeiro</option>
          {staffData?.professionals.map((professional) => (
            <option key={professional.id} value={professional.id}>
              {professional.name}
            </option>
          ))}
        </SelectField>
      ) : (
        <p>Barbeiro: {appointment.professional_name}</p>
      )}
      {staffData && (canTransfer ? !staffData.professionals.length : !professionalEligible) && (
        <Alert>Escolha um serviço disponível para este atendimento.</Alert>
      )}
      <TextField
        label="Data"
        type="date"
        value={date}
        min={staffData?.today}
        max={staffData?.last_booking_date}
        disabled={disableInputs}
        required
        onChange={(event) => {
          setSlots(null);
          setStart("");
          setDate(event.target.value);
          setSaveError("");
        }}
      />
      {showSlots && !slots && !slotsError && <p role="status">Buscando horários livres…</p>}
      {slotsError && <Alert tone="error">{slotsError}</Alert>}
      {showSlots && slots?.length === 0 && (
        <Alert>Nenhum horário livre nesta data. Tente outro dia.</Alert>
      )}
      {showSlots && !!slots?.length && (
        <SelectField
          label="Horário"
          value={chosen?.starts_at ?? ""}
          disabled={disableInputs}
          onChange={(event) => {
            setStart(event.target.value);
            setSaveError("");
          }}
          required
        >
          <option value="">Selecione um horário</option>
          {slots.map((slot) => (
            <option key={slot.starts_at} value={slot.starts_at}>
              {bookingTime(slot.starts_at, zone)}–{bookingTime(slot.ends_at, zone)}
            </option>
          ))}
        </SelectField>
      )}
      {serviceID !== originalServiceID &&
        appointment.price_version !== undefined &&
        appointment.price_version > 0 && (
          <p className={styles.muted}>
            O valor ajustado de {money(appointment.service_price_cents ?? appointment.price_cents)}{" "}
            continua aplicado.
          </p>
        )}
      <p className={styles.muted}>Avise o cliente sobre a mudança de horário ou de serviço.</p>
      {saveError && <Alert tone="error">{saveError}</Alert>}
      <div className={styles.actions}>
        {reloadRequired ? (
          <Button onClick={onReload}>Conferir agendamento</Button>
        ) : (
          <Button type="submit" loading={busy} disabled={!dirty || !chosen || !showSlots}>
            Salvar alterações
          </Button>
        )}
        {(staffError || slotsError) && (
          <Button variant="quiet" disabled={busy} onClick={() => setRevision((v) => v + 1)}>
            Tentar novamente
          </Button>
        )}
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Voltar aos detalhes
        </Button>
      </div>
    </form>
  );
}
