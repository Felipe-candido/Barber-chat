import { test, expect, type Page } from "@playwright/test";
import { installSupabaseSession, mockAdminAccess, otherShop, testShop } from "./supabase-fixture";
import {
  parseSubscriptionCheckout,
  parseSubscriptionOffer,
} from "../src/lib/api/subscription-checkout";

const path = `/admin/${testShop.slug}/configuracoes`;
const base = `http://127.0.0.1:8080/api/v1/admin/shops/${testShop.slug}`;
const offer = {
  shop_id: testShop.shop_id,
  offer_id: "a".repeat(64),
  plan_key: "standard_monthly",
  amount_cents: 9900,
  currency: "BRL",
  interval: "month",
  interval_count: 1,
  livemode: false,
  recovering: false,
  trial_days: 0,
};
const stripePage = (page: Page) =>
  page
    .context()
    .route("https://checkout.stripe.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Stripe</title>" }),
    );
const checkout = () => ({
  attempt_id: "55555555-5555-4555-8555-555555555555",
  intent: "publish",
  url: "https://checkout.stripe.com/c/pay/cs_test_example#test",
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  livemode: false,
});

test("real billing responses retain their environment without accepting an unknown mode", () => {
  expect(parseSubscriptionOffer({ ...offer, livemode: true }, testShop.shop_id).livemode).toBe(
    true,
  );
  expect(
    parseSubscriptionCheckout({
      ...checkout(),
      livemode: true,
      url: "https://checkout.stripe.com/c/pay/cs_live_example",
    }).livemode,
  ).toBe(true);
});
function commercial(paid = false) {
  return {
    shop_id: testShop.shop_id,
    slug: testShop.slug,
    publication_managed: true,
    publication_requested: false,
    public_booking_enabled: false,
    can_publish: paid,
    blockers: paid ? [] : ["subscription_required"],
    readiness: { address: true, service: true, professional: true, schedule: true },
    subscription: {
      status: paid ? "active" : "none",
      plan_key: paid ? "standard_monthly" : "",
      operation_allowed: paid,
      reason: paid ? "subscribed" : "subscription_required",
      coverage_until: paid ? new Date(Date.now() + 86_400_000).toISOString() : null,
      cancel_at_period_end: false,
    },
  };
}
const dialog = (page: Page) => page.getByRole("dialog", { name: "Assinatura mensal da barbearia" });
const start = (page: Page) =>
  page.getByRole("button", { name: "Prosseguir para a assinatura", exact: true });
const prepare = (page: Page) =>
  dialog(page).getByRole("button", { name: "Abrir pagamento", exact: true });
async function setup(page: Page) {
  const session = await installSupabaseSession(page);
  await mockAdminAccess(page, [testShop, otherShop]);
  await page.route(base + "/settings", (route) =>
    route.fulfill({
      json: {
        ...testShop,
        timezone: "America/Sao_Paulo",
        phone: "",
        description: "",
        version: 1,
        address: {
          postal_code: "01310100",
          street: "Avenida Paulista",
          number: "100",
          complement: "",
          district: "Bela Vista",
          city: "São Paulo",
          state: "SP",
        },
      },
    }),
  );
  await page.route(base + "/commercial-status", (route) => route.fulfill({ json: commercial() }));
  return session;
}

