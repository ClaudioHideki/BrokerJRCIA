import { z } from "zod";
import {
  AutomationGraphV1Schema,
  type AutomationGraphV1,
} from "@jrc/contracts";
import { apiDraft, type Diagram } from "./ligo.js";

const id = z.string().regex(/^[0-9a-f]{24}$/);
const identity = { id, group: id };
const choice = z.strictObject({
  value: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[\p{L}\p{M}\d ,.!?()-]+$/u),
  target: id,
});
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const marker = z.strictObject({
  variable: z.string().regex(/^escolha_[a-z][a-z0-9_]{0,50}$/),
  value: choice.shape.value,
});
const question = z
  .strictObject({
    variable: z
      .string()
      .regex(/^(?:captura_[a-z][a-z0-9_]{0,50}|codigo_cliente|os_pedido|cpf)$/),
    text: z
      .string()
      .trim()
      .min(1)
      .max(220)
      .regex(/^[\p{L}\p{M}\d ,.!?()-]+$/u),
    inputType: z.enum(["cpf", "email", "text", "number"]),
    maxAttempts: z.union([z.literal(2), z.literal(3)]).optional(),
  })
  .refine(
    (q) =>
      q.variable.startsWith("captura_") ||
      (q.variable === "cpf" && q.inputType === "cpf" && q.maxAttempts === 3) ||
      (q.variable === "codigo_cliente" &&
        q.inputType === "number" &&
        q.maxAttempts === 2) ||
      (q.variable === "os_pedido" &&
        q.inputType === "text" &&
        q.maxAttempts !== undefined),
  );
