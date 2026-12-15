import { it, expect } from "vitest";
import * as native from "@jrc/contracts";
import { simulateConversation } from "../../src/modules/automations/simulation.js";
const clock = "2026-12-14T11:30:00.000Z";
async function run(
  seconds: number,
  text?: string,
  now = clock,
  holidays: string[] = [],
) {
  expect(native.idleReceptionFlow).toBeTypeOf("function");
  const graph = native.idleReceptionFlow(holidays);
  expect(native.validateAutomationGraph(graph)).toEqual([]);
  const root = {
    automationId: "11111111-1111-4111-8111-111111111111",
    version: 1,
    runtimeStateVersion: 2 as const,
    graph,
  };
  return simulateConversation(
    root,
    {
      text: "Oi",
      clock: now,
      events: [
        ...(seconds ? [{ type: "ELAPSE" as const, seconds }] : []),
        ...(text ? [{ type: "MESSAGE" as const, text }] : []),
      ],
    },
    async () => root,
  );
}
it.each([
  [299, 0],
  [300, 1],
  [600, 2],
  [900, 3],
  [960, 4],
])("observes the correct idle stage at %i seconds", async (s, i) => {
  const result = await run(s);
  expect(result.status).toBe(i === 4 ? "COMPLETED" : "WAITING");
  expect(result.effects.map((e) => e.payload.text)).toHaveLength(i + 1);
});
it("interrupts any collection stage on normalized MENU or SAIR", async () => {
  for (const t of [0, 300, 600, 900]) {
    const menu = await run(t, " mEnU ");
    expect(menu.wait?.nodeId).toBe("ask0");
    expect((await run(t, "sair")).status).toBe("COMPLETED");
    expect((await run(t, "oi")).effects.at(-1)?.payload.text).toBe(
      "Resposta registrada.",
    );
  }
});
it("observes exclusive closing and holidays in local time", async () => {
  expect((await run(0, undefined, "2026-12-18T19:44:00.000Z")).status).toBe(
    "WAITING",
  );
  expect((await run(0, undefined, "2026-12-18T19:45:00.000Z")).status).toBe(
    "COMPLETED",
  );
  expect((await run(0, undefined, clock, ["2026-12-14"])).status).toBe(
    "COMPLETED",
  );
});

import {
  applyChoice,
  buildLigoDraft,
  parseLigo,
} from "../../../web/src/automations/ligo.js";
it.each([
  ["==", "sim", "aceito"],
  ["==", "SIM", "alternativo"],
  ["!=", "nao", "aceito"],
  ["!=", "sim", "alternativo"],
])("runs the confirmed R2 decision %s %s", async (operador, text, expected) => {
  const [a, b, c, d, end] = ["a", "b", "c", "d", "e"].map((k) =>
    k.repeat(24),
  ) as [string, string, string, string, string];
  const raw = [
    {
      bot: "Test",
      nav: "",
      nodes: [a, b, c, d, end].map((id, i) => ({
        id,
        type: ["StartPoint", "Conditional", "Text", "Text", "Text"][i],
        fields: ["", i === 2 ? "aceito" : "alternativo"],
      })),
      edges: [
        [a, b],
        [b, c],
        [b, d],
        [c, end],
        [d, end],
      ].map(([s, t], i) => [
        String(i).repeat(24),
        "Edge from " + s + " to " + t,
      ]),
    },
  ];
  const source = buildLigoDraft(parseLigo(JSON.stringify(raw))[0]!, true);
  source.nodes[4] = {
    id: end,
    type: "end",
    label: "Fim",
    position: { x: 1, y: 1 },
    data: {},
  };
  const graph = applyChoice(source, {
    condition: {
      group: a,
      id: b,
      routes: [{ operador, variavel: "old", valor: "private", id_destino: c }],
    },
    field: "message",
    value: "sim",
    escape: d,
  });
  expect(native.validateAutomationGraph(graph)).toEqual([]);
  const root = {
    automationId: "11111111-1111-4111-8111-111111111111",
    version: 1,
    runtimeStateVersion: 2 as const,
    graph,
  };
  const result = await simulateConversation(
    root,
    { text, clock },
    async () => root,
  );
  expect(result.status).toBe("COMPLETED");
  expect(result.effects.map((e) => e.payload.text)).toEqual([expected]);
});

const questionGraph = () => {
  const n = (id: string, type: string, data: Record<string, unknown> = {}) => ({
    id,
    label: id,
    type,
    data,
    position: { x: 0, y: 0 },
  });
  const e = (source: string, target: string, port = "next") => ({
    id: source + port,
    source,
    target,
    port,
  });
  return {
    nodes: [
      n("start", "start"),
      n("first", "input", {
        inputConfigVersion: 1,
        text: "Primeira?",
        variable: "resposta2",
        timeoutSeconds: 5,
      }),
      n("ok", "message", { text: "Concluído" }),
      n("end", "end"),
    ],
    edges: [
      e("start", "first"),
      e("first", "ok"),
      e("first", "end", "timeout"),
      e("ok", "end"),
    ],
  };
};
it("inserts another form question on success only and runs both captures", async () => {
  const original = questionGraph();
  const graph = native.appendFlowQuestion(
    original,
    "first",
    "second",
    "continue",
  )!;
  expect(native.validateAutomationGraph(graph)).toEqual([]);
  expect(original.nodes).toHaveLength(4);
  expect(graph.edges).toContainEqual(original.edges[2]);
  const root = {
    automationId: "11111111-1111-4111-8111-111111111111",
    version: 1,
    runtimeStateVersion: 2 as const,
    graph,
  };
  const success = await simulateConversation(
    root,
    { text: "Oi", clock, replies: ["um", "dois"] },
    async () => root,
  );
  expect(success.state.variables).toMatchObject({
    resposta2: "um",
    resposta3: "dois",
  });
  expect(success.effects.map((e) => e.payload.text)).toContain("Concluído");
  const expired = await simulateConversation(
    root,
    { text: "Oi", clock, events: [{ type: "ELAPSE", seconds: 6 }] },
    async () => root,
  );
  expect(expired.effects.map((e) => e.payload.text)).not.toContain("Concluído");
  expect(expired.state.variables.resposta3).toBeUndefined();
});
it("refuses ambiguous routes, duplicate IDs and unsupported sources", () => {
  const graph = questionGraph();
  for (const id of ["end", "unknown"])
    expect(
      native.appendFlowQuestion(graph, id, "second", "continue"),
    ).toBeNull();
  expect(
    native.appendFlowQuestion(graph, "first", "first", "continue"),
  ).toBeNull();
  graph.edges.push({ ...graph.edges[1]!, id: "another" });
  expect(
    native.appendFlowQuestion(graph, "first", "second", "continue"),
  ).toBeNull();
  graph.edges.at(-1)!.port = "review-1";
  expect(
    native.appendFlowQuestion(graph, "first", "second", "continue"),
  ).toBeNull();
});
