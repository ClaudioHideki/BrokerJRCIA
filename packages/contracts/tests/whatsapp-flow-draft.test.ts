import { it, expect } from "vitest";
import {
  whatsAppFlowPreview,
  AutomationGraphV1Schema,
  validateAutomationGraph,
} from "../src/index.js";
const data = {
  flowVersion: 1,
  connectionId: "51ad0a82-8987-4d9c-a061-5468d57a3a86",
  flowId: "123456",
  screen: "INICIO",
  body: "Preencha o formulário",
  cta: "Começar",
};
const graph = (fields: Record<string, unknown>) => ({
  nodes: [
    {
      id: "wa",
      type: "whatsapp-flow",
      label: "WhatsApp Flow",
      position: { x: 0, y: 0 },
      data: fields,
    },
  ],
  edges: [],
});
it("previews navigation without recipient, credentials or dispatch and blocks publication", () => {
  expect(whatsAppFlowPreview(data)).toEqual({
    type: "flow",
    body: { text: data.body },
    action: {
      name: "flow",
      parameters: {
        flow_message_version: "3",
        flow_action: "navigate",
        flow_action_payload: { screen: "INICIO" },
        flow_id: "123456",
        flow_cta: "Começar",
      },
    },
  });
  expect(validateAutomationGraph(graph(data))).toContainEqual(
    expect.objectContaining({ code: "RUNTIME_UNAVAILABLE", nodeId: "wa" }),
  );
  expect(
    AutomationGraphV1Schema.safeParse(
      graph({ ...data, flowId: "", connectionId: "" }),
    ).success,
  ).toBe(true);
});
it.each([
  { flowId: "not-id" },
  { screen: "../invalid" },
  { connectionId: "abc" },
  { cta: "x".repeat(21) },
  { body: "" },
  { flow_token: "unsafe" },
  { to: "unknown" },
])("refuses invalid preview configuration %o", (change) => {
  expect(whatsAppFlowPreview({ ...data, ...change })).toBeNull();
});
it("refuses transport fields even on incomplete drafts", () => {
  expect(
    AutomationGraphV1Schema.safeParse(graph({ ...data, flow_token: "unsafe" }))
      .success,
  ).toBe(false);
});
