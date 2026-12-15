import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseLigo,
  buildLigoDraft,
} from "../../../web/src/automations/ligo.js";
import {
  readReviewPlan,
  applyReviewPlan,
} from "../../../web/src/automations/ligo-review-plan.js";
import { validateAutomationGraph } from "@jrc/contracts";
if (process.env.JRC_REVIEW_MAPS)
  it("covers every reviewed snapshot, defers context and keeps incomplete flows blocked", () => {
    let markers = 0,
      inputs = 0,
      summaries = 0,
      modern = false;
    let apis = 0,
      scripts = 0,
      disabled = 0,
      prepared = 0,
      transforms = 0,
      conditions = 0,
      modes = 0,
      switches = 0;
    for (const k of ["lens", "ativa", "medical", "financeiro", "samaritano"]) {
      const load = (file: string) =>
        readFileSync(
          join(process.env.JRC_REVIEW_MAPS!, k, file + ".json"),
          "utf8",
        );
      const maps = parseLigo(load("mapa")),
        p = readReviewPlan(load("revisao"), maps);
      modern ||= p.items.some((r) => r.kind === "APIV2" && !!r.profile);
      apis += p.items.filter((x) => x.kind === "APIV2").length;
      scripts += p.items.filter((x) => x.kind === "Script").length;
      for (const d of maps) {
        const g = applyReviewPlan(buildLigoDraft(d, false), d, p);
        expect(validateAutomationGraph(g).length).toBeGreaterThan(0);
        disabled += g.nodes.filter(
          (n) => n.type === "unsupported" && n.data.sourceType === "APIV2",
        ).length;
        prepared += g.nodes.filter((n) => n.type === "http").length;
        markers += g.nodes.filter(
          (n) =>
            n.type === "data-set" &&
            String(n.data.target).startsWith("escolha_"),
        ).length;
        inputs += g.nodes.filter((n) => n.type === "input").length;
        summaries += g.nodes.filter(
          (n) => n.data.operation === "ORDER_SUMMARY",
        ).length;
        transforms += g.nodes.filter((n) => n.type === "expression").length;
        conditions += g.nodes.filter((n) => n.type === "condition").length;
        modes += g.nodes.filter(
          (n) => n.type === "data-set" && n.data.target === "pedido_modalidade",
        ).length;
        switches += g.nodes.filter((n) => n.type === "switch").length;
        expect(g.nodes.some((n) => n.type === "code")).toBe(false);
      }
    }
    expect(modes).toBe(6);
    if (modern) expect([markers, inputs, summaries]).toEqual([10, 19, 2]);
    expect([
      apis,
      scripts,
      disabled,
      prepared,
      transforms,
      conditions,
      switches,
    ]).toEqual([48, 107, 40, 8, modern ? 7 : 5, 1, 2]);
  });
import {
  prepareApiRoute,
  reviewDecision,
  type ReviewItem,
} from "../../../web/src/automations/ligo-review-plan.js";
import {
  simulateConversation,
  type SimulationInput,
} from "../../src/modules/automations/simulation.js";
import { executeAutomation } from "../../src/modules/automations/engine.js";
import type { PublishedAutomation } from "../../src/modules/automations/types.js";
import { vi } from "vitest";

const nodeId = "a".repeat(24),
  group = "b".repeat(24);
