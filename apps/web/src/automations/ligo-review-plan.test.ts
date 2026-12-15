import { it, expect } from "vitest";
import { parseLigo, buildLigoDraft } from "./ligo.js";
import { readReviewPlan, applyReviewPlan } from "./ligo-review-plan.js";
const root = "a".repeat(24),
  api = "b".repeat(24),
  script = "c".repeat(24);
const map = parseLigo(
  JSON.stringify([
    {
      bot: "Demo",
      nav: "",
      nodes: ["StartPoint", "APIV2", "Script"].map((type, i) => ({
        id: [root, api, script][i],
        fields: [],
        type,
      })),
      edges: [
        [api, "Edge from " + root + " to " + api],
        [script, "Edge from " + api + " to " + script],
      ],
    },
  ]),
);
const plan = {
  version: 1,
  bot: root,
  items: [
    {
      group: root,
      id: api,
      kind: "APIV2",
      purpose: "LOOKUP",
      method: "POST",
      timeout: 20,
    },
    { group: root, id: script, kind: "Script", purpose: "PHONE_BR" },
  ],
};
it("imports only a complete, scoped plan with no executable fields", () => {
  const read = (x: unknown) => readReviewPlan(JSON.stringify(x), map);
  for (const x of [
    { ...plan, bot: api },
    { ...plan, items: plan.items.slice(1) },
    { ...plan, items: [...plan.items, plan.items[0]] },
    ...["url", "headers", "code", "token", "bodyJson"].map((key) => ({
      ...plan,
      items: [{ ...plan.items[0], [key]: "unsafe" }, plan.items[1]],
    })),
    { ...plan, items: [{ ...plan.items[0], group: api }, plan.items[1]] },
    { ...plan, items: [{ ...plan.items[0], timeout: 60 }, plan.items[1]] },
  ])
    expect(() => read(x)).toThrow();
  const original = buildLigoDraft(map[0]!, false);
  const next = applyReviewPlan(original, map[0]!, read(plan));
  expect(next.nodes[1]).toMatchObject({
    type: "http",
    data: {
      timeoutMs: 20000,
      retryAttempts: 0,
      method: "POST",
      credentialId: "",
      url: "",
    },
  });
  expect(next.nodes[2]).toMatchObject({
    type: "expression",
    data: { operation: "PHONE_BR" },
  });
  expect(next.edges).toEqual(original.edges);
  expect(original.nodes[1]!.type).toBe("unsupported");
});
it("connects a reviewed query mode to its matching API, never to an unrelated route", () => {
  const d = parseLigo(
    JSON.stringify([
      {
        bot: "Test",
        nav: "",
        nodes: [
          { id: root, type: "StartPoint", fields: [] },
          { id: script, type: "Script", fields: [] },
          { id: api, type: "APIV2", fields: [] },
        ],
        edges: [
          [api, "Edge from " + root + " to " + script],
          [script, "Edge from " + script + " to " + api],
        ],
      },
    ]),
  )[0]!;
  for (const purpose of ["BY_ORDER", "OPEN", "RECENT"]) {
    const items = plan.items.map((x) => ({ ...x, purpose }));
    const p = readReviewPlan(JSON.stringify({ ...plan, items }), [d]);
    const g = applyReviewPlan(buildLigoDraft(d, false), d, p);
    expect(g.nodes[1]).toMatchObject({
      type: "data-set",
      data: {
        target: "pedido_modalidade",
        valueSource: { kind: "LITERAL", value: purpose },
      },
    });
    expect(g.edges[1]!.port).toBe("success");
    expect(() =>
      readReviewPlan(
        JSON.stringify({ ...plan, items: [plan.items[0], items[1]] }),
        [d],
      ),
    ).toThrow();
  }
});
it("rejects incompatible or unlinked captures and prevents accidental overwrites", () => {
  const d = parseLigo(
    JSON.stringify([
      {
        bot: "Teste",
        nav: "",
        nodes: [root, script, api].map((id, i) => ({
          id,
          type: ["StartPoint", "Form", "Text"][i],
          fields: [],
        })),
        edges: [[api, "Edge from " + script + " to " + api]],
      },
    ]),
  );
  const question = {
    variable: "codigo_cliente",
    inputType: "number",
    maxAttempts: 2,
    text: "Código?",
  };
  const item = {
    kind: "Form",
    purpose: "QUESTIONS",
    group: root,
    id: script,
    questions: [question],
  };
  const read = (x: unknown) =>
    readReviewPlan(JSON.stringify({ ...plan, items: [x] }), d);
  expect(read(item).items).toHaveLength(1);
  for (const x of [
    { ...item, unlinked: true },
    { ...item, questions: [question, question] },
    ...[
      { text: "{{name}}" },
      { maxAttempts: 0 },
      { variable: "role" },
      { inputType: "text" },
      { variable: "cpf" },
    ].map((over) => ({ ...item, questions: [{ ...question, ...over }] })),
  ])
    expect(() => read(x)).toThrow();
});