const item = z.union([
  z.strictObject({
    ...identity,
    kind: z.literal("Form"),
    purpose: z.literal("QUESTIONS"),
    unlinked: z.literal(true).optional(),
    questions: z
      .array(question)
      .min(1)
      .max(4)
      .refine((xs) => new Set(xs.map((q) => q.variable)).size === xs.length),
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("Script"),
    marker: marker.optional(),
    summary: z.literal(true).optional(),
    purpose: z.enum([
      "CONTEXT",
      "DESTINATION",
      "MARKER",
      "PHONE_BR",
      "CPF_FORMAT",
      "PROTOCOL_SP",
      "BY_ORDER",
      "RECENT",
      "OPEN",
      "RESULT",
    ]),
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("APIV2"),
    profile: z.enum(["ORDERS", "DOCUMENT"]).optional(),
    purpose: z.enum(["CONTEXT", "LOOKUP", "RECENT", "OPEN", "BY_ORDER"]),
    method: z.enum(["GET", "POST", "PATCH", "PUT"]),
    timeout: z.number().int().min(1).max(30).nullable(),
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("Conditional"),
    purpose: z.literal("AVAILABLE"),
    yes: id,
    no: id,
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("Conditional"),
    purpose: z.literal("WINDOW"),
    after: time,
    before: time,
    yes: id,
    no: id,
  }),
  z.strictObject({
    ...identity,
    kind: z.literal("Conditional"),
    purpose: z.literal("RESPONSES"),
    cases: z.array(choice).min(1).max(20),
  }),
]);
const schema = z.strictObject({
  version: z.literal(1),
  bot: id,
  items: z.array(item).min(1).max(5000),
});
export type ReviewPlan = z.infer<typeof schema>;
export type ReviewItem = ReviewPlan["items"][number];
export const purposeLabels: Record<ReviewItem["purpose"], string> = {
  CONTEXT: "Contexto externo adiado",
  DESTINATION: "Destino humano a confirmar",
  MARKER: "Marcação de escolha",
  QUESTIONS: "Coleta de dados",
  PHONE_BR: "Telefone sem DDI",
  CPF_FORMAT: "Máscara de CPF",
  PROTOCOL_SP: "Protocolo por horário",
  LOOKUP: "Consulta de documento",
  RECENT: "Pedidos recentes",
  OPEN: "Pedidos em aberto",
  BY_ORDER: "Consulta por OS",
  RESULT: "Tratamento da resposta",
  AVAILABLE: "Expediente",
  WINDOW: "Faixa de horário",
  RESPONSES: "Resposta exata",
};
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Plano incompatível com o mapa.");
}
export function readReviewPlan(content: string, maps: Diagram[]): ReviewPlan {
  check(content.length <= 2000000);
  const plan = schema.parse(JSON.parse(content.replace(/^\uFEFF/, "")));
  check(plan.bot === maps[0]?.root);
  const byRoot = new Map(maps.map((d) => [d.root, d]));
  const seen = new Set<string>();
  for (const r of plan.items) {
    const d = byRoot.get(r.group),
      key = r.group + "/" + r.id;
    check(
      d &&
        !seen.has(key) &&
        d.nodes.some((n) => n.id === r.id && n.type === r.kind),
    );
    seen.add(key);
    const singleExit = () =>
      d.edges.filter((e) => e.source === r.id).length === 1;
    if (r.kind === "Form")
      check(
        r.unlinked ? !d.edges.some((e) => e.source === r.id) : singleExit(),
      );
    if (r.kind === "Script") {
      if (r.marker) check(r.purpose === "MARKER" && singleExit());
      if (r.summary) {
        check(r.purpose === "RESULT" && singleExit());
        const incoming = d.edges.filter((e) => e.target === r.id);
        const modes = incoming.map((e) => {
          const a = plan.items.find(
            (i) => i.id === e.source && i.group === r.group,
          );
          check(a?.kind === "APIV2" && a.profile === "ORDERS");
          return a.purpose;
        });
        check(modes.sort().join(",") === "BY_ORDER,OPEN,RECENT");
      }
    }
    if (r.kind === "APIV2" && r.profile) {
      check(r.method === "POST" && r.timeout !== null);
      if (r.profile === "DOCUMENT") check(r.purpose === "LOOKUP");
      else {
        check(
          ["OPEN", "BY_ORDER", "RECENT"].includes(r.purpose) && singleExit(),
        );
        const to = d.edges.find((e) => e.source === r.id)!.target;
        check(
          plan.items.some(
            (i) =>
              i.id === to &&
              i.group === r.group &&
              i.kind === "Script" &&
              i.summary,
          ),
        );
      }
    }
    if (
      r.kind === "Script" &&
      ["OPEN", "RECENT", "BY_ORDER"].includes(r.purpose)
    ) {
      const links = d.edges.filter((e) => e.source === r.id);
      check(
        links.length === 1 &&
          plan.items.some(
            (a) =>
              a.kind === "APIV2" &&
              a.group === r.group &&
              a.id === links[0]!.target &&
              a.purpose === r.purpose &&
              a.timeout !== null,
          ),
      );
    }
    if (r.kind !== "Conditional") continue;
    const outgoing = d.edges
      .filter((e) => e.source === r.id)
      .map((e) => e.target);
    const matches = (to: string) =>
      outgoing.filter((x) => x === to).length === 1;
    if (r.purpose === "RESPONSES") {
      check(new Set(r.cases.map((c) => c.value)).size === r.cases.length);
      check(
        r.cases.every((c) => matches(c.target)) &&
          outgoing.every((to) => r.cases.some((c) => c.target === to)),
      );
    } else {
      check(
        r.yes !== r.no && matches(r.yes) && d.nodes.some((n) => n.id === r.no),
      );
      if (r.purpose === "AVAILABLE")
        check(outgoing.length === 2 && matches(r.no));
      else
        check(
          r.after < r.before &&
            outgoing.every((t) => t === r.yes || t === r.no),
        );
    }
  }
  for (const d of maps)
    for (const n of d.nodes)
      if (["APIV2", "Script"].includes(n.type))
        check(seen.has(d.root + "/" + n.id));
  return plan;
}
export function reviewDecision(r: ReviewItem, input: string) {
  if (r.kind !== "Conditional") return null;
  if (r.purpose === "RESPONSES")
    return r.cases.find((c) => c.value === input)?.target ?? null;
  if (r.purpose === "AVAILABLE")
    return input === "true" ? r.yes : input === "false" ? r.no : null;
  if (!time.safeParse(input).success) return null;
  return input > r.after && input < r.before ? r.yes : r.no;
}

