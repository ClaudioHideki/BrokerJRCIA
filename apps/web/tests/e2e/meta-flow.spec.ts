import { test, expect } from "@playwright/test";
import { join } from "node:path";
import { signIn } from "./helpers.js";

test("official Meta account opens Flow by public ID and returns without activation", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  const id = "51ad0a82-8987-4d9c-a061-5468d57a3a86",
    internal = "99ad0a82-8987-4d9c-a061-5468d57a3a86";
  const stamp = "2026-12-14T10:00:00.000Z";
  const writes: string[] = [];
  page.on("request", (r) => {
    if (
      r.method() !== "GET" &&
      /\/v1\/(meta-onboarding|channels|automations)/.test(r.url())
    )
      writes.push(r.method());
  });
  await page.route("**/v1/meta-onboarding", (route) =>
    route.fulfill({
      json: {
        configured: true,
        connections: [
          {
            id,
            channelId: internal,
            wabaId: "54321",
            phoneNumberId: "12345",
            status: "READY",
            pending: [],
          },
          {
            id: "91ad0a82-8987-4d9c-a061-5468d57a3a86",
            channelId: internal,
            wabaId: "56789",
            phoneNumberId: "67890",
            status: "REVOKED",
            pending: [],
          },
        ],
      },
    }),
  );
  await page.route("**/v1/channels/" + id, (route) =>
    route.fulfill({
      json: {
        schemaVersion: 1,
        id,
        organizationId: "92776cb0-bcba-45c0-98a3-2937fefdfdaf",
        identity: { displayName: "Caixa de teste", maskedAddress: null },
        transportStatus: "CONNECTED",
        providerStatus: "READY",
        automationStatus: "UNBOUND",
        humanStatus: "UNBOUND",
        provider: "META",
        providerReference: { providerAccountId: internal, connectionId: id },
        revision: 1,
        ownerRevision: 0,
        createdAt: stamp,
        updatedAt: stamp,
      },
    }),
  );
  await page.route("**/v1/channels/" + id + "/automation", (route) =>
    route.fulfill({ json: { binding: null, ownerRevision: 0 } }),
  );
  await page.goto("/channels/meta/connect");
  const search = page.getByLabel("Pesquisar por ID do número ou WABA");
  await search.fill("54321");
  await expect(page.getByText(/67890/)).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Flow da caixa" }),
  ).toHaveAttribute("href", "/channels/" + id + "?area=flow");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  if (process.env.JRC_VISUAL_DIR)
    await page.locator(".meta-official-grid").screenshot({
      path: join(
        process.env.JRC_VISUAL_DIR,
        "meta" + (isMobile ? "-mobile" : "") + ".png",
      ),
    });
  await page.getByRole("link", { name: "Abrir chatbots" }).click();
  await page.getByRole("link", { name: "Nova automação" }).click();
  await expect(page).toHaveURL(
    new RegExp("/automations/new\\?channel=" + id + "&area=flow$"),
  );
  await page
    .getByRole("link", { name: "Voltar à caixa para vincular e testar" })
    .click();
  await expect(page.getByRole("tab", { name: "Flow" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("link", { name: "Criar ou publicar fluxo" }),
  ).toHaveAttribute("href", "/automations?channel=" + id + "&area=flow");
  expect(writes).toEqual([]);
});