test("trial conversion requires a successful live checkout return and verified trial coverage", async ({
  page,
}) => {
  await setup(page);
  await stripePage(page);
  await page
    .context()
    .route(/^https:\/\/(www\.googletagmanager\.com|connect\.facebook\.net)\//, (route) =>
      route.fulfill({ contentType: "text/javascript", body: "" }),
    );
  await page.addInitScript(() => localStorage.setItem("nr-consent", "granted"));
  await page.route(base + "/billing/offer", (route) =>
    route.fulfill({ json: { ...offer, livemode: true, trial_days: 7 } }),
  );
  await page.route(base + "/billing/checkout", (route) =>
    route.fulfill({
      json: {
        ...checkout(),
        livemode: true,
        url: "https://checkout.stripe.com/c/pay/cs_live_example",
      },
    }),
  );
  const status = (reason: "subscribed" | "trial") => ({
    ...commercial(true),
    subscription: { ...commercial(true).subscription, reason },
  });
  let current: ReturnType<typeof commercial> = status("trial");
  await page.route(base + "/commercial-status", (route) => route.fulfill({ json: current }));
  const trials = () =>
    page.evaluate(() => {
      const w = window as Window & {
        dataLayer?: ArrayLike<unknown>[];
        fbq?: { queue: unknown[][] };
      };
      const calls = (w.dataLayer ?? []).map((entry) => Array.from(entry));
      return {
        ga: calls.filter((call) => call[1] === "start_trial").map((call) => call[2]),
        ads: calls.filter((call) => call[1] === "conversion").map((call) => call[2]),
        pixel: (w.fbq?.queue ?? []).filter((call) => call[1] === "StartTrial"),
      };
    });
  const none = { ga: [], ads: [], pixel: [] };
  await page.goto(path + "?checkout=returned");
  await expect(page.getByText("Teste grátis", { exact: true })).toBeVisible();
  expect(await trials()).toEqual(none);

  current = commercial();
  await page.goto(path);
  await start(page).click();
  const popup = page.waitForEvent("popup");
  await prepare(page).click();
  await expect(await popup).toHaveURL(/checkout\.stripe\.com/);

  current = status("trial");
  await page.goto(path + "?checkout=canceled");
  await expect(page.getByText("Teste grátis", { exact: true })).toBeVisible();
  expect(await trials()).toEqual(none);
  current = status("subscribed");
  await page.goto(path + "?checkout=returned");
  await expect(page.getByText("Assinatura confirmada", { exact: true })).toBeVisible();
  expect(await trials()).toEqual(none);

  current = commercial();
  await page.reload();
  await expect(page.getByText("Sem assinatura confirmada", { exact: true })).toBeVisible();
  expect(await trials()).toEqual(none);
  current = status("trial");
  await page.getByRole("button", { name: "Atualizar situação" }).click();
  await expect.poll(async () => (await trials()).ads.length).toBe(1);
  const conversion = await trials();
  expect(conversion.ga).toEqual([expect.objectContaining({ value: 99, currency: "BRL" })]);
  expect(conversion.ads).toEqual([
    expect.objectContaining({
      send_to: "AW-123456789/trialLabel1",
      value: 99,
      currency: "BRL",
      transaction_id: expect.stringMatching(/^[a-f0-9]{32}$/),
    }),
  ]);
  expect(conversion.pixel).toEqual([
    [
      "track",
      "StartTrial",
      expect.objectContaining({ value: 99, currency: "BRL" }),
      { eventID: (conversion.ads[0] as { transaction_id: string }).transaction_id },
    ],
  ]);
  await page.reload();
  await expect(page.getByText("Teste grátis", { exact: true })).toBeVisible();
  expect(await trials()).toEqual(none);
});

test("price and hosted URL parsers reject incompatible, expired and cross-tenant responses", () => {
  expect(parseSubscriptionOffer(offer, testShop.shop_id)).toEqual(offer);
  for (const invalid of [
    null,
    {},
    { ...offer, shop_id: otherShop.shop_id },
    { ...offer, livemode: "live" },
    { ...offer, currency: "USD" },
    { ...offer, interval: "year" },
    { ...offer, interval_count: 2 },
    { ...offer, amount_cents: 0 },
    { ...offer, amount_cents: 1.5 },
    { ...offer, amount_cents: Number.MAX_SAFE_INTEGER + 1 },
    { ...offer, offer_id: "fake" },
    { ...offer, trial_days: -1 },
    { ...offer, trial_days: 1.5 },
    { ...offer, trial_days: "7" },
    { ...offer, trial_days: 731 },
  ])
    expect(() => parseSubscriptionOffer(invalid, testShop.shop_id)).toThrow();
  expect(parseSubscriptionCheckout(checkout()).url).toContain("https://checkout.stripe.com/c/");
  const current = "https://checkout.stripe.com/g/pay/cs_test_example#test";
  expect(parseSubscriptionCheckout({ ...checkout(), url: current }).url).toBe(current);
  for (const invalid of [
    null,
    { ...checkout(), livemode: "live" },
    { ...checkout(), expires_at: new Date().toISOString() },
    { ...checkout(), attempt_id: "00000000-0000-0000-0000-000000000000" },
    ...[
      "javascript:alert(1)",
      "http://checkout.stripe.com/c/pay/fake",
      "https://checkout.stripe.com.evil.test/c/pay/fake",
      "https://user:secret@checkout.stripe.com/c/pay/fake",
      "https://checkout.stripe.com:444/c/pay/fake",
      "https://checkout.stripe.com/x/pay/fake",
    ].map((url) => ({ ...checkout(), url })),
  ])
    expect(() => parseSubscriptionCheckout(invalid)).toThrow();
});

