import { test, expect, type Page } from "@playwright/test";
import { installSupabaseSession, mockAdminAccess, testShop, emptyAgenda } from "./supabase-fixture";

const base = "http://127.0.0.1:8080/api/v1/admin/shops/" + testShop.slug;
const settings = {
  enabled: false,
  delivery_mode: "request",
  reminder_lead_minutes: 1440,
  version: 1,
  delivery_available: true,
  automatic_available: false,
};
const connection = {
  state: "disconnected",
  desired_connected: false,
  stale: false,
  provider_configured: true,
  verified_at: "2026-11-01T12:00:00Z",
  last_connected_at: null,
  error_code: "",
};
const appointment = {
  id: "55555555-5555-4555-8555-555555555555",
  shop_name: testShop.name,
  status: "scheduled",
  service_name: "Corte",
  duration_minutes: 40,
  price_cents: 5000,
  currency: "BRL",
  professional_id: "66666666-6666-4666-8666-666666666666",
  professional_name: "Palma",
  starts_at: "2026-10-03T12:30:00Z",
  ends_at: "2026-10-03T13:30:00Z",
  shop_timezone: "America/Sao_Paulo",
  customer_name: "Cliente Teste",
  customer_phone: "+5511912345678",
};

async function mockSettingsPage(page: Page) {
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  await page.route(base + "/settings", (route) =>
    route.fulfill({
      json: {
        ...testShop,
        timezone: "America/Sao_Paulo",
        phone: "",
        description: "",
        address: null,
        version: 1,
      },
    }),
  );
}

test("owner connects with private temporary QR and saves manual preferences", async ({ page }) => {
  await mockSettingsPage(page);
  await page.route(base + "/notifications/settings", (route) =>
    route.fulfill({
      json:
        route.request().method() === "PUT"
          ? { ...settings, ...route.request().postDataJSON(), version: 2 }
          : settings,
    }),
  );
  await page.route(base + "/whatsapp/connection", (route) => route.fulfill({ json: connection }));
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR4QAAAAASUVORK5CYII=";
  let connects = 0;
  await page.route(base + "/whatsapp/connect", (route) => {
    connects++;
    return route.fulfill({
      json: {
        connection: { ...connection, state: "qr_required", desired_connected: true },
        qr: { png, discard_after: new Date(Date.now() + 1500).toISOString() },
      },
    });
  });
  await page.goto(`/admin/${testShop.slug}/configuracoes?aba=whatsapp`);
  const section = page.getByRole("region", { name: "WhatsApp da barbearia" });
  await expect(section.getByText("Desconectado", { exact: true })).toBeVisible();
  await section.getByRole("button", { name: "Conectar WhatsApp", exact: true }).click();
  await expect(section.getByRole("img", { name: /QR code/ })).toBeVisible();
  expect(connects).toBe(1);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("iVBORw0KGgo");
  await expect(section.getByRole("img", { name: /QR code/ })).toHaveCount(0, { timeout: 5000 });
  await expect(section.getByText(/O QR expirou/)).toBeVisible();
  await section.getByRole("checkbox").check();
  await section.getByRole("button", { name: "Salvar preferências de WhatsApp" }).click();
  await expect(section.getByText(/Preferências de WhatsApp salvas/)).toBeVisible();
  await expect(section.getByLabel("Forma de enviar o lembrete")).toHaveValue("request");
  await page.screenshot({ path: "test-results/whatsapp-settings.png", fullPage: true });
});

test("automatic reminder uses hours and keeps the exact minutes of an existing setting", async ({
  page,
}) => {
  await mockSettingsPage(page);
  let current = {
    ...settings,
    delivery_mode: "automatic",
    automatic_available: true,
    reminder_lead_minutes: 61,
  };
  const savedMinutes: number[] = [];
  await page.route(base + "/whatsapp/connection", (route) => route.fulfill({ json: connection }));
  await page.route(base + "/notifications/settings", (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      savedMinutes.push(body.reminder_lead_minutes);
      current = { ...current, ...body, version: current.version + 1 };
    }
    return route.fulfill({ json: current });
  });

  await page.goto(`/admin/${testShop.slug}/configuracoes?aba=whatsapp`);
  const section = page.getByRole("region", { name: "WhatsApp da barbearia" });
  const hours = section.getByLabel("Antecedência do lembrete (horas)");
  const save = section.getByRole("button", { name: "Salvar preferências de WhatsApp" });
  await expect(hours).toHaveValue("1,0167");
  await section.getByRole("checkbox").check();
  await save.click();
  await expect(hours).toBeEnabled();
  await expect(save).toBeDisabled();
  expect(savedMinutes).toEqual([61]);

  await hours.fill("169");
  await hours.blur();
  await expect(hours).toHaveAttribute("aria-invalid", "true");
  await save.click();
  expect(savedMinutes).toEqual([61]);

  await hours.fill("1,5");
  await save.click();
  await expect(hours).toBeEnabled();
  await expect(save).toBeDisabled();
  expect(savedMinutes).toEqual([61, 90]);

  await hours.fill("24");
  await save.click();
  await expect(hours).toBeEnabled();
  await expect(save).toBeDisabled();
  expect(savedMinutes).toEqual([61, 90, 1440]);
  await page.reload();
  await expect(hours).toHaveValue("24");
});

