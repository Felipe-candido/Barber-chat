import { ApiError, requestJSON } from "./client";
import { shopPathSegment } from "./config";
import { isID } from "./identity";
import { instant, integer, type ShopRequest } from "./products";

export type Announcement = {
  id: string;
  body: string;
  state: "sending" | "completed" | "canceled";
  created_at: string;
  finished_at: string | null;
  total: number;
  sent: number;
  failed: number;
  pending: number;
  canceled: number;
};
export type AnnouncementOverview = {
  available: boolean;
  connected: boolean;
  max_recipients: number;
  daily_limit: number;
  max_body_length: number;
  variables: string[];
  announcements: Announcement[];
};
export type AnnouncementInput =
  | { body: string; recipients: "all" }
  | { body: string; recipients: "selected"; customer_ids: string[] };

function invalid(): never {
  throw new ApiError(
    "invalid_response",
    "Não foi possível validar os avisos. Atualize a lista antes de enviar outro.",
  );
}
function path(s: ShopRequest) {
  return "/api/v1/admin/shops/" + shopPathSegment(s.slug) + "/whatsapp/announcements";
}
function auth(s: ShopRequest, signal?: AbortSignal) {
  return { authenticated: true, expectedUserID: s.userID, signal };
}
function announcement(v: unknown): Announcement {
  const a = v as Announcement;
  if (
    !a ||
    typeof a !== "object" ||
    !isID(a.id) ||
    typeof a.body !== "string" ||
    !["sending", "completed", "canceled"].includes(a.state) ||
    !instant(a.created_at) ||
    !(a.finished_at === null || instant(a.finished_at)) ||
    ![a.total, a.sent, a.failed, a.pending, a.canceled].every((n) => integer(n, 0, 100000)) ||
    a.sent + a.failed + a.pending + a.canceled !== a.total
  )
    invalid();
  return a;
}
export async function getAnnouncements(
  s: ShopRequest,
  signal?: AbortSignal,
): Promise<AnnouncementOverview> {
  const r = (await requestJSON(path(s), auth(s, signal))) as AnnouncementOverview;
  if (
    !r ||
    typeof r.available !== "boolean" ||
    typeof r.connected !== "boolean" ||
    !integer(r.max_recipients, 1) ||
    !integer(r.daily_limit, 1) ||
    !integer(r.max_body_length, 1) ||
    !Array.isArray(r.variables) ||
    !r.variables.every((v) => typeof v === "string" && /^[a-z_]{1,30}$/.test(v)) ||
    !Array.isArray(r.announcements) ||
    r.announcements.length > 10
  )
    invalid();
  return { ...r, announcements: r.announcements.map(announcement) };
}
export async function createAnnouncement(
  s: ShopRequest,
  input: AnnouncementInput,
  signal?: AbortSignal,
) {
  const r = (await requestJSON(path(s), {
    ...auth(s, signal),
    method: "POST",
    body: input,
  })) as { id: string; recipients: number };
  if (!r || !isID(r.id) || !integer(r.recipients, 1)) invalid();
  return r;
}
export async function cancelAnnouncement(s: ShopRequest, id: string, signal?: AbortSignal) {
  if (!isID(id)) invalid();
  await requestJSON(path(s) + "/" + encodeURIComponent(id) + "/cancel", {
    ...auth(s, signal),
    method: "POST",
    expectedNoContent: true,
  });
}