const record: ReviewItem = {
  id: nodeId,
  group,
  kind: "APIV2",
  purpose: "RECENT",
  method: "POST",
  timeout: 20,
};
const noExternal = async () => {
  throw Error("external access");
};
function lab(r: ReviewItem): PublishedAutomation {
  const graph = prepareApiRoute(r);
  const query = graph.nodes.find((n) => n.type === "http")!;
  expect(query.data).toMatchObject({
    credentialId: "",
    url: "",
    retryAttempts: 0,
  });
  expect(validateAutomationGraph(graph).length).toBeGreaterThan(0);
  Object.assign(query.data, {
    credentialId: "11111111-1111-4111-8111-111111111111",
    credentialRevision: 1,
    url: "https://example.test/orders",
  });
  expect(validateAutomationGraph(graph)).toEqual([]);
  return {
    automationId: "22222222-2222-4222-8222-222222222222",
    version: 1,
    runtimeStateVersion: 2,
    graph,
  };
}
it("routes synthetic response bodies without leaking extra fields or sending traffic", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    for (const [purpose, body, result] of [
      [
        "RECENT",
        '[{"numeroPedido":"A","os":"B","status":"ok","linkDetalhePedido":"demo","extra":true}]',
        "ok",
      ],
      ["OPEN", "[]", "invalid"],
      ["BY_ORDER", "{", "invalid"],
      ["OPEN", "[{}]", "invalid"],
      ["RECENT", '{"erros":[{}]}', "invalid"],
      ["LOOKUP", '{"nome":"Teste"}', "ok"],
      ["LOOKUP", "{}", "invalid"],
    ] as const) {
      const root = lab({ ...record, purpose });
      const res = await simulateConversation(
        root,
        {
          text: "start",
          events: [
            {
              type: "HTTP_RESPONSE",
              nodeId: "query",
              outcome: "success",
              status: 200,
              body,
            },
          ],
        } as SimulationInput,
        noExternal,
      );
      expect(res.status).toBe("COMPLETED");
      expect(res.effects.at(-1)?.payload.text).toBe(
        result === "ok" ? "Resposta processada." : "Revisar dados da resposta.",
      );
      if (result === "ok")
        expect(res.state.variables.resultado).toEqual(
          purpose === "LOOKUP"
            ? { nome: "Teste" }
            : {
                numeroPedido: "A",
                os: "B",
                status: "ok",
                linkDetalhePedido: "demo",
              },
        );
    }
    for (const outcome of [
      "client_error",
      "server_error",
      "timeout",
      "unknown",
    ] as const) {
      const event =
        outcome === "timeout" || outcome === "unknown"
          ? { type: "HTTP_RESPONSE", nodeId: "query", outcome }
          : {
              type: "HTTP_RESPONSE",
              nodeId: "query",
              outcome,
              status: outcome === "server_error" ? 503 : 400,
              body: "{}",
            };
      const res = await simulateConversation(
        lab(record),
        { text: "start", events: [event] } as SimulationInput,
        noExternal,
      );
      expect(res.status).toBe("COMPLETED");
      expect(res.state.variables.resultado).toBeUndefined();
      expect(res.effects.at(-1)?.payload.text).toContain(outcome);
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(() => prepareApiRoute({ ...record, purpose: "CONTEXT" })).toThrow();
  } finally {
    fetch.mockRestore();
  }
});
if (process.env.JRC_REVIEW_MAPS)
  it("checks reviewed response exits in the engine and both open interval boundaries", async () => {
    let cases = 0,
      windows = 0,
      apis = 0;
    for (const k of ["lens", "ativa", "medical", "financeiro", "samaritano"]) {
      const load = (file: string) =>
        readFileSync(
          join(process.env.JRC_REVIEW_MAPS!, k, file + ".json"),
          "utf8",
        );
      const maps = parseLigo(load("mapa")),
        plan = readReviewPlan(load("revisao"), maps);
      for (const r of plan.items) {
        if (r.kind === "APIV2" && r.purpose !== "CONTEXT") {
          lab(r);
          apis++;
        }
        if (r.kind !== "Conditional") continue;
        if (r.purpose === "WINDOW") {
          expect(
            ["09:00", "09:01", "17:59", "18:00", "25:00"].map((v) =>
              reviewDecision(r, v),
            ),
          ).toEqual([r.no, r.yes, r.yes, r.no, null]);
          windows++;
          continue;
        }
        const d = maps.find((d) => d.root === r.group)!;
        const g = applyReviewPlan(buildLigoDraft(d, false), d, plan);
        if (r.purpose === "AVAILABLE") {
          expect(
            g.edges
              .filter((e) => e.source === r.id)
              .map((e) => e.port)
              .sort(),
          ).toEqual(["no", "yes"]);
          expect(reviewDecision(r, "true")).toBe(r.yes);
          expect(reviewDecision(r, "false")).toBe(r.no);
          continue;
        }
        const sw = g.nodes.find((n) => n.id === r.id)!;
        const destinations = [
          ...new Set(r.cases.map((c) => c.target)),
          "fallback",
        ];
        const node = (id: string, type: string, data = {}) => ({
          id,
          label: id,
          type,
          data,
          position: { x: 0, y: 0 },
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
            sw,
            ...destinations.map((t) => node(t, "message", { text: t })),
            node("end", "end"),
          ],
          edges: [
            edge("start", sw.id),
            ...g.edges.filter((e) => e.source === r.id),
            edge(r.id, "fallback", "default"),
            ...destinations.map((t) => edge(t, "end")),
          ],
        };
        expect(validateAutomationGraph(graph)).toEqual([]);
        for (const c of [
          ...r.cases,
          { value: "outra resposta", target: "fallback" },
        ]) {
          const run = await executeAutomation(
            {
              automationId: "22222222-2222-4222-8222-222222222222",
              version: 1,
              runtimeStateVersion: 2,
              graph,
            },
            { eventType: "MESSAGE", text: c.value, now: new Date() },
            noExternal,
          );
          expect(run.effects.at(-1)?.payload.text).toBe(c.target);
          cases++;
        }
      }
    }
    expect([cases, windows, apis]).toEqual([14, 6, 8]);
  });

