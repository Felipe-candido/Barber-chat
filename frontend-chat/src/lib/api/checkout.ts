import { ApiError, requestJSON } from "./client";
import { shopPathSegment } from "./config";
import { isID } from "./identity";
import { integer, type ShopRequest } from "./products";

export type Transfer = {
  method: "pix" | "card" | "cash";
  cents: number;
  refund?: boolean;
  reason?: string;
};
export type CheckoutProduct = {
  product_id: string;
  quantity: number;
  expected_unit_price_cents: number;
  expected_product_version: number;
};
export type CheckoutInput = {
  appointment_version: number;
  price_version: number;
  revision: number;
  products_cents: number;
  discount_cents: number;
  tip_cents: number;
  close: boolean;
  products: CheckoutProduct[];
  transfers: Transfer[];
};
export type CheckoutSale = {
  id: string;
  status: "recorded" | "cancelled";
  total_cents: number;
  items: { name: string; quantity: number; total_cents: number }[];
};
export type Checkout = Pick<
  CheckoutInput,
  "appointment_version" | "price_version" | "revision" | "products_cents" | "tip_cents"
> & {
  status: string;
  service: string;
  original_cents: number;
  service_cents: number;
  received_cents: number;
  total_cents: number;
  balance_cents: number;
  sales: CheckoutSale[];
  entries: { revision: number; transfers: Transfer[]; created_at: string }[];
};

function validTransfer(value: unknown): value is Transfer {
  const item = value as Transfer;
  return (
    !!item &&
    ["pix", "cash", "card"].includes(item.method) &&
    integer(item.cents, 1) &&
    (item.refund === true
      ? typeof item.reason === "string" && !!item.reason.trim()
      : item.refund === undefined || item.refund === false)
  );
}
export function isCheckoutInput(value: unknown): value is CheckoutInput {
  const x = value as CheckoutInput;
  return (
    !!x &&
    integer(x.appointment_version, 1) &&
    integer(x.price_version) &&
    integer(x.revision) &&
    integer(x.products_cents) &&
    integer(x.discount_cents) &&
    integer(x.tip_cents) &&
    typeof x.close === "boolean" &&
    Array.isArray(x.transfers) &&
    x.transfers.length <= 12 &&
    x.transfers.every(validTransfer) &&
    Array.isArray(x.products) &&
    x.products.length <= 25 &&
    x.products.every(
      (p) =>
        isID(p?.product_id) &&
        integer(p.quantity, 1) &&
        integer(p.expected_unit_price_cents, 1) &&
        integer(p.expected_product_version, 1),
    )
  );
}
function parse(value: unknown): Checkout {
  const x = value as Checkout;
  if (
    !x ||
    typeof x.service !== "string" ||
    !["scheduled", "confirmed", "completed", "cancelled", "no_show"].includes(x.status) ||
    !integer(x.appointment_version, 1) ||
    ![
      x.price_version,
      x.revision,
      x.original_cents,
      x.service_cents,
      x.products_cents,
      x.tip_cents,
      x.received_cents,
      x.total_cents,
    ].every((v) => integer(v)) ||
    !Number.isSafeInteger(x.balance_cents) ||
    x.balance_cents !== x.total_cents - x.received_cents ||
    !Array.isArray(x.sales) ||
    !x.sales.every(
      (s) =>
        isID(s?.id) &&
        ["recorded", "cancelled"].includes(s.status) &&
        integer(s.total_cents) &&
        Array.isArray(s.items) &&
        s.items.every(
          (i) => typeof i?.name === "string" && integer(i.quantity, 1) && integer(i.total_cents, 1),
        ),
    ) ||
    !Array.isArray(x.entries) ||
    !x.entries.every(
      (e) =>
        integer(e?.revision, 1) &&
        typeof e.created_at === "string" &&
        Array.isArray(e.transfers) &&
        e.transfers.every(validTransfer),
    )
  )
    throw new ApiError("invalid_response", "Não foi possível conferir a comanda.");
  return x;
}
function checkoutPath(scope: ShopRequest, id: string) {
  return (
    "/api/v1/admin/shops/" +
    shopPathSegment(scope.slug) +
    "/appointments/" +
    encodeURIComponent(id) +
    "/checkout"
  );
}
export async function getCheckout(scope: ShopRequest, id: string, signal?: AbortSignal) {
  return parse(
    await requestJSON(checkoutPath(scope, id), {
      authenticated: true,
      expectedUserID: scope.userID,
      signal,
    }),
  );
}
export async function saveCheckout(
  scope: ShopRequest,
  id: string,
  body: CheckoutInput,
  key: string,
  signal?: AbortSignal,
) {
  return parse(
    await requestJSON(checkoutPath(scope, id), {
      authenticated: true,
      expectedUserID: scope.userID,
      method: "POST",
      body,
      idempotencyKey: key,
      signal,
    }),
  );
}