test("manual reminder is sent once and uncertain result blocks repetition", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSupabaseSession(page);
  await mockAdminAccess(page);
  await page.route(base + "/appointments*", (route) =>
    route.fulfill({ json: { ...emptyAgenda, appointments: [appointment] } }),
  );
  let sends = 0;
  const reminder = {
    kind: "booking_reminder",
    state: "ready",
    reason: "",
    mode: "request",
    due_at: "2026-10-01T12:30:00Z",
    expires_at: "2026-10-03T12:29:00Z",
    can_send: true,
  };
  await page.route(base + "/appointments/" + appointment.id + "/notifications", (route) =>
    route.fulfill({
      json: {
        delivery_available: true,
        messages: [{ ...reminder, state: sends ? "unknown" : "ready", can_send: !sends }],
      },
    }),
  );
  await page.route(
    base + "/appointments/" + appointment.id + "/notifications/reminder",
    (route) => {
      sends++;
      return route.fulfill({ json: { state: "unknown", reason: "transport_unknown" } });
    },
  );
  await page.goto(`/admin/${testShop.slug}`);
  await page.locator(".agenda-list-item").first().click();
  const section = page.getByRole("region", { name: "Mensagens de WhatsApp do atendimento" });
  await section.getByRole("button", { name: "Enviar lembrete", exact: true }).click();
  await expect(
    section.getByText(
      "A resposta não comprova se a mensagem chegou. A repetição automática está bloqueada.",
    ),
  ).toBeVisible();
  await expect(section.getByRole("button", { name: "Enviar lembrete", exact: true })).toHaveCount(
    0,
  );
  await section.getByRole("button", { name: "Conferir envios" }).click();
  expect(sends).toBe(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await page.screenshot({ path: "test-results/whatsapp-appointment-mobile.png", fullPage: true });
});

test("owner writes the full confirmation message with variables and sees a preview", async ({
  page,
}) => {
  await mockSettingsPage(page);
  let saved: Record<string, unknown> | null = null;
  let current: Record<string, unknown> = { ...settings };
  await page.route(base + "/whatsapp/connection", (route) => route.fulfill({ json: connection }));
  await page.route(base + "/notifications/settings", (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      current = { ...current, ...saved, version: 2 };
    }
    return route.fulfill({ json: current });
  });
  await page.goto(`/admin/${testShop.slug}/configuracoes?aba=whatsapp`);
  const section = page.getByRole("region", { name: "WhatsApp da barbearia" });
  await section.getByText("Personalizar mensagens e ver prévia").click();
  const confirmation = section.getByRole("group", { name: "Confirmação" });
  await confirmation.getByRole("button", { name: "Editar mensagem completa" }).click();
  const body = confirmation.getByLabel("Mensagem completa");
  await expect(body).toHaveValue(/Olá, \{cliente\}! Seu horário está confirmado\./);
  await body.fill("Fala {cliente}! Te espero {dia_semana} às {hora}. {nome}");
  await expect(confirmation.getByText(/Informação desconhecida: \{nome\}/)).toBeVisible();
  await body.fill("Fala {cliente}! Te espero {dia_semana} às ");
  await confirmation.getByRole("button", { name: "{hora}" }).click();
  await expect(confirmation.getByLabel("Prévia de confirmação")).toHaveText(
    "Fala Rafael Souza! Te espero sábado às 14:00",
  );
  await section.getByRole("button", { name: "Salvar preferências de WhatsApp" }).click();
  await expect(section.getByText(/Preferências de WhatsApp salvas/)).toBeVisible();
  expect(
    (saved as { templates?: Record<string, string> } | null)?.templates?.confirmation_body,
  ).toBe("Fala {cliente}! Te espero {dia_semana} às {hora}");
  await confirmation.getByRole("button", { name: "Voltar ao texto padrão" }).click();
  await expect(confirmation.getByLabel("Prévia de confirmação")).toContainText(
    "Código do agendamento: EXEMPLO01",
  );
});

