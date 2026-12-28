import { test, expect, type Page } from "@playwright/test";
import { createTestSession } from "./supabase-fixture";

// Marketing tags (fake IDs from playwright.config.ts). Google and Meta are
// never reached: their scripts are replaced by empty files and counted.
async function interceptTags(page: Page) {
  const loaded: string[] = [];
  await page.route(/https:\/\/(www\.googletagmanager\.com|connect\.facebook\.net)\/.*/, (route) => {
    loaded.push(new URL(route.request().url()).hostname);
    return route.fulfill({ status: 200, contentType: "text/javascript", body: "" });
  });
  return loaded;
}

const gtagCalls = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((entry) =>
      Array.from(entry),
    ),
  );
const pixelCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { fbq?: { queue: unknown[][] } }).fbq?.queue ?? []);

test.use({ storageState: { cookies: [], origins: [] } });

test("tags wait for consent, then measure page views, clicks and campaigns", async ({ page }) => {
  const loaded = await interceptTags(page);
  await page.goto("/?utm_source=instagram&utm_campaign=lancamento&token=secreto");
  const banner = page.getByRole("region", { name: "Cookies e medição" });
  await expect(banner).toBeVisible();
  await page.getByText("Meu cliente precisa baixar app?").click();
  expect(loaded).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("nr-attribution"))).toBeNull();

  await banner.getByRole("button", { name: "Aceitar" }).click();
  await expect(banner).toBeHidden();
  await expect
    .poll(() => loaded.sort())
    .toEqual(["connect.facebook.net", "www.googletagmanager.com"]);

  const calls = await gtagCalls(page);
  const pageView = calls.find((c) => c[0] === "event" && c[1] === "page_view") as [
    string,
    string,
    Record<string, string>,
  ];
  expect(pageView[2].page_location).toBe(
    "http://127.0.0.1:3100/?utm_source=instagram&utm_campaign=lancamento",
  );
  expect(calls.some((c) => c[0] === "config" && c[1] === "AW-123456789")).toBe(true);
  // The FAQ opened before the choice is sent once consent is given.
  expect(calls.some((c) => c[1] === "faq_open")).toBe(true);
  expect((await pixelCalls(page)).map((c) => c.slice(0, 2).join(":"))).toEqual(
    expect.arrayContaining(["init:1234567890", "track:PageView", "trackCustom:FAQOpen"]),
  );

  await page.locator("#preco").scrollIntoViewIfNeeded();
  await expect
    .poll(async () => (await gtagCalls(page)).some((c) => c[1] === "view_pricing"))
    .toBe(true);

  await page.getByRole("banner").getByRole("link", { name: "Criar conta" }).click();
  await expect(page).toHaveURL("/cadastro");
  const after = await gtagCalls(page);
  const cta = after.find((c) => c[1] === "cta_click") as [string, string, Record<string, string>];
  expect(cta[2]).toMatchObject({ cta: "signup", location: "header", send_to: "G-TEST12345" });
  await expect
    .poll(async () => (await gtagCalls(page)).filter((c) => c[1] === "page_view").length)
    .toBe(2);
  // The campaign is kept for later conversions.
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("nr-attribution") ?? "{}").first),
  ).toEqual({
    utm_source: "instagram",
    utm_campaign: "lancamento",
  });
});

test("refusing keeps every tag out, also after reloading", async ({ page }) => {
  const loaded = await interceptTags(page);
  await page.goto("/?utm_source=recusado&gclid=click-id");
  await page.getByRole("button", { name: "Recusar" }).click();
  await page.getByRole("banner").getByRole("link", { name: "Criar conta" }).click();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Cookies e medição" })).toBeHidden();
  expect(loaded).toEqual([]);
  expect(await gtagCalls(page)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("nr-attribution"))).toBeNull();

  // The footer reopens the choice.
  await page.getByRole("button", { name: "Preferências de cookies" }).click();
  await expect(page.getByRole("region", { name: "Cookies e medição" })).toBeVisible();
});

test("barbershop booking pages never load marketing tags", async ({ page }) => {
  const loaded = await interceptTags(page);
  await page.addInitScript(() => localStorage.setItem("nr-consent", "granted"));
  await page.route("http://127.0.0.1:8080/api/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "not_found" } } }),
  );
  await page.goto("/b/barbearia-centro?utm_source=nao-medir");
  await page.waitForTimeout(800);
  await expect(page.getByRole("region", { name: "Cookies e medição" })).toBeHidden();
  expect(loaded).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("nr-attribution"))).toBeNull();
});

