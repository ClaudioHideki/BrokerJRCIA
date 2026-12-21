import { test, expect } from "@playwright/test";
import { join } from "node:path";
import { signIn } from "./helpers.js";

test("runs all WhatsApp Flow outcomes in the local Playground", async ({
  page,
  isMobile,
}) => {
  test.skip(
    process.env.JRC_E2E_WHATSAPP_FLOW !== "1",
    "Requires the isolated Meta flow fixture",
  );
  test.setTimeout(90000);
  const connectionId = process.env.JRC_E2E_FLOW_CONNECTION;
  expect(connectionId).toBeTruthy();
  await signIn(page);
  const node = (
    id: string,
    type: string,
    data: Record<string, unknown> = {},
    i = 0,
  ) => ({
    id,
    label: id,
    type,
    data,
    position: { x: 80 + 280 * (i % 3), y: 80 + 220 * Math.floor(i / 3) },
  });
  const edge = (source: string, target: string, port = "next") => ({
    id: source + port,
    source,
    target,
    port,
  });
  const graph = {
    nodes: [
      node("start", "start"),
      node(
        "form",
        "whatsapp-flow",
        {
          flowVersion: 1,
          connectionId,
          flowId: "12345",
          screen: "INICIO",
          body: "Qual serviço você procura?",
          cta: "Escolher serviço",
          responseField: "setor",
          variable: "escolha",
          timeoutSeconds: 30,
        },
        1,
      ),
      node("ok", "message", { text: "Setor escolhido {{escolha}}" }, 2),
      node("late", "message", { text: "Tempo encerrado" }, 3),
      node("bad", "message", { text: "Falha no formulário" }, 4),
      node("end", "end", {}, 5),
    ],
    edges: [
      edge("start", "form"),
      edge("form", "ok", "completed"),
      edge("form", "bad", "error"),
      edge("form", "late", "timeout"),
      ...["ok", "bad", "late"].map((id) => edge(id, "end")),
    ],
  };
  // Supply a connected test graph at creation. Save, reads and simulations hit the isolated API.
  await page.route("**/v1/automations", (route) => {
    const req = route.request();
    return req.method() === "POST"
      ? route.continue({
          postData: JSON.stringify({ ...req.postDataJSON(), graph }),
        })
      : route.continue();
  });
  await page.goto("/automations/new");
  await page
    .getByLabel("Nome da automação")
    .fill(isMobile ? "Retorno móvel" : "Retorno desktop");
  await page.getByLabel('Modelo inicial').selectOption('WELCOME');
  await page.getByRole("button", { name: "Criar e abrir editor" }).click();
  await page.getByRole("tab", { name: "Playground" }).click();
  for (const scenario of ["complete", "error", "timeout"]) {
    await page.getByRole("button", { name: "Mensagem de teste" }).click();
    await page.getByRole("button", { name: "Testar", exact: true }).click();
    const panel = page.locator(".wa-simulation");
    await expect(panel).toBeVisible();
    await expect(page.getByLabel("Próxima resposta")).toHaveCount(0);
    if (scenario === "complete") {
      await panel.getByLabel("Resposta de teste · setor").fill("Vendas");
      expect(
        await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
      if (process.env.JRC_VISUAL_DIR)
        await panel.screenshot({
          path: join(
            process.env.JRC_VISUAL_DIR,
            "resposta-flow" + (isMobile ? "-mobile" : "") + ".png",
          ),
        });
      await panel.getByRole("button", { name: "Simular conclusão" }).click();
      await expect(
        page.getByText("Setor escolhido Vendas", { exact: true }),
      ).toBeVisible();
    } else if (scenario === "error") {
      await panel.getByRole("button", { name: "Simular falha" }).click();
      await expect(
        page
          .getByText("Falha no formulário", { exact: true })
          .filter({ visible: true })
          .last(),
      ).toBeVisible();
    } else {
      await page
        .getByRole("button", { name: "Avançar até o fim da espera" })
        .click();
      await expect(
        page
          .getByText("Tempo encerrado", { exact: true })
          .filter({ visible: true })
          .last(),
      ).toBeVisible();
    }
    await expect(panel).toHaveCount(0);
  }
});