const announcementsPath = base + "/whatsapp/announcements";
const overviewBase = {
  available: true,
  connected: true,
  max_recipients: 1000,
  daily_limit: 300,
  max_body_length: 1000,
  variables: ["cliente", "barbearia"],
};
const contactList = [
  {
    id: "77777777-7777-4777-8777-777777777771",
    shop_id: testShop.shop_id,
    first_name: "Ana",
    last_name: "Silva",
    name: "Ana Silva",
    phone: "+5511990000001",
    created_at: "2026-11-01T12:00:00Z",
  },
  {
    id: "77777777-7777-4777-8777-777777777772",
    shop_id: testShop.shop_id,
    first_name: "Bia",
    last_name: "",
    name: "Bia",
    phone: "+5511990000002",
    created_at: "2026-11-01T12:00:00Z",
  },
];

test("owner sends an announcement to selected contacts and can cancel it", async ({ page }) => {
  await mockSettingsPage(page);
  await page.route(base + "/whatsapp/connection", (route) => route.fulfill({ json: connection }));
  await page.route(base + "/notifications/settings", (route) => route.fulfill({ json: settings }));
  await page.route(base + "/contacts*", (route) =>
    route.fulfill({ json: { items: contactList, next_cursor: null } }),
  );
  const created: unknown[] = [];
  let announcements: unknown[] = [];
  const id = "88888888-8888-4888-8888-888888888888";
  await page.route(announcementsPath, (route) => {
    if (route.request().method() === "POST") {
      created.push(route.request().postDataJSON());
      announcements = [
        {
          id,
          body: "Oi {cliente}! Fechado na sexta.",
          state: "sending",
          created_at: "2026-12-18T12:00:00Z",
          finished_at: null,
          total: 1,
          sent: 0,
          failed: 0,
          pending: 1,
          canceled: 0,
        },
      ];
      return route.fulfill({ status: 201, json: { id, recipients: 1 } });
    }
    return route.fulfill({ json: { ...overviewBase, announcements } });
  });
  let canceled = 0;
  await page.route(announcementsPath + "/" + id + "/cancel", (route) => {
    canceled++;
    announcements = [
      {
        ...(announcements[0] as object),
        state: "canceled",
        finished_at: "2026-12-18T12:01:00Z",
        pending: 0,
        canceled: 1,
      },
    ];
    return route.fulfill({ status: 204 });
  });
  page.on("dialog", (dialog) => void dialog.accept());

  await page.goto(`/admin/${testShop.slug}/configuracoes?aba=whatsapp`);
  const section = page.getByRole("region", { name: "Enviar aviso aos clientes" });
  await section.getByLabel("Texto do aviso").fill("Oi ");
  await section.getByRole("button", { name: "{cliente}" }).click();
  await section.getByLabel("Texto do aviso").pressSequentially("! Fechado na sexta.");
  await expect(section.getByLabel("Prévia do aviso")).toHaveText("Oi Rafael! Fechado na sexta.");
  await section.getByLabel("Escolher contatos").check();
  await section.getByRole("checkbox", { name: /Ana Silva/ }).check();
  const send = section.getByRole("button", { name: "Enviar aviso para 1 contato" });
  await expect(send).toBeDisabled();
  await section.getByRole("checkbox", { name: /esperam receber recados/ }).check();
  await send.click();
  await expect(section.getByText(/Aviso agendado para 1 contato/)).toBeVisible();
  expect(created).toEqual([
    {
      body: "Oi {cliente}! Fechado na sexta.",
      recipients: "selected",
      customer_ids: [contactList[0].id],
    },
  ]);
  await expect(section.getByText("0 de 1 enviados · 1 aguardando")).toBeVisible();
  await section.getByRole("button", { name: "Cancelar envio" }).click();
  await expect(section.getByText("Cancelado", { exact: true })).toBeVisible();
  expect(canceled).toBe(1);
  await page.screenshot({ path: "test-results/whatsapp-announcements.png", fullPage: true });
});

test("announcements explain when automatic sending is unavailable", async ({ page }) => {
  await mockSettingsPage(page);
  await page.route(base + "/whatsapp/connection", (route) => route.fulfill({ json: connection }));
  await page.route(base + "/notifications/settings", (route) => route.fulfill({ json: settings }));
  await page.route(announcementsPath, (route) =>
    route.fulfill({ json: { ...overviewBase, available: false, announcements: [] } }),
  );
  await page.goto(`/admin/${testShop.slug}/configuracoes?aba=whatsapp`);
  const section = page.getByRole("region", { name: "Enviar aviso aos clientes" });
  await expect(section.getByText(/precisa do envio automático/)).toBeVisible();
  await expect(section.getByLabel("Texto do aviso")).toBeDisabled();
  await expect(section.getByRole("button", { name: "Enviar aviso para todos" })).toBeDisabled();
});
