import { expect, test, type Page } from "@playwright/test";
import { installSupabaseSession, mockAdminAccess, testShop } from "./supabase-fixture";

const base = `http://127.0.0.1:8080/api/v1/admin/shops/${testShop.slug}`;
type Ready = { service: boolean; professional: boolean; subscribed: boolean; published: boolean };

function commercial(state: Ready) {
  const readiness = {
    address: true,
    service: state.service,
    professional: state.professional,
    schedule: state.professional,
  };
  const blockers = [
    ...(state.subscribed ? [] : ["subscription_required"]),
    ...(state.service ? [] : ["service_required"]),
    ...(state.professional ? [] : ["professional_required", "schedule_required"]),
  ];
  return {
    shop_id: testShop.shop_id,
    slug: testShop.slug,
    publication_managed: true,
    publication_requested: state.published,
    public_booking_enabled: state.published,
    can_publish: blockers.length === 0,
    blockers,
    readiness,
    subscription: state.subscribed
      ? {
          status: "active",
          plan_key: "standard_monthly",
          operation_allowed: true,
          reason: "subscribed",
          coverage_until: "2099-12-31T03:00:00Z",
          cancel_at_period_end: false,
        }
      : {
          status: "none",
          plan_key: "",
          operation_allowed: false,
          reason: "subscription_required",
          coverage_until: null,
          cancel_at_period_end: false,
        },
  };
}

async function setup(page: Page, state: Ready, role: "owner" | "barber" = "owner") {
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  if (role === "barber")
    await page.route(base + "/access", (route) =>
      route.fulfill({
        json: { role: "barber", professional_id: "44444444-4444-4444-8444-444444444444" },
      }),
    );
  let calls = 0;
  await page.route(base + "/commercial-status", (route) => {
    calls++;
    return route.fulfill({ json: commercial(state) });
  });
  await page.route(base + "/services", (route) => {
    if (route.request().method() === "POST") {
      state.service = true;
      const body = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: {
          id: "55555555-5555-4555-8555-555555555555",
          ...body,
          currency: "BRL",
          active: true,
        },
      });
    }
    return route.fulfill({ json: [] });
  });
  return () => calls;
}

const guide = (page: Page) => page.getByRole("complementary", { name: "Próximo passo" });

test("the guide walks the owner from the first service to the published link", async ({ page }) => {
  const state = { service: false, professional: false, subscribed: false, published: false };
  await setup(page, state);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/admin/${testShop.slug}/servicos`);
  await expect(guide(page)).toContainText("Passo 1 de 4");
  await expect(guide(page)).toContainText("Primeiro, cadastre um serviço");
  // On the page of the step, it points to the control instead of linking away.
  await expect(guide(page)).toContainText("Use o botão Adicionar serviço.");
  await expect(guide(page).getByRole("link")).toHaveCount(0);

  await page.getByRole("button", { name: "Adicionar serviço" }).first().click();
  const form = page.getByRole("dialog", { name: "Adicionar serviço" });
  await form.getByLabel("Nome do serviço").fill("Corte degradê");
  await form.getByLabel("Preço (R$)").fill("45,00");
  await form.getByLabel("Duração (minutos)").fill("30");
  await form.getByRole("button", { name: "Adicionar serviço" }).click();
  // The guide checks again after the service is saved.
  await expect(guide(page)).toContainText("Agora, cadastre um barbeiro");
  await expect(guide(page).getByRole("link", { name: "Cadastrar barbeiro" })).toHaveAttribute(
    "href",
    `/admin/${testShop.slug}/barbeiros`,
  );

  state.professional = true;
  await page.goto(`/admin/${testShop.slug}/barbeiros`);
  await expect(guide(page)).toContainText("Falta assinar para publicar");
  await expect(guide(page)).toContainText("7 dias são grátis");

  state.subscribed = true;
  await page.reload();
  await expect(guide(page)).toContainText("Último passo: publicar o link");

  state.published = true;
  await page.reload();
  await expect(guide(page)).toContainText("Seu link está no ar");
  await expect(guide(page)).not.toContainText("Passo");
  await guide(page).getByRole("button", { name: "Ocultar esta dica" }).click();
  await expect(guide(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole("heading", { name: "Equipe", level: 1 }).waitFor();
  await expect(guide(page)).toHaveCount(0);
});

test("barbers never see the setup guide", async ({ page }) => {
  const calls = await setup(
    page,
    { service: false, professional: false, subscribed: false, published: false },
    "barber",
  );
  await page.goto(`/admin/${testShop.slug}/servicos`);
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await page.waitForTimeout(500);
  await expect(guide(page)).toHaveCount(0);
  expect(calls()).toBe(0);
});

test("the guide stays off the agenda and fits enlarged text on a phone", async ({ page }) => {
  const calls = await setup(page, {
    service: true,
    professional: false,
    subscribed: false,
    published: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/admin/${testShop.slug}`);
  await page.getByRole("heading", { name: "Agenda", level: 1 }).waitFor();
  await page.waitForTimeout(500);
  expect(calls()).toBe(0);
  await page.goto(`/admin/${testShop.slug}/servicos`);
  await expect(guide(page)).toContainText("Agora, cadastre um barbeiro");
  await page.evaluate(() =>
    document.documentElement.style.setProperty("font-size", "200%", "important"),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
