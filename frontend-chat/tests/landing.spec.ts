import { test, expect } from "@playwright/test";

test("home page is the public landing and sends barbers to sign up", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL("/");
  await expect(page).toHaveTitle("Na Regua · Agenda online para barbearias");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sua barbearia na regua.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");

  const signups = page.getByRole("link", { name: /Criar conta|Começar 7 dias grátis/ });
  expect(await signups.count()).toBeGreaterThanOrEqual(3);
  for (const href of await signups.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  ))
    expect(href).toBe("/cadastro");
  await expect(page.getByRole("banner").getByRole("link", { name: "Entrar" })).toHaveAttribute(
    "href",
    "/login",
  );

  // App screens are drawn with fictional data, hidden from assistive technology,
  // and nothing is loaded from other sites.
  expect(await page.locator("main img").count()).toBe(0);
  const drawn = page.locator("main [aria-hidden='true']");
  expect(await drawn.count()).toBeGreaterThan(5);
  await expect(page.getByRole("contentinfo")).toContainText("dados fictícios");

  await page.getByText("Preciso pagar para começar?").click();
  await expect(page.getByText("Criar a conta e configurar a barbearia é grátis.")).toBeVisible();
  // Defaults: R$ 39,90 per month after a 7-day trial.
  await expect(page.locator("#preco")).toContainText("R$ 39,90/mês");
  await expect(page.locator("#preco")).toContainText("7 dias grátis");
  await expect(page.getByRole("link", { name: "Começar 7 dias grátis" }).first()).toHaveAttribute(
    "href",
    "/cadastro",
  );
  // The WhatsApp example is drawn text with fictional data, not a screenshot.
  const preview = page.getByRole("figure", { name: /Exemplo de mensagem de confirmação/ });
  await expect(preview).toContainText("Agendamento confirmado");
  await expect(preview).toContainText("dados fictícios");

  await page.getByRole("banner").getByRole("link", { name: "Criar conta" }).click();
  await expect(page).toHaveURL("/cadastro");
  expect(errors.filter((text) => /Content Security Policy/i.test(text))).toEqual([]);
});

test("WhatsApp link names a known channel and ignores unknown query text", async ({ page }) => {
  await page.goto("/?origem=tiktok");
  const link = page.getByRole("link", { name: "Chamar no WhatsApp" }).last();
  const href = (await link.getAttribute("href")) ?? "";
  expect(href.startsWith("https://wa.me/5511999999999?text=")).toBe(true);
  expect(decodeURIComponent(href.split("text=")[1])).toContain("Vi o Na Regua no TikTok");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  await page.goto("/?utm_source=%3Cscript%3E");
  const plain =
    (await page.getByRole("link", { name: "Chamar no WhatsApp" }).last().getAttribute("href")) ??
    "";
  expect(decodeURIComponent(plain.split("text=")[1])).toBe(
    "Oi! Quero saber mais sobre o Na Regua para a minha barbearia.",
  );
});

test("landing fits a phone screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(375);
  await expect(page.getByRole("link", { name: "Começar 7 dias grátis" }).first()).toBeVisible();
});

test("booking walkthrough follows the scroll and device tabs switch", async ({ page }) => {
  await page.goto("/");
  const flow = page.locator("[data-flow]");
  await expect(flow).toHaveAttribute("data-active", "1");
  await page.locator('[data-step="3"]').scrollIntoViewIfNeeded();
  await page.locator('[data-step="3"]').evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(flow).toHaveAttribute("data-active", "3");

  // Revealed blocks get data-shown once they are on screen.
  const title = page.getByRole("heading", { name: "Antes de começar" });
  await title.scrollIntoViewIfNeeded();
  await expect(title).toHaveAttribute("data-shown", "");

  const tabs = page.getByRole("tablist", { name: "Onde usar o Na Regua" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(page.getByRole("tab", { name: "Link do cliente" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("tab", { name: "Computador" }).click();
  await expect(page.getByRole("tab", { name: "Computador" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tabpanel")).toContainText("No balcão");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Link do cliente" })).toBeFocused();
});

test("with reduced motion the landing shows everything without animating", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator("[data-landing]")).not.toHaveAttribute("data-motion", "on");
  const title = page.getByRole("heading", { name: "Antes de começar" });
  await title.scrollIntoViewIfNeeded();
  await expect(title).toBeVisible();
  const opacity = await page
    .locator("#recursos article")
    .first()
    .locator("> div")
    .first()
    .evaluate((el) => getComputedStyle(el).opacity);
  expect(opacity).toBe("1");
  await context.close();
});