test("owner reviews server price before a single authenticated POST, then checks payment without publishing", async ({
  page,
}) => {
  const session = await setup(page);
  let paid = false,
    reads = 0,
    publications = 0;
  const writes: unknown[] = [];
  await page.route(base + "/commercial-status", (route) =>
    route.fulfill({ json: commercial(paid) }),
  );
  await page.route(base + "/publication", (route) => {
    publications++;
    return route.abort();
  });
  await page.route(base + "/billing/offer", (route) => {
    reads++;
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers().authorization).toBe("Bearer " + session.accessToken);
    return route.fulfill({ json: offer });
  });
  await page.route(base + "/billing/checkout", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer " + session.accessToken);
    writes.push(route.request().postDataJSON());
    await route.fulfill({ json: checkout() });
  });
  await page.goto(path);
  expect(reads).toBe(0);
  await start(page).click();
  await expect(dialog(page)).toContainText("R$ 99,00");
  await expect(dialog(page)).toContainText("por mês, por barbearia");
  await expect(dialog(page)).toContainText("Não use cartão real");
  expect(writes).toEqual([]);
  await stripePage(page);
  const payment = page.waitForEvent("popup");
  await prepare(page).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(await payment).toHaveURL(checkout().url);
  expect(page.context().pages()).toHaveLength(2);
  await expect(dialog(page)).toContainText("Conclua o pagamento na outra aba");
  await expect(prepare(page)).toHaveCount(0);
  expect(writes).toEqual([{ intent: "publish", offer_id: offer.offer_id }]);
  paid = true;
  await dialog(page).getByRole("button", { name: "Conferir assinatura", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publicar barbearia", exact: true })).toBeEnabled();
  await expect(start(page)).toHaveCount(0);
  expect(publications).toBe(0);
});

test("trial offers are parsed and older APIs without the field mean no trial", () => {
  expect(parseSubscriptionOffer({ ...offer, trial_days: 7 }, testShop.shop_id).trial_days).toBe(7);
  const { trial_days: _omitted, ...legacy } = offer;
  expect(parseSubscriptionOffer(legacy, testShop.shop_id).trial_days).toBe(0);
});

test("trial offer explains free days and the charge after them", async ({ page }) => {
  await setup(page);
  await page.route(base + "/billing/offer", (route) =>
    route.fulfill({ json: { ...offer, amount_cents: 3990, trial_days: 7 } }),
  );
  await page.goto(path);
  await start(page).click();
  await expect(dialog(page)).toContainText("7 dias grátis");
  await expect(dialog(page)).toContainText("depois R$ 39,90");
  await expect(dialog(page)).toContainText("nada é cobrado hoje");
  await expect(dialog(page)).not.toContainText("não inclui período grátis");
});

test("changed offer requires a new GET and explicit confirmation, without automatic POST", async ({
  page,
}) => {
  await setup(page);
  let reads = 0,
    writes = 0;
  await page.route(base + "/billing/offer", (route) => {
    reads++;
    return route.fulfill({
      json: {
        ...offer,
        offer_id: (reads === 1 ? "a" : "b").repeat(64),
        amount_cents: reads === 1 ? 9900 : 12900,
      },
    });
  });
  await page.route(base + "/billing/checkout", (route) => {
    writes++;
    if (writes === 1)
      return route.fulfill({ status: 409, json: { error: { code: "checkout_offer_changed" } } });
    expect(route.request().postDataJSON()).toEqual({ intent: "publish", offer_id: "b".repeat(64) });
    return route.fulfill({ json: checkout() });
  });
  await page.goto(path);
  await start(page).click();
  await prepare(page).click();
  await expect(dialog(page)).toContainText("condições");
  await dialog(page).getByRole("button", { name: "Consultar condições novamente" }).click();
  await expect(dialog(page)).toContainText("R$ 129,00");
  expect(writes).toBe(1);
  await stripePage(page);
  const payment = page.waitForEvent("popup");
  await prepare(page).click();
  await expect(await payment).toHaveURL(checkout().url);
  expect(writes).toBe(2);
});

