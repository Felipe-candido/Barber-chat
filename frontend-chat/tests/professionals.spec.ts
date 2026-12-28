import { expect, test } from "@playwright/test";
import { installSupabaseSession, mockAdminAccess, testShop } from "./supabase-fixture";

const service = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Corte",
  description: "",
  duration_minutes: 40,
  price_cents: 5000,
  currency: "BRL",
  active: true,
};

test("admin registers a barber with services and initial calendar in the selected shop", async ({
  page,
}) => {
  const session = await installSupabaseSession(page);
  await mockAdminAccess(page);
  const items: object[] = [];
  let submitted: unknown;
  await page.route(
    "http://127.0.0.1:8080/api/v1/admin/shops/" + testShop.slug + "/**",
    async (route) => {
      const request = route.request();
      if (request.url().endsWith("/access")) return route.fallback();
      if (request.method() === "OPTIONS") {
        await route.fulfill({
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "http://127.0.0.1:3100",
            "Access-Control-Allow-Methods": "GET, POST",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
          },
        });
        return;
      }
      expect(request.headers().authorization).toBe("Bearer " + session.accessToken);
      if (request.url().endsWith("/services")) {
        await route.fulfill({ json: [service] });
        return;
      }
      if (request.method() === "POST") {
        submitted = request.postDataJSON();
        const item = {
          id: "44444444-4444-4444-8444-444444444444",
          name: "Barbeiro novo",
          active: true,
          service_ids: [service.id],
        };
        items.push(item);
        await route.fulfill({ status: 201, json: item });
        return;
      }
      await route.fulfill({ json: items });
    },
  );
  await page.goto("/admin/" + testShop.slug + "/barbeiros");
  await page.getByLabel("Nome do barbeiro").fill("Barbeiro novo");
  await page.getByRole("checkbox", { name: "Corte · 40 min" }).check();
  await page.getByRole("button", { name: "Cadastrar barbeiro", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Barbeiro cadastrado" })).toBeVisible();
  await expect(
    page.getByLabel("Profissionais cadastrados").getByText("Barbeiro novo"),
  ).toBeVisible();
  expect(submitted).toEqual({
    name: "Barbeiro novo",
    service_ids: [service.id],
    schedule: {
      interval_minutes: 60,
      buffer_minutes: 0,
      weekdays: [1, 2, 3, 4, 5, 6],
      opens_at_minute: 570,
      closes_at_minute: 1110,
    },
  });
  await expect(page.getByRole("link", { name: /Testar agendamento/ })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
});

test("a split day preserves the shift, validates the break and submits both periods on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  const base = "http://127.0.0.1:8080/api/v1/admin/shops/" + testShop.slug;
  const beard = { ...service, id: "33333333-3333-4333-8333-333333333333", name: "Barba" };
  const submissions: unknown[] = [];
  await page.route(base + "/services", (route) => route.fulfill({ json: [service, beard] }));
  await page.route(base + "/professionals", async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: [] });
    const data = route.request().postDataJSON();
    submissions.push(data);
    await route.fulfill({
      status: 201,
      json: { ...data, id: "44444444-4444-4444-8444-444444444444", active: true },
    });
  });
  await page.goto("/admin/" + testShop.slug + "/barbeiros");
  await page.getByLabel("Nome do barbeiro").fill("João");
  const save = page.getByRole("button", { name: "Cadastrar barbeiro", exact: true });
  await save.click();
  await expect(page.getByText("Selecione pelo menos um serviço.")).toBeVisible();
  await page.getByRole("button", { name: "Selecionar todos" }).click();
  await page.getByRole("checkbox", { name: "Sábado" }).uncheck();
  await page.getByLabel("Fechamento", { exact: true }).fill("19:00");
  const split = page.getByLabel("Dividir em dois períodos");
  await split.check();
  await expect(page.getByText("Pausa das 12:00 às 13:00")).toBeVisible();
  await page.getByLabel("Fechamento 1").fill("12:30");
  await page.getByLabel("Abertura 2").fill("12:15");
  await save.click();
  await expect(page.getByText(/A abertura 2 precisa/)).toBeVisible();
  await page.getByLabel("Abertura 2").fill("18:30");
  await expect(page.getByText(/pelo menos 60 min/)).toBeVisible();
  await split.uncheck();
  await expect(page.getByLabel("Fechamento", { exact: true })).toHaveValue("19:00");
  await split.check();
  await page.getByLabel("Abertura 2").fill("13:30");
  await expect(page.getByText("Pausa das 12:30 às 13:30")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Grade e margem" }).click();
  await page.getByLabel("Intervalo da grade").fill("30");
  await page.getByLabel("Margem adicional").fill("5");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await save.click();
  await expect(page.getByText(/Barbeiro cadastrado com/)).toBeVisible();
  expect(submissions).toEqual([
    {
      name: "João",
      service_ids: [service.id, beard.id],
      schedule: {
        interval_minutes: 30,
        buffer_minutes: 5,
        weekdays: [1, 2, 3, 4, 5],
        opens_at_minute: 570,
        closes_at_minute: 750,
        second_period: { opens_at_minute: 810, closes_at_minute: 1140 },
      },
    },
  ]);
});

test("a barber requires an existing active service", async ({ page }) => {
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  await page.route("http://127.0.0.1:8080/api/v1/admin/shops/" + testShop.slug + "/**", (route) =>
    route.request().url().endsWith("/access") ? route.fallback() : route.fulfill({ json: [] }),
  );
  await page.goto("/admin/" + testShop.slug + "/barbeiros");
  await expect(page.getByText("Cadastre primeiro um", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cadastrar barbeiro", exact: true })).toHaveCount(
    0,
  );
});

test("slow professional creation keeps one submission pending beyond ten seconds", async ({
  page,
}) => {
  await page.clock.install();
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let submissions = 0;
  const item = {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Cadastro lento",
    active: true,
    service_ids: [service.id],
  };
  await page.route(
    "http://127.0.0.1:8080/api/v1/admin/shops/" + testShop.slug + "/**",
    async (route) => {
      const request = route.request();
      if (request.url().endsWith("/access")) return route.fallback();
      if (request.method() === "OPTIONS") {
        await route.fulfill({
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "http://127.0.0.1:3100",
            "Access-Control-Allow-Methods": "GET, POST",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
          },
        });
      } else if (request.url().endsWith("/services")) {
        await route.fulfill({ json: [service] });
      } else if (request.method() === "POST") {
        submissions++;
        await gate;
        await route.fulfill({ status: 201, json: item }).catch(() => {});
      } else {
        await route.fulfill({ json: submissions ? [item] : [] });
      }
    },
  );
  try {
    await page.goto("/admin/" + testShop.slug + "/barbeiros");
    await page.getByLabel("Nome do barbeiro").fill("Cadastro lento");
    await page.getByRole("checkbox", { name: "Corte · 40 min" }).check();
    await page.getByRole("button", { name: "Cadastrar barbeiro", exact: true }).click();
    await expect.poll(() => submissions).toBe(1);
    await page.clock.fastForward(11_000);
    await expect(page.getByRole("button", { name: "Cadastrando…", exact: true })).toBeDisabled();
    await expect(
      page.getByRole("alert").filter({ hasText: "demorando mais do que o normal" }),
    ).toHaveCount(0);
    release();
    await expect(page.getByRole("status").filter({ hasText: "Barbeiro cadastrado" })).toBeVisible();
    expect(submissions).toBe(1);
  } finally {
    release();
  }
});