test("reviews a form chain and reopens both questions from a draft", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  await page.goto("/automations/new");
  await page.getByLabel('Modelo inicial').selectOption('WELCOME');
  await page
    .getByLabel("Nome da automação")
    .fill(isMobile ? "Questionário móvel" : "Questionário de teste");
  await page.getByRole("button", { name: "Criar e abrir editor" }).click();
  await page.getByText("Referência Ligo · 142 blocos").click();
  await page.getByLabel("Pesquisar referência").fill("JRC-004");
  await page.locator(".ligo-palette li button").click();
  await page
    .getByRole("button", { name: "Adicionar pergunta", exact: true })
    .click();
  const label = page.getByLabel("Nome do bloco");
  await expect(label).toHaveValue(/^Pergunta \d+$/);
  const title = await label.inputValue();
  await page.getByRole("button", { name: "Revisar caminhos" }).click();
  await page.getByLabel("Todos os blocos", { exact: true }).check();
  await expect(
    page.locator(".route-review").getByText("next → " + title, { exact: true }),
  ).toBeVisible();
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/v1/automations/"),
  );
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Revisar caminhos" }).click();
  await page.getByLabel("Todos os blocos", { exact: true }).check();
  await expect(
    page.locator(".route-review").getByText("next → " + title, { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Localizar " + title, exact: true })
    .click();
  await expect(label).toHaveValue(title);
});

test("previews WhatsApp Flow and reopens an unbound draft without sending", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  const id = "51ad0a82-8987-4d9c-a061-5468d57a3a86";
  await page.route("**/v1/meta-onboarding", (r) =>
    r.fulfill({
      json: { connections: [{ id, phoneNumberId: "12345", status: "READY" }] },
    }),
  );
  await page.goto("/automations/new?channel=" + id + "&area=flow");
  await page.getByLabel('Modelo inicial').selectOption('WELCOME');
  await page
    .getByLabel("Nome da automação")
    .fill(isMobile ? "Prévia móvel" : "Prévia desktop");
  await page.getByRole("button", { name: "Criar e abrir editor" }).click();
  if (isMobile) {
    await page.getByLabel("Buscar bloco", { exact: true }).fill("whatsapp");
    await page.getByRole("button", { name: "WhatsApp Flow", exact:true }).click();
  } else {
    await page.getByText("Referência Ligo · 142 blocos").click();
    await page.getByLabel("Pesquisar referência").fill("WhatsApp Flow");
    await page
      .getByRole("button", { name: "Criar prévia de WhatsApp Flow" })
      .click();
  }
  const panel = page.locator(".jrc-wa");
  await expect(panel.getByLabel("Conexão oficial")).toHaveValue("");
  await panel
    .getByRole("button", { name: "Usar caixa atual · ID 12345" })
    .click();
  await expect(panel.getByLabel("Conexão oficial")).toHaveValue(id);
  await panel.getByLabel("ID do Flow").fill("54321");
  await panel.getByLabel("Tela inicial").fill("INICIO");
  await panel.getByLabel("Mensagem de abertura").fill("Como podemos ajudar?");
  await panel.getByLabel("Texto do botão").fill("Escolher serviço");
  await expect(panel.getByRole("figure")).toContainText("Escolher serviço");
  await expect(panel.getByText("Conferir dados da prévia")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  expect(
    await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  if (process.env.JRC_VISUAL_DIR)
    await panel.locator("figure").screenshot({
      path: join(
        process.env.JRC_VISUAL_DIR,
        "wa-flow" + (isMobile ? "-mobile" : "") + ".png",
      ),
    });
  await panel.getByText("Conferir dados da prévia").click();
  await expect(panel.locator("pre")).toContainText("flow_message_version");
  await panel.getByRole("button", { name: "Remover seleção" }).click();
  await expect(panel.locator("pre")).toHaveCount(0);
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/v1/automations/"),
  );
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await page
    .getByRole("button", { name: "Configurar WhatsApp Flow", exact: true })
    .click();
  await expect(panel.getByLabel("ID do Flow")).toHaveValue("54321");
  await expect(panel.getByLabel("Conexão oficial")).toHaveValue("");
});

test("caixas da organização persistem sem número real",async({page,isMobile})=>{
 test.setTimeout(90000);
 await signIn(page);
 await page.goto("/channels/meta/connect");
 const boxes=page.getByRole('region',{name:'Caixas do WhatsApp oficial'});
 await boxes.getByRole('textbox').fill('Construtora\nAgência\nJRC Institucional');
 const posted=page.waitForResponse(r=>r.url().endsWith('/v1/meta-onboarding/inboxes')&&r.request().method()==='POST');
 await boxes.getByText('Salvar caixas').click();
 expect((await posted).status()).toBe(200);
 await expect(boxes.getByText('Aguardando número oficial')).toHaveCount(3);
 await page.reload();
 for(const name of ['Construtora','Agência','JRC Institucional'])await expect(boxes.getByText(name,{exact:true})).toBeVisible();
 if(process.env.JRC_VISUAL_DIR)await boxes.screenshot({path:join(process.env.JRC_VISUAL_DIR,isMobile?'caixas-mobile.png':'caixas.png')});
});
