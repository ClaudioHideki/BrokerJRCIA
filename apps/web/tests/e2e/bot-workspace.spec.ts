import { expect, test } from "@playwright/test";
import { signIn } from "./helpers.js";
import { join } from "node:path";
test("creates, finds and configures a draft bot without activating a channel", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  page.setDefaultTimeout(12000);
  async function capture(area: string) {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    if (process.env.JRC_VISUAL_DIR)
      await page.screenshot({
        path: join(
          process.env.JRC_VISUAL_DIR,
          area + (isMobile ? "-mobile" : "") + ".png",
        ),
        fullPage: area !== "configuracao",
        mask: [
          page.getByText(/@example\.test$/),
          page.locator(".bot-dialog dd").first(),
        ],
        maskColor: "#dfe8f1",
        animations: "disabled",
      });
  }
  const label = isMobile ? "Recepção móvel" : "Recepção de clientes";
  await page.goto("/automations");
  await page.getByRole("link", { name: "Criar bot" }).click();
  await page.getByLabel("Modelo inicial").selectOption("IDLE_RECEPTION");
  await page.getByLabel("Nome da automação").fill(label);
  await page.getByLabel("Nome da automação").blur();
  const description = page.getByRole("textbox", {
    name: "Descrição do bot",
    exact: true,
  });
  await expect(description).toHaveAttribute("maxlength", "150");
  await description.fill("Atendimento inicial");
  await expect(page.getByText("19/150", { exact: true })).toBeVisible();
  await capture("criar");
  await page.getByRole("button", { name: "Criar e abrir editor" }).click();
  await expect(
    page.getByRole("button", { name: "Configurar Expediente" }),
  ).toBeVisible();
  await capture("editor");
  const palette = page.getByText("Referência Ligo · 142 blocos");
  await palette.click();
  const search = page.getByLabel("Pesquisar referência");
  await search.fill("formulario");
  await expect(page.getByText("Formulário", { exact: true })).toBeVisible();
  await search.fill("ticket");
  await expect(page.getByText("18 resultados")).toBeVisible();
  await expect(page.locator(".ligo-palette li small").first()).toBeVisible();
  await page.getByLabel("Biblioteca de origem").selectOption("URA");
  await search.fill("audio");
  await expect(page.getByText("8 resultados")).toBeVisible();
  await expect(page.getByText(/Referência de voz/)).toBeVisible();
  const visibleResult = page.locator(".ligo-palette li").first();
  await expect(visibleResult).toBeVisible();
  expect(await visibleResult.evaluate(row => {
    const panel = row.closest(".flows-palette")!.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    return rect.top >= panel.top && rect.bottom <= panel.bottom;
  })).toBe(true);
  await capture("biblioteca");
  await expect(page.locator(".ligo-palette button")).toHaveCount(0);
  expect(
    await page
      .locator(".ligo-palette")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await palette.click();
  await page.goto("/automations");
  await expect(page.getByRole("heading", { name: label })).toBeVisible();
  await capture("bots");
  await page.getByLabel("Buscar bots").fill(label);
  await page.getByText("Filtros e indicadores", {exact:true}).click();
  await page.getByLabel("Estado do bot").selectOption("DRAFT");
  await expect(page.getByRole("article")).toHaveCount(1);
  const card = page.getByRole("article").filter({ hasText: label }).first();
  const options = card.getByRole("button", { name: "Opções" });
  await options.click();
  await expect(options).toHaveAttribute("aria-expanded", "true");
  await capture("opcoes");
  await page.getByLabel("Buscar bots").click();
  await expect(options).toHaveAttribute("aria-expanded", "false");
  await options.click();
  await card.getByRole("button", { name: "Configurações" }).click();
  const dialog = page.getByRole("dialog", { name: "Configurações do bot" });
  await expect(dialog.getByRole("link", { name: "Caixas e números da Meta" })).toHaveAttribute("href", "/channels/meta/connect");
  await dialog.getByLabel("Nome do bot").fill(label + " atualizado");
  await expect(dialog.getByRole("link")).toHaveCount(0);
  await dialog.getByLabel("Nome do bot").blur();
  await expect(
    dialog.getByRole("textbox", { name: "Descrição do bot", exact: true }),
  ).toHaveValue("Atendimento inicial");
  await dialog
    .getByRole("textbox", { name: "Descrição do bot", exact: true })
    .fill("Recepção atualizada");
  await capture("configuracao");
  const stale = await page.context().newPage();
  await stale.goto("/automations");
  await stale
    .getByRole("article")
    .filter({ hasText: label })
    .first()
    .getByRole("button", { name: "Opções" })
    .click();
  await stale
    .getByRole("article")
    .filter({ hasText: label })
    .first()
    .getByRole("button", { name: "Configurações" })
    .click();
  await stale.getByLabel("Nome do bot").fill(label + " antigo");
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(
    page.getByRole("heading", { name: label + " atualizado" }),
  ).toBeVisible();
  const conflict = stale.waitForResponse(
    (r) =>
      r.request().method() === "PUT" && r.url().includes("/v1/automations/"),
  );
  await stale.getByRole("button", { name: "Salvar alterações" }).click();
  expect((await conflict).status()).toBe(409);
  await expect(stale.getByRole("alert")).toContainText("O rascunho mudou");
  await stale.close();
  await page.reload();
  const updated = page
    .getByRole("article")
    .filter({ hasText: label + " atualizado" })
    .first();
  await expect(updated).toContainText("Recepção atualizada");
  await updated.getByRole("link", { name: "Editar" }).click();
  await page
    .getByRole("searchbox", { name: "Localizar bloco", exact: true })
    .fill("Expediente");
  await page.getByRole("button", { name: "Ir para Expediente" }).click();
  await expect(page.getByLabel("Nome do bloco")).toHaveValue("Expediente");
  await page.getByRole("tab", { name: "Playground" }).click();
  await page.getByRole("button", { name: "Mensagem de teste" }).click();
  const clock = page.getByLabel("Data e hora do teste (UTC)");
  await clock.fill("2030-01-02T15:00");
  await page.getByRole("button", { name: "Testar", exact: true }).click();
  await page.getByLabel("Próxima resposta").fill("Atendimento");
  await page.getByRole("button", { name: "Enviar resposta no teste" }).click();
  await expect(
    page.getByText("Resposta registrada.", { exact: true }).first(),
  ).toBeVisible();
  const details = page.getByRole("navigation", { name: "Detalhes do teste" });
  expect(
    await details.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await details.getByRole("button", { name: "Respostas" }).click();
  await capture("simulador");
});

test("API v2 and AI draft with Flow dashboard",async({page,isMobile})=>{
 test.setTimeout(90000)
 await signIn(page)
 await page.goto('/automations/new')
 await page.getByLabel('Modelo inicial').selectOption('API_AI')
 const title='Consulta de serviços '+(isMobile?'móvel':'desktop')
 await page.getByLabel('Nome da automação').fill(title)
 await page.getByRole('button',{name:'Criar e abrir editor'}).click()
 await expect(page.getByRole('button',{name:'Configurar Consultar API v2'})).toBeVisible()
 await page.reload()
 await page.getByRole('button',{name:'Configurar Consultar API v2'}).click()
 await expect(page.getByLabel('Método HTTP')).toHaveValue('POST')
 await expect(page.getByLabel('Corpo JSON')).toHaveValue('{"pergunta":"{{message}}"}')
 await page.goto('/automations')
 await page.getByLabel('Buscar bots').fill(title)
 await page.getByText('Filtros e indicadores',{exact:true}).click()
 const overview=page.getByRole('region',{name:'Visão geral do Flow'})
 await expect(overview.locator('dd')).toHaveText(['1','1','1','0'])
 await expect(overview.getByText('Números da Meta')).toHaveAttribute('href','/channels/meta/connect')
 await expect(overview.getByText('Relatório de execuções')).toHaveAttribute('href','/automation-executions')
 if(process.env.JRC_VISUAL_DIR)await overview.screenshot({path:join(process.env.JRC_VISUAL_DIR,isMobile?'overview-mobile.png':'overview.png')})
 const card=page.getByRole('article').filter({hasText:title})
 await card.getByRole('button',{name:'Opções'}).click()
 await card.getByRole('button',{name:'APIs e webhooks'}).click()
 await expect(page.getByRole('button',{name:'Integrações',exact:true})).toHaveAttribute('aria-pressed','true')
 await expect(page.getByRole('link',{name:/Consultar API v2/})).toBeVisible()
 await page.getByRole('button',{name:'Voltar aos bots'}).click()
 await card.getByRole('button',{name:'Opções'}).click()
 await card.getByRole('button',{name:'Configurações'}).click()
 const nav=page.getByRole('navigation',{name:'Configuração do fluxo'})
 await nav.getByText('Integrações',{exact:true}).click()
 await nav.getByRole('link',{name:'Consultar API v2'}).click()
 await expect(page.getByLabel('Nome do bloco')).toHaveValue('Consultar API v2')
 await expect(page.getByLabel('Método HTTP')).toHaveValue('POST')
 await expect(page.getByRole('button',{name:'Salvar',exact:true})).toBeDisabled()
})
