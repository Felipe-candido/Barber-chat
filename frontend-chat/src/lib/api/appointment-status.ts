import { ApiError, requestJSON } from "./client";
import {
  hasAppointmentMetadata,
  parseAdminAppointment,
  type AdminAppointment,
  type AppointmentMetadata,
  type AppointmentStatusSource,
} from "./agenda";
import { shopPathSegment } from "./config";
import { isID } from "./identity";
import { instant, integer, type ShopRequest } from "./products";
import { parseAvailability } from "./booking";

export type AppointmentStatusInput = {
  status: "completed" | "no_show" | "cancelled";
  expected_version: number;
  reason: string;
};
export type AppointmentStatusEvent = {
  version: number;
  previous_status: AdminAppointment["status"];
  status: AdminAppointment["status"];
  source: AppointmentStatusSource;
  actor_id: string | null;
  reason: string;
  occurred_at: string;
};
export type AppointmentStatusDetail = {
  completion_mode?: "automatic" | "manual";
  service_id?: string;
  schedule_editable?: boolean;
  has_linked_sales?: boolean;
  has_service_items?: boolean;
  appointment: AdminAppointment & AppointmentMetadata;
  history: AppointmentStatusEvent[];
  history_truncated: boolean;
  replayed: boolean;
  result_version: number;
};
export function isAppointmentStatusInput(value: unknown): value is AppointmentStatusInput {
  const v = value as AppointmentStatusInput;
  return (
    !!v &&
    ["completed", "no_show", "cancelled"].includes(v.status) &&
    integer(v.expected_version, 1) &&
    typeof v.reason === "string" &&
    !!v.reason.trim() &&
    [...v.reason].length <= 500 &&
    !/[\u0000-\u001f\u007f]/.test(v.reason)
  );
}
function invalid(): never {
  throw new ApiError(
    "invalid_response",
    "Não conseguimos confirmar os dados do atendimento. Atualize antes de fazer outra alteração.",
  );
}
function path(scope: ShopRequest, id: string) {
  if (!isID(scope.userID) || !isID(scope.shopID) || !isID(id))
    throw new ApiError(
      "authentication_required",
      "Confirme sua conta e sua barbearia antes de continuar.",
      401,
    );
  return (
    "/api/v1/admin/shops/" + shopPathSegment(scope.slug) + "/appointments/" + encodeURIComponent(id)
  );
}
function parse(value: unknown, id: string): AppointmentStatusDetail {
  const v = value as AppointmentStatusDetail;
  if (
    !v ||
    !v.appointment ||
    (v.service_id !== undefined && !isID(v.service_id)) ||
    (v.schedule_editable !== undefined && typeof v.schedule_editable !== "boolean") ||
    (v.has_linked_sales !== undefined && typeof v.has_linked_sales !== "boolean") ||
    (v.has_service_items !== undefined && typeof v.has_service_items !== "boolean") ||
    (v.completion_mode !== undefined && !["automatic", "manual"].includes(v.completion_mode)) ||
    !Array.isArray(v.history) ||
    v.history.length > 100 ||
    typeof v.history_truncated !== "boolean" ||
    typeof v.replayed !== "boolean"
  )
    invalid();
  const appointment = parseAdminAppointment(v.appointment);
  if (
    appointment.id !== id ||
    !hasAppointmentMetadata(appointment) ||
    !integer(v.result_version, 1, appointment.version)
  )
    invalid();
  let previous = appointment.version + 1;
  const statuses = ["scheduled", "confirmed", "completed", "no_show", "cancelled"];
  for (const e of v.history) {
    if (
      !e ||
      !integer(e.version, 2, appointment.version) ||
      e.version >= previous ||
      !statuses.includes(e.previous_status) ||
      !statuses.includes(e.status) ||
      !["public", "staff", "automatic"].includes(e.source) ||
      (e.source === "staff" ? !isID(e.actor_id) : e.actor_id !== null) ||
      typeof e.reason !== "string" ||
      !e.reason.trim() ||
      !instant(e.occurred_at)
    )
      invalid();
    previous = e.version;
  }
  return { ...v, appointment };
}
export async function getAppointmentStatus(scope: ShopRequest, id: string, signal?: AbortSignal) {
  return parse(
    await requestJSON(path(scope, id), {
      authenticated: true,
      expectedUserID: scope.userID,
      signal,
    }),
    id,
  );
}
export async function changeAppointmentStatus(
  scope: ShopRequest,
  id: string,
  body: AppointmentStatusInput,
  key: string,
  signal?: AbortSignal,
) {
  const out = parse(
    await requestJSON(path(scope, id) + "/status", {
      method: "POST",
      body,
      idempotencyKey: key,
      authenticated: true,
      expectedUserID: scope.userID,
      signal,
    }),
    id,
  );
  if (out.result_version !== body.expected_version + 1) invalid();
  return out;
}

export async function adjustAppointmentPrice(
  scope: ShopRequest,
  id: string,
  priceCents: number,
  expectedVersion: number,
  signal?: AbortSignal,
) {
  const out = parse(
    await requestJSON(path(scope, id) + "/price", {
      method: "PUT",
      body: { service_price_cents: priceCents, expected_price_version: expectedVersion },
      authenticated: true,
      expectedUserID: scope.userID,
      signal,
    }),
    id,
  );
  if (
    out.appointment.service_price_cents !== priceCents ||
    out.appointment.price_version === undefined
  )
    invalid();
  return out;
}

export type AppointmentScheduleSelection = { service_id: string; professional_id: string };
export async function appointmentScheduleAvailability(
  scope: ShopRequest,
  id: string,
  selection: AppointmentScheduleSelection,
  date: string,
  signal: AbortSignal,
) {
  return parseAvailability(
    await requestJSON(
      path(scope, id) + "/schedule/availability?" + new URLSearchParams({ ...selection, date }),
      {
        authenticated: true,
        expectedUserID: scope.userID,
        signal,
      },
    ),
  );
}

export async function saveAppointmentSchedule(
  scope: ShopRequest,
  id: string,
  body: AppointmentScheduleSelection & { starts_at: string; expected_version: number },
  signal: AbortSignal,
) {
  const result = parse(
    await requestJSON(path(scope, id) + "/schedule", {
      method: "PUT",
      body,
      authenticated: true,
      expectedUserID: scope.userID,
      signal,
    }),
    id,
  );
  if (
    result.service_id !== body.service_id ||
    result.appointment.professional_id !== body.professional_id ||
    Date.parse(result.appointment.starts_at) !== Date.parse(body.starts_at)
  )
    invalid();
  return result;
}