export function applyReviewPlan(
  graph: AutomationGraphV1,
  d: Diagram,
  plan: ReviewPlan,
) {
  const records = new Map(
    plan.items.filter((x) => x.group === d.root).map((x) => [x.id, x]),
  );
  let edges = graph.edges.slice();
  const extra: AutomationGraphV1["nodes"] = [];
  const bottom = Math.max(...graph.nodes.map((n) => n.position.y)) + 240;
  function connect(id: string, port: string, source = id) {
    const links = edges.filter((e) => e.source === id);
    check(
      links.length === 1 &&
        /^review-\d+$/.test(links[0]!.port) &&
        links[0]!.target === d.edges.find((e) => e.source === id)?.target,
    );
    edges = edges.map((e) => (e.source === id ? { ...e, source, port } : e));
  }
  const nodes = graph.nodes.map((n, i) => {
    const r = records.get(n.id);
    if (!r) return n;
    check(
      n.type === "unsupported" &&
        n.data.sourceType === r.kind &&
        n.data.sourceGroup === d.root,
    );
    const label = purposeLabels[r.purpose] + " · " + (i + 1);
    const pending = { ...n, label: "Revisar · " + label };
    if (r.kind === "Form") {
      const chain = r.questions.map((q, j) =>
        capture(
          q,
          j ? n.id + "-q" + (j + 1) : n.id,
          j ? { x: 60 + (extra.length + j - 1) * 330, y: bottom } : n.position,
        ),
      );
      if (!r.unlinked) connect(n.id, "next", chain.at(-1)!.id);
      extra.push(...chain.slice(1));
      edges.push(...sequence(chain));
      return chain[0]!;
    }
    if (r.kind === "APIV2") {
      if (r.purpose === "CONTEXT" || r.timeout === null) return pending;
      const draft = apiDraft(n.id, r.method);
      if (r.profile === "ORDERS") connect(n.id, "success");
      return {
        ...n,
        ...draft,
        label,
        data: {
          ...draft.data,
          ...requestData(r),
          ...(r.profile === "ORDERS" ? { target: "pedidos_retorno" } : {}),
          timeoutMs: r.timeout * 1000,
          responseMode: "body",
        },
      };
    }
    if (r.kind === "Script") {
      const op = r.purpose;
      if (r.marker) {
        connect(n.id, "success");
        return {
          ...n,
          label: r.marker.value + " · " + (i + 1),
          type: "data-set",
          data: {
            configVersion: 2,
            target: r.marker.variable,
            errorVariable: "erro_marcacao",
            valueSource: { kind: "LITERAL", value: r.marker.value },
          },
        };
      }
      if (r.summary) {
        connect(n.id, "success");
        return {
          ...n,
          label,
          type: "expression",
          data: {
            configVersion: 2,
            operation: "ORDER_SUMMARY",
            source: "pedidos_retorno",
            target: "pedidos_resultado",
            errorVariable: "pedidos_erro",
          },
        };
      }
      if (op === "OPEN" || op === "BY_ORDER" || op === "RECENT") {
        const links = edges.filter((e) => e.source === r.id);
        check(
          links.length === 1 &&
            records.get(links[0]!.target)?.purpose === op &&
            /^review-\d+$/.test(links[0]!.port),
        );
        edges = edges.map((e) =>
          e.source === r.id ? { ...e, port: "success" } : e,
        );
        return {
          ...n,
          label,
          type: "data-set",
          data: {
            configVersion: 2,
            target: "pedido_modalidade",
            errorVariable: "pedido_erro",
            valueSource: { kind: "LITERAL", value: op },
          },
        };
      }
      if (op !== "PHONE_BR" && op !== "CPF_FORMAT" && op !== "PROTOCOL_SP")
        return pending;
      if (
        op === "CPF_FORMAT" &&
        plan.items.some(
          (a) =>
            a.group === r.group &&
            a.kind === "APIV2" &&
            a.profile === "DOCUMENT" &&
            edges.some((e) => e.source === r.id && e.target === a.id),
        )
      )
        connect(r.id, "success");
      const target =
        op === "PROTOCOL_SP"
          ? "protocolo"
          : op === "CPF_FORMAT"
            ? "cpf_formatado"
            : "telefone_nacional";
      return {
        ...n,
        type: "expression",
        label,
        data: {
          configVersion: 2,
          operation: op,
          target,
          errorVariable: target + "_erro",
          ...(op === "PROTOCOL_SP"
            ? {}
            : { source: op === "CPF_FORMAT" ? "cpf" : "telefone" }),
        },
      };
    }
    if (r.purpose === "WINDOW") return pending;
    check(
      edges
        .filter((e) => e.source === n.id)
        .every((e) => /^review-\d+$/.test(e.port)),
    );
    if (r.purpose === "AVAILABLE") {
      edges = edges.map((e) =>
        e.source !== n.id
          ? e
          : { ...e, port: e.target === r.yes ? "yes" : "no" },
      );
      return {
        ...n,
        type: "condition",
        label,
        data: { field: "em_expediente", operator: "equals", value: "true" },
      };
    }
    // The drawing may collapse several distinct answers into one line. Expand
    // each case separately and leave 'default' unconnected until reviewed.
    const cases = r.cases.map(({ value }, k) => ({
      id: "answer" + (k + 1),
      value,
      label: value,
    }));
    edges = edges
      .filter((e) => e.source !== n.id)
      .concat(
        r.cases.map(({ target }, k) => ({
          id: n.id + "-answer-" + (k + 1),
          source: n.id,
          target,
          port: "case-" + cases[k]!.id,
        })),
      );
    return {
      ...n,
      type: "switch",
      label,
      data: { switchVersion: 1, variable: "message", cases },
    };
  });
  check(new Set(edges.map((e) => e.id)).size === edges.length);
  nodes.push(...extra);
  check(new Set(nodes.map((n) => n.id)).size === nodes.length);
  return AutomationGraphV1Schema.parse({ nodes, edges });
}

