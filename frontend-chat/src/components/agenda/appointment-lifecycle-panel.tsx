"use client";
import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { getCheckout, type Checkout } from "@/lib/api/checkout";
import type { AdminAppointment } from "@/lib/api/agenda";
import {
  adjustAppointmentPrice,
  changeAppointmentStatus,
  getAppointmentStatus,
  isAppointmentStatusInput,
  type AppointmentStatusDetail,
  type AppointmentStatusInput,
} from "@/lib/api/appointment-status";
import { useCommerceCommand } from "@/hooks/use-commerce-command";
import { useSelectedShopAccess } from "../shop-panel";
import { useFeedback } from "../feedback-provider";
import { Alert, Button, SelectField, TextareaField } from "../ui";
import { CommandFeedback, commerceTime, useCommerceScope } from "../commerce/shared";
import { AppointmentDetails } from "./appointment-details";
import { AppointmentCheckout, LinkedSales } from "./appointment-checkout";
import { AppointmentEditForm } from "./appointment-edit-form";
import { AppointmentPriceForm } from "./appointment-price-form";
import { statusLabels } from "./appointment-status";
import styles from "../commerce/commerce.module.css";

export function AppointmentLifecyclePanel({
  id,
  timezone,
  onSaved,
  onRescheduled,
  onBusyChange,
  onSell,
}: {
  id: string;
  timezone: string;
  onSaved: () => void;
  onRescheduled: (date: string) => void;
  onBusyChange: (busy: boolean) => void;
  onSell: (item: AdminAppointment) => void;
}) {
  const scope = useCommerceScope(),
    owner = useSelectedShopAccess().role === "owner",
    { notify } = useFeedback();
  const [data, setData] = useState<AppointmentStatusDetail | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    [last, setLast] = useState<AppointmentStatusInput | null>(null);
  const [editingPrice, setEditingPrice] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [statusChoice, setStatusChoice] = useState("");
  const [linkedSales, setLinkedSales] = useState<Checkout["sales"] | null>(null);
  const [salesError, setSalesError] = useState("");
  const [saleRevision, reloadSales] = useState(0);
  const command = useCommerceCommand(
    scope,
    "appointment:status:" + id,
    isAppointmentStatusInput,
    (body, key, signal) => changeAppointmentStatus(scope, id, body, key, signal),
  );
  const draft = command.attempt ?? last;
  const showSales = data?.has_linked_sales && statusChoice === "cancelled";
  useEffect(() => {
    if (!showSales) return;
    const c = new AbortController();
    setSalesError("");
    setLinkedSales(null);
    void getCheckout(scope, id, c.signal)
      .then((out) => {
        if (!c.signal.aborted) setLinkedSales(out.sales);
      })
      .catch((cause) => {
        if (!c.signal.aborted) setSalesError(errorMessage(cause));
      });
    return () => c.abort();
  }, [showSales, scope, id, saleRevision]);
  useEffect(() => {
    onBusyChange(command.busy || editBusy);
    return () => onBusyChange(false);
  }, [command.busy, editBusy, onBusyChange]);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError("");
    setData(null);
    void getAppointmentStatus(scope, id, c.signal)
      .then((out) => {
        if (!c.signal.aborted) setData(out);
      })
      .catch((cause) => {
        if (!c.signal.aborted) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [scope, id, revision]);
  async function save(body?: AppointmentStatusInput) {
    if (body) setLast(body);
    const out = await command.submit(body);
    if (out) {
      setData(out);
      setLast(null);
      notify(
        out.replayed
          ? "Alteração recuperada. Confira a situação atual."
          : "Situação do atendimento atualizada.",
      );
      onSaved();
    }
  }
  function reload() {
    setEditingPrice(false);
    setEditingSchedule(false);
    setRevision((v) => v + 1);
  }
  const priceVersion = data?.appointment.price_version;
  const canAdjustPrice =
    !command.locked &&
    priceVersion !== undefined &&
    !!data &&
    ["scheduled", "confirmed", "completed"].includes(data.appointment.status);

  const canEdit = !command.locked && data?.schedule_editable && !!data.service_id;
  if (data && checkoutOpen) {
    return (
      <AppointmentCheckout
        id={id}
        timezone={timezone}
        onClose={() => {
          setCheckoutOpen(false);
          reload();
        }}
        onSaved={() => reloadSales((v) => v + 1)}
        onBusyChange={setEditBusy}
      />
    );
  }
  if (data && canEdit && data.service_id && editingSchedule) {
    return (
      <AppointmentEditForm
        detail={data}
        originalServiceID={data.service_id}
        owner={owner}
        onCancel={() => setEditingSchedule(false)}
        onReload={reload}
        onBusyChange={setEditBusy}
        onSaved={(date) => {
          notify("Agendamento atualizado.");
          onRescheduled(date);
        }}
      />
    );
  }

  if (data && canAdjustPrice && editingPrice) {
    return (
      <AppointmentPriceForm
        current={data.appointment.service_price_cents ?? data.appointment.price_cents}
        onCancel={() => setEditingPrice(false)}
        onReload={reload}
        onBusyChange={setEditBusy}
        onSave={async (cents, signal) => {
          await adjustAppointmentPrice(scope, id, cents, priceVersion, signal);
          if (signal.aborted) return;
          notify("Valor do serviço atualizado.");
          onSaved();
        }}
      />
    );
  }
  return (
    <div className={styles.stack}>
      <div className={styles.actions}>
        <Button variant="quiet" disabled={loading || command.busy} onClick={reload}>
          Atualizar detalhes
        </Button>
      </div>
      {loading && <p role="status">Consultando atendimento…</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <AppointmentDetails
          item={data.appointment}
          completionMode={data.completion_mode}
          timezone={timezone}
          onSell={command.locked ? undefined : () => onSell(data.appointment)}
          onAdjustPrice={canAdjustPrice ? () => setEditingPrice(true) : undefined}
          onEdit={canEdit ? () => setEditingSchedule(true) : undefined}
        />
      )}
      <CommandFeedback command={command} onRetry={() => void save()} />
      {data && (
        <>
          <div className={styles.actions}>
            <Button disabled={command.locked} onClick={() => setCheckoutOpen(true)}>
              Abrir comanda
            </Button>
          </div>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              if (command.locked || loading) return;
              const values = new FormData(event.currentTarget);
              const input = {
                status: String(values.get("status")),
                expected_version: data.appointment.version,
                reason: String(values.get("reason")).trim(),
              };
              if (!isAppointmentStatusInput(input)) {
                setError(
                  "Escolha uma situação e informe um motivo de até 500 caracteres em uma única linha.",
                );
                return;
              }
              setError("");
              void save(input);
            }}
          >
            <h3>Corrigir situação do atendimento</h3>
            <p className={styles.muted}>
              {owner
                ? "Como proprietário, você pode gerenciar qualquer atendimento desta barbearia."
                : "Você pode gerenciar os atendimentos do seu próprio barbeiro."}
            </p>
            <fieldset
              key={command.attempt ? "recovered" : data.appointment.version}
              className={styles.fields}
              disabled={command.locked || loading}
            >
              <div className={styles.full}>
                <SelectField
                  name="status"
                  label="Nova situação"
                  required
                  defaultValue={draft?.status ?? ""}
                  onChange={(event) => setStatusChoice(event.target.value)}
                >
                  <option value="" disabled>
                    Escolha o que aconteceu
                  </option>
                  {(["no_show", "cancelled", "completed"] as const)
                    .filter(
                      (status) =>
                        status !== data.appointment.status || command.attempt?.status === status,
                    )
                    .map((status) => (
                      <option key={status} value={status}>
                        {status === "no_show"
                          ? "Cliente não compareceu"
                          : status === "cancelled"
                            ? "Cancelar atendimento"
                            : "Marcar como realizado"}
                      </option>
                    ))}
                </SelectField>
              </div>
              <div className={styles.full}>
                <TextareaField
                  name="reason"
                  label="Motivo da alteração"
                  hint="Informe o motivo em uma única linha. Ele ficará no histórico."
                  required
                  maxLength={500}
                  rows={2}
                  defaultValue={draft?.reason ?? ""}
                />
              </div>
            </fieldset>
            {showSales &&
              (linkedSales ? (
                <>
                  <p>
                    As vendas e suas baixas no estoque ficam registradas. Abra cada venda para
                    conferir os itens ou registrar uma devolução.
                  </p>
                  <LinkedSales
                    sales={linkedSales}
                    timezone={timezone}
                    onUpdated={() => reloadSales((v) => v + 1)}
                  />
                </>
              ) : salesError ? (
                <Alert tone="warning">
                  {salesError}{" "}
                  <Button variant="quiet" onClick={() => reloadSales((v) => v + 1)}>
                    Conferir vendas
                  </Button>
                </Alert>
              ) : (
                <p role="status">Conferindo vendas vinculadas…</p>
              ))}
            <p className={styles.muted}>
              A partir do horário de início, você pode marcar ausência ou atendimento realizado. Os
              recebimentos e as vendas ficam registrados na comanda.
            </p>
            <div className={styles.actions}>
              <Button
                type="submit"
                disabled={command.locked || loading || (!!showSales && !linkedSales && !salesError)}
                loading={command.busy}
              >
                Salvar situação
              </Button>
            </div>
          </form>
          <details className={styles.panel}>
            <summary>Histórico da situação</summary>
            <ul className={styles.history}>
              {data.history.map((e) => (
                <li key={e.version}>
                  <strong>
                    {statusLabels[e.previous_status]} → {statusLabels[e.status]}
                  </strong>
                  <p>
                    {e.source === "automatic"
                      ? "Horário reservado encerrado."
                      : e.source === "public"
                        ? "Cancelado pelo código do agendamento."
                        : e.reason}
                  </p>
                  <p className={styles.muted}>
                    {commerceTime(e.occurred_at, timezone)} ·{" "}
                    {e.source === "automatic"
                      ? "Automático"
                      : e.source === "public"
                        ? "Código do agendamento"
                        : e.actor_id === scope.userID
                          ? "Você"
                          : "Equipe da barbearia"}
                  </p>
                </li>
              ))}
            </ul>
            {!data.history.length && (
              <p>Nenhuma alteração registrada após a atualização do sistema.</p>
            )}
            {data.history_truncated && (
              <p className={styles.muted}>Exibindo as 100 alterações mais recentes.</p>
            )}
          </details>
        </>
      )}
    </div>
  );
}
