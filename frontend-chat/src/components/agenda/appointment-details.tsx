import { agendaDate, type AdminAppointment } from "@/lib/api/agenda";
import { bookingTime } from "@/lib/api/booking";
import { formatDate, money } from "@/lib/model";
import { AppointmentStatus } from "./appointment-status";
import { AppointmentNotifications } from "./appointment-notifications";
import { Button } from "../ui";
import styles from "./agenda.module.css";

export function AppointmentDetails({
  item,
  timezone,
  onSell,
  onAdjustPrice,
  onEdit,
  completionMode,
}: {
  item: AdminAppointment;
  timezone: string;
  onSell?: () => void;
  onAdjustPrice?: () => void;
  onEdit?: () => void;
  completionMode?: "automatic" | "manual";
}) {
  const details = [
    ["Cliente", item.customer_name],
    ["Telefone", item.customer_phone],
    ["Serviço", item.service_name],
    ["Barbeiro", item.professional_name],
    [
      "Data",
      formatDate(agendaDate(item.starts_at, timezone), {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }),
    ],
    [
      "Horário reservado",
      bookingTime(item.starts_at, timezone) +
        "–" +
        bookingTime(item.ends_at, timezone) +
        " (" +
        timezone +
        ")",
    ],
    ["Duração do serviço", item.duration_minutes + " minutos"],
    ["Valor na reserva", money(item.price_cents)],
  ];
  if (item.service_price_cents !== undefined && item.service_price_cents !== item.price_cents) {
    details.push(["Valor ajustado do serviço", money(item.service_price_cents)]);
  }
  return (
    <div className={styles.details}>
      <AppointmentStatus status={item.status} source={item.status_source} />
      <dl>
        {details.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {onEdit && <Button onClick={onEdit}>Editar agendamento</Button>}
      {onAdjustPrice && (
        <Button variant="secondary" onClick={onAdjustPrice}>
          Ajustar valor do serviço
        </Button>
      )}
      <AppointmentNotifications
        key={item.id}
        id={item.id}
        revision={item.status + ":" + (item.version ?? 0)}
      />
      <p>
        {item.version === undefined
          ? "Você pode consultar esta reserva. Para alterar a situação do atendimento, fale com o suporte."
          : completionMode === "manual"
            ? "Fechamento manual: o atendimento permanece em aberto até a equipe registrar realizado, ausência ou cancelamento."
            : completionMode === "automatic"
              ? "O modo atual é automático, após o horário reservado. Pendências anteriores à ativação precisam de fechamento manual. Ausências e cancelamentos podem ser corrigidos com um motivo."
              : "Consulte e atualize a situação do atendimento abaixo. Registre um motivo para a alteração."}
      </p>
      {onSell && ["scheduled", "confirmed", "completed"].includes(item.status) && (
        <Button variant="secondary" onClick={onSell}>
          Registrar produtos neste atendimento
        </Button>
      )}
    </div>
  );
}