// This is a new, unbound draft. Do not take credentials, addresses, body
// expressions or unverified exit ports from an imported diagram.
export function prepareApiRoute(r: ReviewItem): AutomationGraphV1 {
  check(r.kind === "APIV2" && r.purpose !== "CONTEXT" && r.timeout !== null);
  const lookup = r.purpose === "LOOKUP";
  const node = (
    id: string,
    type: string,
    label: string,
    x: number,
    y: number,
    data: Record<string, unknown> = {},
  ) => ({ id, type, label, position: { x, y }, data });
  const edge = (source: string, target: string, port = "next") => ({
    id: source + "-" + port,
    source,
    target,
    port,
  });
  const transform = (source: string, target: string) => ({
    configVersion: 2,
    source,
    target,
    errorVariable: "erro_dados",
  });
  const query = apiDraft(r.id, r.method);
  const errors = ["client_error", "server_error", "timeout", "unknown"];
  if (r.profile === "ORDERS") {
    const outcomes = [
      ["OK", "Pedidos encontrados."],
      ["EMPTY", "Nenhum pedido encontrado."],
      ["BUSINESS_ERROR", "Consulta recusada."],
    ] as const;
    return AutomationGraphV1Schema.parse({
      nodes: [
        node("start", "start", "Início", 40, 60),
        node("query", "http", purposeLabels[r.purpose], 360, 60, {
          ...query.data,
          ...requestData(r),
          timeoutMs: r.timeout * 1000,
          target: "retorno",
          responseMode: "body",
        }),
        node("summary", "expression", "Resumo de pedidos", 680, 60, {
          ...transform("retorno", "resultado"),
          operation: "ORDER_SUMMARY",
        }),
        node("status", "expression", "Estado dos pedidos", 1000, 60, {
          ...transform("resultado", "situacao"),
          operation: "FIELD",
          field: "status",
        }),
        node("route", "switch", "Resultado da consulta", 1320, 60, {
          switchVersion: 1,
          variable: "situacao",
          cases: outcomes.map(([value], i) => ({
            id: "state" + i,
            value,
            label: value,
          })),
        }),
        ...outcomes.map(([id, text], i) =>
          node(id, "message", text, 1650, 60 + 200 * i, { text }),
        ),
        node("invalid", "message", "Dados inválidos", 1650, 690, {
          text: "Revisar dados da resposta.",
        }),
        ...errors.map((p, i) =>
          node(p, "message", p, 680, 440 + i * 190, {
            text: "Resultado HTTP · " + p,
          }),
        ),
        node("end", "end", "Fim do ensaio", 1990, 400),
      ],
      edges: [
        edge("start", "query"),
        edge("query", "summary", "success"),
        edge("summary", "status", "success"),
        edge("status", "route", "success"),
        edge("summary", "invalid", "error"),
        edge("status", "invalid", "error"),
        edge("route", "invalid", "default"),
        ...outcomes.map(([id], i) => edge("route", id, "case-state" + i)),
        ...errors.map((p) => edge("query", p, p)),
        ...[...outcomes.map(([id]) => id), "invalid", ...errors].map((p) =>
          edge(p, "end"),
        ),
      ],
    });
  }
  return AutomationGraphV1Schema.parse({
    nodes: [
      node("start", "start", "Início", 40, 60),
      node("query", "http", purposeLabels[r.purpose], 360, 60, {
        ...query.data,
        ...requestData(r),
        timeoutMs: r.timeout * 1000,
        target: "retorno",
        responseMode: "body",
      }),
      node(
        "parse",
        "json-parse",
        "Ler JSON",
        680,
        60,
        transform("retorno", "dados"),
      ),
      ...(lookup
        ? []
        : [
            node("first", "expression", "Primeiro registro", 1000, 60, {
              ...transform("dados", "primeiro"),
              operation: "FIRST_RECORD",
            }),
          ]),
      node("pick", "data-pick", "Campos da resposta", 1320, 60, {
        ...transform(lookup ? "dados" : "primeiro", "resultado"),
        keys: lookup
          ? ["nome"]
          : ["numeroPedido", "os", "status", "linkDetalhePedido"],
      }),
      node("ok", "message", "Resposta processada", 1640, 60, {
        text: "Resposta processada.",
      }),
      node("invalid", "message", "Dados incompletos", 1640, 260, {
        text: "Revisar dados da resposta.",
      }),
      ...errors.map((port, i) =>
        node(port, "message", port, 680, 470 + i * 190, {
          text: "Resultado HTTP · " + port,
        }),
      ),
      node("end", "end", "Fim do ensaio", 1960, 440),
    ],
    edges: [
      edge("start", "query"),
      edge("query", "parse", "success"),
      edge("parse", lookup ? "pick" : "first", "success"),
      ...(lookup
        ? []
        : [
            edge("first", "pick", "success"),
            edge("first", "invalid", "error"),
          ]),
      edge("parse", "invalid", "error"),
      edge("pick", "invalid", "error"),
      edge("pick", "ok", "success"),
      ...errors.map((p) => edge("query", p, p)),
      ...["ok", "invalid", ...errors].map((p) => edge(p, "end")),
    ],
  });
}
function requestData(r: Extract<ReviewItem, { kind: "APIV2" }>) {
  if (!r.profile) return {};
  check(r.method === "POST");
  if (r.profile === "DOCUMENT") {
    check(r.purpose === "LOOKUP");
    // No tenant identity or credentials can be recovered from the map.
    return {
      requestProfile: "DOCUMENT",
      bodyJson: JSON.stringify({ cpf: "{{cpf_formatado}}" }, null, 2),
    };
  }
  check(
    r.purpose === "RECENT" || r.purpose === "OPEN" || r.purpose === "BY_ORDER",
  );
  return {
    requestProfile: r.purpose,
    bodyJson: JSON.stringify(
      {
        codigoCliente: "{{codigo_cliente}}",
        telefone: "{{telefone_nacional}}",
        opcaoConsulta: { RECENT: 1, OPEN: 2, BY_ORDER: 3 }[r.purpose],
        ...(r.purpose === "BY_ORDER" ? { os: "{{os_pedido}}" } : {}),
      },
      null,
      2,
    ),
  };
}