test("lost response recovers frozen conditions only after explicit retry", async ({ page }) => {
  await setup(page);
  let writes = 0;
  await page.route(base + "/billing/offer", (route) =>
    route.fulfill({ json: { ...offer, recovering: writes > 0 } }),
  );
  await page.route(base + "/billing/checkout", (route) => {
    writes++;
    return writes === 1 ? route.abort("failed") : route.fulfill({ json: checkout() });
  });
  await page.goto(path);
  await start(page).click();
  await prepare(page).click();
  await expect(dialog(page)).toContainText("Você pode já ter começado a assinatura");
  await dialog(page).getByRole("button", { name: "Consultar condições novamente" }).click();
  await expect(dialog(page)).toContainText("Confira os dados abaixo");
  expect(writes).toBe(1);
  await stripePage(page);
  const payment = page.waitForEvent("popup");
  await prepare(page).click();
  await expect(await payment).toHaveURL(checkout().url);
  expect(writes).toBe(2);
});

test("dirty settings block Checkout; disabled billing and malicious URLs cannot expose a payment link", async ({
  page,
}) => {
  await setup(page);
  let reads = 0,
    configured = false;
  await page.route(base + "/billing/offer", (route) => {
    reads++;
    return configured
      ? route.fulfill({ json: offer })
      : route.fulfill({ status: 503, json: { error: { code: "billing_not_configured" } } });
  });
  await page.route(base + "/billing/checkout", (route) =>
    route.fulfill({ json: { ...checkout(), url: "https://evil.test/pay" } }),
  );
  await page.goto(path);
  await expect(start(page)).toBeEnabled();
  await page.getByRole("tab", { name: /^Barbearia\b/ }).click();
  await page.getByLabel("Nome da barbearia", { exact: true }).fill("Rascunho mantido");
  await page.getByRole("tab", { name: "Assinatura", exact: true }).click();
  await expect(start(page)).toBeDisabled();
  expect(reads).toBe(0);
  await page.getByRole("tab", { name: /^Barbearia\b/ }).click();
  await page.getByLabel("Nome da barbearia", { exact: true }).fill(testShop.name);
  await page.getByRole("tab", { name: "Assinatura", exact: true }).click();
  await start(page).click();
  await expect(dialog(page)).toContainText("Não foi possível abrir a assinatura agora");
  await expect(prepare(page)).toHaveCount(0);
  configured = true;
  await dialog(page).getByRole("button", { name: "Consultar condições novamente" }).click();
  await prepare(page).click();
  await expect(dialog(page)).toContainText("preparar o pagamento com segurança");
  await expect(dialog(page).getByRole("link")).toHaveCount(0);
});

test("existing contracts, manual shops and barbers never offer another subscription", async ({
  page,
}) => {
  await setup(page);
  let offerReads = 0;
  await page.route(base + "/billing/offer", (route) => {
    offerReads++;
    return route.abort();
  });
  await page.route(base + "/commercial-status", (route) =>
    route.fulfill({ json: commercial(true) }),
  );
  await page.goto(path);
  await expect(page.getByRole("button", { name: "Publicar barbearia", exact: true })).toBeEnabled();
  await expect(start(page)).toHaveCount(0);
  await page.unroute(base + "/commercial-status");
  await page.reload();
  await expect(
    page.getByText("Sua barbearia já tem acesso liberado", { exact: false }),
  ).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.route(base + "/access", (route) =>
    route.fulfill({
      json: { role: "barber", professional_id: "55555555-5555-4555-8555-555555555555" },
    }),
  );
  await page.reload();
  await expect(
    page.getByText("Somente o proprietário pode consultar", { exact: false }),
  ).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  expect(offerReads).toBe(0);
});

test("Checkout review fits mobile, desktop and enlarged text with keyboard access", async ({
  page,
}) => {
  await setup(page);
  await page.route(base + "/billing/offer", (route) => route.fulfill({ json: offer }));
  await page.goto(path);
  await start(page).click();
  await expect(prepare(page)).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(dialog(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `test-results/subscription-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "200%", "important"),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});
