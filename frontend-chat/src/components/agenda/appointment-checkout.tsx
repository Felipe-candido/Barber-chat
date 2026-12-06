"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getCheckout,
  isCheckoutInput,
  saveCheckout,
  type Checkout,
  type Transfer,
} from "@/lib/api/checkout";
import { errorMessage } from "@/lib/api/client";
import { priceCents, listProducts, quantity, type Product } from "@/lib/api/products";
import { money } from "@/lib/model";
import { useCommerceCommand } from "@/hooks/use-commerce-command";
import { useCommercePage } from "@/hooks/use-commerce-page";
import { useCommerceScope, CommandFeedback, commerceTime } from "../commerce/shared";
import { SaleDetails } from "../commerce/sale-details";
import { Alert, Button, SelectField, TextField } from "../ui";
import styles from "../commerce/commerce.module.css";

export function LinkedSales({
  sales,
  timezone,
  onUpdated,
}: {
  sales: Checkout["sales"];
  timezone: string;
  onUpdated: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  if (!sales.length) return null;
  return (
    <section className={styles.panel}>
      <h3>Vendas vinculadas</h3>
      <ul className={styles.history}>
        {sales.map((sale, index) => (
          <li key={sale.id}>
            <strong>
              Venda {index + 1} · {money(sale.total_cents)}
              {sale.status === "cancelled" && " · Anulada"}
            </strong>
            <Button variant="quiet" onClick={() => setSelected(sale.id)}>
              Ver venda {index + 1}
            </Button>
          </li>
        ))}
      </ul>
      {selected && (
        <SaleDetails
          id={selected}
          timezone={timezone}
          onClose={() => setSelected(null)}
          onUpdated={onUpdated}
        />
      )}
    </section>
  );
}
const methods = { pix: "Pix", card: "Cartão", cash: "Dinheiro" } as const;
type TransferDraft = { id: number; method: Transfer["method"]; amount: string };
type BasketLine = { product: Product; amount: string };
function cents(value: string) {
  try {
    return priceCents(value, 0);
  } catch {
    return null;
  }
}
function units(value: string) {
  try {
    return quantity(value, 1);
  } catch {
    return null;
  }
}

export function AppointmentCheckout({
  id,
  timezone,
  onClose,
  onSaved,
  onBusyChange,
}: {
  id: string;
  timezone: string;
  onClose: () => void;
  onSaved: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const scope = useCommerceScope();
  const [data, setData] = useState<Checkout | null>(null);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [discount, setDiscount] = useState("");
  const [tip, setTip] = useState("");
  const [refund, setRefund] = useState(false);
  const [reason, setReason] = useState("");
  const [transfers, setTransfers] = useState<TransferDraft[]>([]);
  const [nextTransfer, setNextTransfer] = useState(1);
  const [search, setSearch] = useState("");
  const [showProducts, setShowProducts] = useState(false);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [receipt, setReceipt] = useState(false);
  const loadProducts = useCallback(
    (cursor: string | undefined, signal: AbortSignal) =>
      showProducts
        ? listProducts(scope, { search, cursor }, signal)
        : Promise.resolve({ items: [], next_cursor: null }),
    [scope, search, showProducts],
  );
  const catalog = useCommercePage(loadProducts);
  const command = useCommerceCommand(
    scope,
    "appointment:checkout:" + id,
    isCheckoutInput,
    (body, key, signal) => saveCheckout(scope, id, body, key, signal),
  );
  useEffect(() => {
    onBusyChange(command.busy);
    return () => onBusyChange(false);
  }, [command.busy, onBusyChange]);
  useEffect(() => {
    const c = new AbortController();
    setError("");
    void getCheckout(scope, id, c.signal)
      .then((out) => {
        if (!c.signal.aborted) {
          setData(out);
          setTip(out.tip_cents ? (out.tip_cents / 100).toFixed(2).replace(".", ",") : "");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorMessage(e));
      });
    return () => c.abort();
  }, [scope, id, revision]);

  const productCents = basket.reduce(
    (sum, line) => sum + (units(line.amount) ?? 0) * line.product.price_cents,
    0,
  );
  const discountCents = discount.trim() ? cents(discount) : 0;
  const tipCents = tip.trim() ? cents(tip) : 0;
  const total = data
    ? data.service_cents +
      data.products_cents +
      productCents -
      (discountCents ?? 0) +
      (tipCents ?? 0)
    : 0;
  const transactionCents = transfers.reduce((sum, l) => sum + (cents(l.amount) ?? 0), 0);
  const balance =
    total - (data?.received_cents ?? 0) + (refund ? transactionCents : -transactionCents);
  function addTransfer(amount = "") {
    setTransfers([...transfers, { id: nextTransfer, amount, method: "pix" }]);
    setNextTransfer(nextTransfer + 1);
  }
  function toggleRefund(next: boolean) {
    setRefund(next);
    setDiscount("");
    setBasket([]);
    setTransfers([]);
    setReason("");
  }
  async function submit(close: boolean, retry = false) {
    if (!data || command.busy) return;
    let body = command.attempt ?? undefined;
    if (!retry) {
      if (
        discountCents === null ||
        tipCents === null ||
        discountCents > data.service_cents ||
        !Number.isSafeInteger(total) ||
        transfers.some((l) => !cents(l.amount)) ||
        (!refund && transfers.length > 0 && balance < 0) ||
        (refund && (!reason.trim() || !transfers.length)) ||
        basket.some((l) => !units(l.amount) || Number(l.amount) > l.product.quantity_on_hand)
      ) {
        setError("Confira o desconto, as quantidades e os valores registrados.");
        return;
      }
      body = {
        appointment_version: data.appointment_version,
        price_version: data.price_version,
        revision: data.revision,
        products_cents: data.products_cents,
        discount_cents: discountCents,
        tip_cents: tipCents,
        close,
        products: basket.map((l) => ({
          product_id: l.product.id,
          quantity: Number(l.amount),
          expected_product_version: l.product.version,
          expected_unit_price_cents: l.product.price_cents,
        })),
        transfers: transfers.map((l) => ({
          method: l.method,
          cents: cents(l.amount)!,
          ...(refund ? { refund: true, reason: reason.trim() } : {}),
        })),
      };
    }
    if (!body) return;
    const out = await command.submit(body);
    if (out) {
      setData(out);
      setTip(out.tip_cents ? (out.tip_cents / 100).toFixed(2).replace(".", ",") : "");
      setDiscount("");
      setBasket([]);
      setTransfers([]);
      setReceipt(true);
      setError("");
      onSaved();
    }
  }
  const restricted = data?.status === "cancelled" || data?.status === "no_show";
  return (
    <div className={styles.stack}>
      <div className={styles.actions}>
        <Button variant="quiet" disabled={command.busy} onClick={onClose}>
          Voltar ao atendimento
        </Button>
        <Button
          variant="quiet"
          disabled={command.busy}
          onClick={() => {
            setBasket([]);
            setDiscount("");
            refresh((v) => v + 1);
          }}
        >
          Conferir comanda
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <CommandFeedback command={command} onRetry={() => void submit(false, true)} />
      {!data && !error && <p role="status">Carregando comanda…</p>}
      {data && (
        <>
          {receipt && <Alert tone="success">Comanda atualizada.</Alert>}
          <section className={styles.panel}>
            <h3>Comanda</h3>
            <dl className={styles.details}>
              <dt>{data.service}</dt>
              <dd>{money(data.service_cents)}</dd>
              {!restricted && data.service_cents < data.original_cents && (
                <>
                  <dt>Desconto já aplicado</dt>
                  <dd>{money(data.original_cents - data.service_cents)}</dd>
                </>
              )}
              {(discountCents ?? 0) > 0 && (
                <>
                  <dt>Desconto adicional</dt>
                  <dd>{money(discountCents ?? 0)}</dd>
                </>
              )}
              <dt>Produtos registrados</dt>
              <dd>{money(data.products_cents)}</dd>
              {data.sales
                .filter((s) => s.status === "recorded")
                .flatMap((s) =>
                  s.items.map((item, index) => (
                    <div key={s.id + "-" + index} className={styles.detailLine}>
                      <dt>
                        {item.quantity} × {item.name}
                      </dt>
                      <dd>{money(item.total_cents)}</dd>
                    </div>
                  )),
                )}
              {productCents > 0 && (
                <>
                  <dt>Produtos a registrar</dt>
                  <dd>{money(productCents)}</dd>
                </>
              )}
              {(tipCents ?? 0) > 0 && (
                <>
                  <dt>Gorjeta</dt>
                  <dd>{money(tipCents ?? 0)}</dd>
                </>
              )}
              <dt>Total</dt>
              <dd>
                <strong>{money(total)}</strong>
              </dd>
              <dt>Recebido</dt>
              <dd>{money(data.received_cents)}</dd>
              <dt>{balance < 0 ? "Crédito a devolver" : "Saldo pendente"}</dt>
              <dd>{money(Math.abs(balance))}</dd>
            </dl>
          </section>
          {!restricted && !refund && (
            <fieldset className={styles.fields} disabled={command.locked}>
              <TextField
                label="Desconto adicional (R$)"
                inputMode="decimal"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
              <TextField
                label="Gorjeta (R$)"
                inputMode="decimal"
                value={tip}
                onChange={(e) => setTip(e.target.value)}
              />
              <Button variant="secondary" onClick={() => setShowProducts((v) => !v)}>
                {showProducts ? "Ocultar catálogo" : "Adicionar produtos"}
              </Button>
              {showProducts && (
                <div className={styles.stack}>
                  <TextField
                    label="Buscar produto"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {catalog.error && <Alert tone="error">{catalog.error}</Alert>}
                  {catalog.loading && <p role="status">Buscando produtos…</p>}
                  {catalog.items.map((p) => (
                    <Button
                      key={p.id}
                      variant="quiet"
                      disabled={p.quantity_on_hand < 1 || basket.some((l) => l.product.id === p.id)}
                      onClick={() => setBasket([...basket, { product: p, amount: "1" }])}
                    >
                      {p.name} · {money(p.price_cents)} · {p.quantity_on_hand} em estoque
                    </Button>
                  ))}
                  {catalog.next && (
                    <Button variant="secondary" onClick={catalog.more}>
                      Carregar mais produtos
                    </Button>
                  )}
                </div>
              )}
              {basket.map((line) => (
                <div key={line.product.id} className={styles.actions}>
                  <TextField
                    label={"Quantidade de " + line.product.name}
                    type="number"
                    min={1}
                    max={line.product.quantity_on_hand}
                    value={line.amount}
                    onChange={(e) =>
                      setBasket(
                        basket.map((l) =>
                          l.product.id === line.product.id ? { ...l, amount: e.target.value } : l,
                        ),
                      )
                    }
                  />
                  <Button
                    variant="quiet"
                    onClick={() =>
                      setBasket(basket.filter((l) => l.product.id !== line.product.id))
                    }
                  >
                    Remover {line.product.name}
                  </Button>
                </div>
              ))}
            </fieldset>
          )}
          <fieldset className={styles.fields} disabled={command.locked}>
            <legend>{refund ? "Devolução" : "Recebimento"}</legend>
            {data.received_cents > 0 && (
              <Button variant="quiet" onClick={() => toggleRefund(!refund)}>
                {refund ? "Voltar para recebimento" : "Registrar devolução"}
              </Button>
            )}
            {!refund && !restricted && balance > 0 && transfers.length === 0 && (
              <Button
                variant="secondary"
                onClick={() => addTransfer((balance / 100).toFixed(2).replace(".", ","))}
              >
                Receber saldo
              </Button>
            )}
            {(refund || !restricted) && transfers.length < 12 && (
              <Button variant="quiet" onClick={() => addTransfer()}>
                {refund ? "Adicionar valor a devolver" : "Adicionar forma de pagamento"}
              </Button>
            )}
            {transfers.map((line, index) => (
              <div key={line.id} className={styles.actions}>
                <SelectField
                  label={"Forma " + (index + 1)}
                  value={line.method}
                  onChange={(e) =>
                    setTransfers(
                      transfers.map((t) =>
                        t.id === line.id
                          ? { ...t, method: e.target.value as Transfer["method"] }
                          : t,
                      ),
                    )
                  }
                >
                  {Object.entries(methods).map(([v, label]) => (
                    <option value={v} key={v}>
                      {label}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label={"Valor " + (index + 1) + " (R$)"}
                  value={line.amount}
                  inputMode="decimal"
                  onChange={(e) =>
                    setTransfers(
                      transfers.map((t) =>
                        t.id === line.id ? { ...t, amount: e.target.value } : t,
                      ),
                    )
                  }
                />
                <Button
                  variant="quiet"
                  onClick={() => setTransfers(transfers.filter((t) => t.id !== line.id))}
                >
                  Remover valor {index + 1}
                </Button>
              </div>
            ))}
            {refund && (
              <TextField
                label="Motivo da devolução"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </fieldset>
          <div className={styles.actions}>
            {!restricted && !refund && data.status !== "completed" && (
              <Button disabled={command.locked} onClick={() => void submit(true)}>
                Concluir atendimento
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={command.locked || (restricted && !refund) || (refund && !transfers.length)}
              onClick={() => void submit(false)}
            >
              {refund ? "Confirmar devolução" : "Salvar comanda"}
            </Button>
          </div>
          <LinkedSales
            sales={data.sales}
            timezone={timezone}
            onUpdated={() => refresh((v) => v + 1)}
          />
          {data.entries.some((e) => e.transfers.length > 0) && (
            <details className={styles.panel}>
              <summary>Histórico de recebimentos</summary>
              <ul className={styles.history}>
                {data.entries
                  .filter((e) => e.transfers.length)
                  .map((e) => (
                    <li key={e.revision}>
                      {commerceTime(e.created_at, timezone)}
                      <ul>
                        {e.transfers.map((l, i) => (
                          <li key={i}>
                            {l.refund ? "Devolução" : "Recebido"} · {methods[l.method]} ·{" "}
                            {money(l.cents)}
                            {l.reason && " · " + l.reason}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