test("revoking and granting again stops and restores measurement across tabs", async ({ page }) => {
  const loaded = await interceptTags(page);
  await page.goto("/?utm_source=teste");
  await page.getByRole("button", { name: "Aceitar" }).click();
  await expect.poll(() => loaded.length).toBe(2);
  const other = await page.context().newPage();
  await interceptTags(other);
  await other.goto("/");
  await other.getByRole("button", { name: "Preferências de cookies" }).click();
  await other.getByRole("button", { name: "Recusar" }).click();
  await expect.poll(() => pixelCalls(page)).toContainEqual(["consent", "revoke"]);
  expect(await page.evaluate(() => localStorage.getItem("nr-attribution"))).toBeNull();
  const faq = page.getByText("Meu cliente precisa baixar app?");
  await faq.click();
  expect((await gtagCalls(page)).filter((event) => event[1] === "faq_open")).toHaveLength(0);
  await faq.click();
  await page.getByRole("button", { name: "Preferências de cookies" }).click();
  await page.getByRole("button", { name: "Aceitar" }).click();
  await expect.poll(() => pixelCalls(page)).toContainEqual(["consent", "grant"]);
  await expect.poll(() => pixelCalls(other)).toContainEqual(["consent", "grant"]);
  expect(await gtagCalls(page)).toContainEqual([
    "consent",
    "update",
    {
      ad_storage: "granted",
      analytics_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
    },
  ]);
  await faq.click();
  await expect
    .poll(async () => (await gtagCalls(page)).filter((event) => event[1] === "faq_open").length)
    .toBe(1);
  expect(loaded).toHaveLength(2);
});

test("the security policy allows only the configured tag origins", async ({ request }) => {
  const csp = (await request.get("/")).headers()["content-security-policy"];
  expect(csp).toContain("https://www.googletagmanager.com");
  expect(csp).toContain("https://connect.facebook.net");
  expect(csp.match(/frame-src[^;]+/)?.[0]).toBe(
    "frame-src https://td.doubleclick.net https://www.googletagmanager.com",
  );
  expect(csp.match(/script-src[^;]+/)?.[0]).not.toMatch(/unsafe-inline|unsafe-eval/);
});

test("cookies page explains the measurement in plain words", async ({ page }) => {
  await page.goto("/cookies");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cookies e medição");
  await expect(page.getByText("Não enviamos nome")).toBeVisible();
});

test("signup counts once after Supabase confirms the email, without sending identity or callback code", async ({
  page,
}) => {
  const session = createTestSession();
  await interceptTags(page);
  await page.addInitScript(() => localStorage.setItem("nr-consent", "granted"));
  await page.route("https://test-project.supabase.co/auth/v1/signup**", (route) =>
    route.fulfill({
      json: { ...session.response.user, email_confirmed_at: null },
    }),
  );
  await page.goto("/cadastro");
  await page.getByLabel("Seu nome", { exact: true }).fill("Felipe");
  await page.getByLabel("E-mail").fill(session.response.user.email);
  await page.getByLabel("Senha", { exact: true }).fill("Senha-forte-2026!");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Confira seu e-mail" })).toBeVisible();
  expect((await gtagCalls(page)).some((c) => c[1] === "sign_up" || c[1] === "conversion")).toBe(
    false,
  );
  expect((await pixelCalls(page)).some((c) => c[1] === "CompleteRegistration")).toBe(false);

  await page.route("https://test-project.supabase.co/auth/v1/token**", (route) =>
    route.fulfill({ json: session.response }),
  );
  await page.route("https://test-project.supabase.co/auth/v1/user", (route) =>
    route.fulfill({ json: session.response.user }),
  );
  await page.goto("/cadastro/barbearia?code=confirmation-test-code");
  await expect(page.getByLabel("Nome da barbearia")).toBeVisible();
  await expect
    .poll(async () => (await gtagCalls(page)).filter((c) => c[1] === "sign_up").length)
    .toBe(1);
  const ads = (await gtagCalls(page)).find((c) => c[1] === "conversion")?.[2] as Record<
    string,
    string
  >;
  expect(ads).toMatchObject({
    send_to: "AW-123456789/signupLabel1",
    transaction_id: expect.stringMatching(/^[a-f0-9]{32}$/),
  });
  expect((await pixelCalls(page)).find((c) => c[1] === "CompleteRegistration")?.[3]).toEqual({
    eventID: ads.transaction_id,
  });
  const payload = JSON.stringify(await gtagCalls(page)) + JSON.stringify(await pixelCalls(page));
  for (const value of [
    session.response.user.email,
    session.response.user.id,
    "confirmation-test-code",
  ])
    expect(payload).not.toContain(value);
  await page.reload();
  await expect(page.getByLabel("Nome da barbearia")).toBeVisible();
  expect((await gtagCalls(page)).some((c) => c[1] === "sign_up" || c[1] === "conversion")).toBe(
    false,
  );
});
