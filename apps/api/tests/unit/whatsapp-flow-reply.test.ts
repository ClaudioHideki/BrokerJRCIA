import { it, expect } from "vitest";
import {
  simulateConversation,
  SimulationInputSchema,
} from "../../src/modules/automations/simulation.js";
import { executeAutomation } from "../../src/modules/automations/engine.js";
import { validateAutomationGraph } from "@jrc/contracts";
const node = (
  id: string,
  type: string,
  data: Record<string, unknown> = {},
) => ({ id, label: id, type, data, position: { x: 0, y: 0 } });
const edge = (source: string, target: string, port = "next") => ({
  id: source + port,
  source,
  target,
  port,
});
const config = {
  flowVersion: 1,
  connectionId: "51ad0a82-8987-4d9c-a061-5468d57a3a86",
  flowId: "12345",
  screen: "INICIO",
  body: "Olá",
  cta: "Abrir",
  responseField: "setor",
  variable: "escolha",
  timeoutSeconds: 15,
};
const nodes = [
  node("start", "start"),
  node("form", "whatsapp-flow", config),
  node("ok", "message", { text: "Sua escolha {{escolha}}" }),
  node("late", "message", { text: "Expirado" }),
  node("bad", "message", { text: "Falhou" }),
  node("end", "end"),
];
const graph = {
  nodes,
  edges: [
    edge("start", "form"),
    edge("form", "ok", "completed"),
    edge("form", "late", "timeout"),
    edge("form", "bad", "error"),
    ...["ok", "late", "bad"].map((id) => edge(id, "end")),
  ],
};
const root = {
  automationId: "11111111-1111-4111-8111-111111111111",
  version: 1,
  runtimeStateVersion: 2 as const,
  graph,
};
const clock = "2026-12-14T12:00:00Z";
const run = (events: any[] = []) =>
  simulateConversation(root, { clock, text: "Olá", events }, async () => root);
const elapsed = (seconds: number) => ({ type: "ELAPSE", seconds });
const reply = (waitId: string) => ({
  type: "FLOW_REPLY",
  waitId,
  nodeId: "form",
  fields: { setor: "Vendas", extra: "ignorado" },
});
it("simulates, correlates and maps only the configured field before continuing", async () => {
  const first = await run();
  expect(first.flowWait).toMatchObject({
    nodeId: "form",
    field: "setor",
    cta: "Abrir",
  });
  expect(first.effects).toHaveLength(0);
  const result = await run([elapsed(14), reply(first.wait!.waitId!)]);
  expect(result.status).toBe("COMPLETED");
  expect(result.state.variables.escolha).toBe("Vendas");
  expect(result.effects[0]?.payload.text).toBe("Sua escolha Vendas");
  expect(JSON.stringify(result)).not.toContain("ignorado");
});
it("expires exactly at deadline and refuses late or repeated replies", async () => {
  const event = reply((await run()).wait!.waitId!);
  expect((await run([elapsed(15)])).effects[0]?.payload.text).toBe("Expirado");
  for (const events of [
    [elapsed(15), event],
    [event, event],
  ])
    await expect(run(events)).rejects.toThrow("NOT_WAITING");
});
it("rejects stale wait, wrong node and plain messages and routes errors", async () => {
  const event = reply((await run()).wait!.waitId!);
  for (const invalid of [
    { ...event, waitId: root.automationId },
    { ...event, nodeId: "other" },
    { type: "MESSAGE", text: "Vendas" },
  ])
    await expect(run([invalid])).rejects.toThrow("FLOW_WAIT_MISMATCH");
  for (const error of [
    { type: "FLOW_ERROR", nodeId: "form", waitId: event.waitId },
    { ...event, fields: { other: "x" } },
  ]) {
    const result = await run([error]);
    expect(result.effects[0]?.payload.text).toBe("Falhou");
    expect(result.state.variables.escolha).toBeUndefined();
  }
});
it("rejects raw tokens and nested fields, blocks publication and live execution", async () => {
  expect(validateAutomationGraph(graph).map((x) => x.code)).toEqual([
    "RUNTIME_UNAVAILABLE",
  ]);
  for (const fields of [
    { flow_token: "x" },
    { setor: { nested: "x" } },
    { constructor: "x" },
  ])
    expect(
      SimulationInputSchema.safeParse({
        text: "x",
        events: [{ ...reply(root.automationId), fields }],
      }).success,
    ).toBe(false);
  await expect(
    executeAutomation(
      root,
      { text: "Olá", eventType: "MESSAGE", now: new Date(clock) },
      async () => root,
    ),
  ).rejects.toThrow("FLOW_TRANSPORT_DISABLED");
});