import { prepareFormRoute } from "../../../web/src/automations/ligo-review-plan.js";
it("checks three invalid attempts and resumes a multi-step form on a valid second try", async () => {
  for (const [inputType, answer] of [
    ["cpf", "529.982.247-25"],
    ["email", "teste@example.test"],
  ] as const) {
    const graph = prepareFormRoute({
      id: nodeId,
      group,
      kind: "Form",
      purpose: "QUESTIONS",
      questions: [
        { inputType, text: "Documento ou contato?", variable: "captura_dado" },
        { inputType: "text", text: "Cidade?", variable: "captura_cidade" },
      ],
    });
    expect(validateAutomationGraph(graph)).toEqual([]);
    const root = {
      automationId: "22222222-2222-4222-8222-222222222222",
      version: 1,
      runtimeStateVersion: 2 as const,
      graph,
    };
    const fail = await simulateConversation(
      root,
      { text: "oi", replies: ["x", "x", "x"] },
      noExternal,
    );
    expect(fail.status).toBe("COMPLETED");
    expect(fail.state.variables.captura_dado).toBeUndefined();
    expect(fail.effects.at(-1)?.payload.text).toBe("Tentativas esgotadas.");
    const ok = await simulateConversation(
      root,
      { text: "oi", replies: ["x", answer, "Cidade teste"] },
      noExternal,
    );
    expect(ok.status).toBe("COMPLETED");
    expect(ok.state.variables.captura_dado).toBe(
      answer.replace(/[.-]/g, inputType === "cpf" ? "" : "."),
    );
    expect(ok.state.variables.captura_cidade).toBe("Cidade teste");
  }
});
import { renderAutomationIoPayload } from "../../src/modules/automations/io-payload.js";
import { executeDataNode } from "../../src/modules/automations/data-nodes.js";
import { validateRequestProfile } from "../../src/modules/automations/http-request-profile.js";
it("routes all order modes through the rendered POST and the actual simulation engine", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    for (const [i, purpose] of (
      ["RECENT", "OPEN", "BY_ORDER"] as const
    ).entries()) {
      const root = lab({ ...record, purpose, profile: "ORDERS" });
      const node = root.graph.nodes.find((n) => n.type === "http")!;
      const { body } = renderAutomationIoPayload({
        runtimeStateVersion: 2,
        variables: {
          codigo_cliente: 33,
          telefone_nacional: "1100000000",
          os_pedido: "001",
        },
        body: JSON.parse(String(node.data.bodyJson)),
      });
      expect(body).toEqual({
        codigoCliente: 33,
        telefone: "1100000000",
        opcaoConsulta: i + 1,
        ...(i === 2 ? { os: "001" } : {}),
      });
      validateRequestProfile(purpose, body);
      for (const [response, expected] of [
        [
          '{"data":[{"numeroPedido":12,"status":"ok","os":"001"}]}',
          "Pedidos encontrados.",
        ],
        ['{"pedidos":[]}', "Nenhum pedido encontrado."],
        ['{"erros":[{"mensagem":"private"}]}', "Consulta recusada."],
        ["{", "Revisar dados da resposta."],
        ["null", "Revisar dados da resposta."],
      ] as const) {
        const run = await simulateConversation(
          root,
          {
            text: "start",
            events: [
              {
                type: "HTTP_RESPONSE",
                nodeId: "query",
                outcome: "success",
                status: 200,
                body: response,
              },
            ],
          } as SimulationInput,
          noExternal,
        );
        expect(run.status).toBe("COMPLETED");
        expect(run.effects.at(-1)?.payload.text).toBe(expected);
      }
    }
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
if (process.env.JRC_REVIEW_MAPS)
  it("matches every reviewed exit and preserves diagrams without a plan", () => {
    let count = 0;
    for (const k of ["lens", "samaritano"]) {
      const load = (file: string) =>
        readFileSync(
          join(process.env.JRC_REVIEW_MAPS!, k, file + ".json"),
          "utf8",
        );
      const maps = parseLigo(load("mapa")),
        plan = readReviewPlan(load("revisao"), maps);
      for (const d of maps) {
        const draft = buildLigoDraft(d, false),
          g = applyReviewPlan(draft, d, plan);
        for (const r of plan.items) {
          if (r.group !== d.root) continue;
          const node = g.nodes.find((n) => n.id === r.id)!;
          const next = (source: string, port: string) =>
            g.edges.find((e) => e.source === source && e.port === port)?.target;
          const target = d.edges.find((e) => e.source === r.id)?.target;
          if (r.kind === "Script" && r.marker) {
            const variables = {};
            executeDataNode(node.type, node.data, variables, "json");
            expect(variables).toEqual({ [r.marker.variable]: r.marker.value });
          } else if (r.kind === "APIV2" && r.profile === "ORDERS") {
            expect(node.data.target).toBe("pedidos_retorno");
            expect(g.nodes.find((n) => n.id === target)?.data.operation).toBe(
              "ORDER_SUMMARY",
            );
          } else if (r.kind === "Form") {
            let id = r.id;
            for (const question of r.questions) {
              expect(g.nodes.find((n) => n.id === id)?.data.variable).toBe(
                question.variable,
              );
              id = next(id, "next")!;
            }
            expect(id).toBe(target);
            count++;
            continue;
          } else if (r.kind !== "Script" || !r.summary) continue;
          expect(next(node.id, "success")).toBe(target);
          count++;
        }
        expect(draft).toEqual(buildLigoDraft(d, false));
      }
    }
    if (count) expect(count).toBe(31);
  });
import { prepareQueryRoute } from "../../../web/src/automations/ligo-review-plan.js";
it("collects typed input, handles failed attempts and projects the response in the same rehearsal", async () => {
  for (const purpose of ["RECENT", "OPEN", "BY_ORDER", "LOOKUP"] as const) {
    const orders = purpose !== "LOOKUP";
    const r = {
      ...record,
      purpose,
      profile: orders ? ("ORDERS" as const) : ("DOCUMENT" as const),
    };
    const root = lab(r);
    const graph = prepareQueryRoute(r);
    const query = graph.nodes.find((n) => n.id === "query")!;
    query.data = root.graph.nodes.find((n) => n.id === "query")!.data;
    expect(validateAutomationGraph(graph)).toEqual([]);
    const phone = "+55 11 90000-0000";
    const run = await simulateConversation(
      { ...root, graph },
      {
        text: "oi",
        events: [
          ...(orders
            ? [phone, "bad", "123", ...(purpose === "BY_ORDER" ? ["0005"] : [])]
            : ["529.982.247-25"]
          ).map((text) => ({ type: "MESSAGE", text })),
          {
            type: "HTTP_RESPONSE",
            nodeId: "query",
            outcome: "success",
            status: 200,
            body: orders ? '{"pedidos":[]}' : '{"nome":"Teste"}',
          },
        ],
      } as SimulationInput,
      noExternal,
    );
    expect(run.status).toBe("COMPLETED");
    if (orders) {
      expect(run.state.variables).toMatchObject({
        telefone_nacional: "11900000000",
        codigo_cliente: 123,
        resultado: { status: "EMPTY" },
      });
      if (purpose === "BY_ORDER")
        expect(run.state.variables.os_pedido).toBe("0005");
      const fail = await simulateConversation(
        { ...root, graph },
        { text: "oi", replies: [phone, "x", "y"] },
        noExternal,
      );
      expect(fail.effects.at(-1)?.payload.text).toBe("Tentativas esgotadas.");
      expect(fail.state.variables.codigo_cliente).toBeUndefined();
    } else
      expect(run.state.variables).toMatchObject({
        cpf_formatado: "529.982.247-25",
        resultado: { nome: "Teste" },
      });
  }
});