function capture(
  q: z.infer<typeof question>,
  id: string,
  position: { x: number; y: number },
) {
  const { variable, text, inputType } = q;
  return {
    id,
    label:
      "Pergunta · " + variable.replace(/^captura_/, "").replaceAll("_", " "),
    type: "input",
    position,
    data: {
      variable,
      text,
      ...(inputType === "text" && !q.maxAttempts
        ? { inputConfigVersion: 1 }
        : {
            inputConfigVersion: 2,
            inputType,
            maxAttempts: q.maxAttempts ?? 3,
            errorMessage:
              inputType === "cpf"
                ? "Confira o CPF e tente novamente."
                : inputType === "email"
                  ? "Confira o e-mail e tente novamente."
                  : inputType === "number"
                    ? "Informe um número."
                    : "Informe um texto.",
          }),
    },
  };
}
function sequence(nodes: { id: string }[]) {
  return nodes.slice(1).map((n, i) => ({
    id: n.id + "-entry",
    source: nodes[i]!.id,
    target: n.id,
    port: "next",
  }));
}
export function prepareFormRoute(r: ReviewItem): AutomationGraphV1 {
  check(r.kind === "Form");
  const chain = r.questions.map((q, i) =>
    capture(q, "q" + (i + 1), { x: 360 + i * 320, y: 60 }),
  );
  const verified = chain.filter((n) => n.data.inputConfigVersion === 2);
  const x = 360 + 320 * chain.length;
  const start = {
    id: "start",
    type: "start",
    label: "Início",
    data: {},
    position: { x: 40, y: 60 },
  };
  const end = {
    id: "end",
    type: "end",
    label: "Fim",
    data: {},
    position: { x: x + 320, y: 60 },
  };
  const ok = {
    id: "ok",
    type: "message",
    label: "Concluído",
    data: { text: "Respostas recebidas." },
    position: { x, y: 60 },
  };
  const exhausted = {
    id: "failed",
    type: "message",
    label: "Limite atingido",
    data: { text: "Tentativas esgotadas." },
    position: { x, y: 300 },
  };
  return AutomationGraphV1Schema.parse({
    nodes: [start, ...chain, ok, ...(verified.length ? [exhausted] : []), end],
    edges: [
      ...sequence([start, ...chain, ok, end]),
      ...verified.map((n) => ({
        id: n.id + "-fail",
        source: n.id,
        target: exhausted.id,
        port: "exhausted",
      })),
      ...(verified.length
        ? [{ id: "done", source: exhausted.id, target: end.id, port: "next" }]
        : []),
    ],
  });
}
// A separate simulation asks for a fictitious telephone. In an actual bot
// the approved channel must supply the sender identity.
export function prepareQueryRoute(r: ReviewItem): AutomationGraphV1 {
  const graph = prepareApiRoute(r);
  if (r.kind !== "APIV2" || !r.profile) return graph;
  const orders = r.profile === "ORDERS";
  const questions = orders
    ? [
        capture(
          {
            variable: "telefone",
            inputType: "text",
            text: "Informe um telefone fictício para o ensaio.",
          },
          "phone",
          { x: 360, y: 60 },
        ),
        capture(
          {
            variable: "codigo_cliente",
            inputType: "number",
            text: "Informe o código de cliente fictício.",
            maxAttempts: 2,
          },
          "code",
          { x: 680, y: 60 },
        ),
        ...(r.purpose === "BY_ORDER"
          ? [
              capture(
                {
                  variable: "os_pedido",
                  inputType: "text",
                  text: "Informe a OS fictícia.",
                  maxAttempts: 2,
                },
                "os",
                { x: 1000, y: 60 },
              ),
            ]
          : []),
      ]
    : [
        capture(
          {
            variable: "cpf",
            inputType: "cpf",
            text: "Informe o CPF sintético do ensaio.",
            maxAttempts: 3,
          },
          "document",
          { x: 360, y: 60 },
        ),
      ];
  const transform = {
    id: "normalize",
    label: orders ? "Normalizar telefone" : "Formatar CPF",
    type: "expression",
    position: { x: 360 + questions.length * 320, y: 60 },
    data: {
      configVersion: 2,
      source: orders ? "telefone" : "cpf",
      operation: orders ? "PHONE_BR" : "CPF_FORMAT",
      target: orders ? "telefone_nacional" : "cpf_formatado",
      errorVariable: "erro_entrada",
    },
  };
  const start = graph.nodes.find((n) => n.id === "start")!;
  const offset = 320 * (questions.length + 1);
  const failure = {
    id: "limit",
    label: "Limite de tentativas",
    type: "message",
    position: { x: 680, y: 310 },
    data: { text: "Tentativas esgotadas." },
  };
  return AutomationGraphV1Schema.parse({
    nodes: [
      start,
      ...questions,
      transform,
      failure,
      ...graph.nodes
        .filter((n) => n.id !== "start")
        .map((n) => ({
          ...n,
          position: { ...n.position, x: n.position.x + offset },
        })),
    ],
    edges: [
      ...graph.edges.filter((e) => e.source !== "start"),
      ...sequence([start, ...questions, transform]),
      {
        id: "normalized",
        source: transform.id,
        target: "query",
        port: "success",
      },
      {
        id: "malformed",
        source: transform.id,
        target: "invalid",
        port: "error",
      },
      ...questions
        .filter((n) => n.data.inputConfigVersion === 2)
        .map((n) => ({
          id: n.id + "-limit",
          source: n.id,
          target: failure.id,
          port: "exhausted",
        })),
      { id: "limit-end", source: failure.id, target: "end", port: "next" },
    ],
  });
}
