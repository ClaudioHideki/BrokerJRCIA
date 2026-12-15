import { z } from "zod";

// Broker draft profile. No recipient, credentials, user data or transport options.
export const WhatsAppFlowDraft = z.strictObject({
  flowVersion: z.literal(1),
  responseField: z.string().max(64).optional(),
  variable: z.string().max(64).optional(),
  timeoutSeconds: z.number().int().min(1).max(604800).optional(),
  connectionId: z.union([z.literal(""), z.uuid()]),
  flowId: z.string().regex(/^\d{0,64}$/),
  screen: z.string().max(80),
  body: z.string().max(1024),
  cta: z.string().max(20),
});
const flowKey = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "Use letras, números ou sublinhado.")
  .refine(
    (key) =>
      ![
        "flow_token",
        "message",
        "constructor",
        "prototype",
        "__proto__",
      ].includes(key),
    "Nome reservado.",
  );
export const WhatsAppFlowConfig = WhatsAppFlowDraft.extend({
  responseField: flowKey.default("resposta"),
  variable: flowKey.default("respostaFlow"),
  timeoutSeconds: z.number().int().min(1).max(604800).default(300),
  connectionId: z.uuid("Selecione uma conexão oficial."),
  flowId: z.string().regex(/^\d{1,64}$/, "Informe o ID numérico do Flow."),
  screen: z
    .string()
    .regex(
      /^[A-Za-z_][A-Za-z0-9_]{0,79}$/,
      "Use letras, números e sublinhado para a tela inicial.",
    ),
  body: z.string().trim().min(1, "Informe a mensagem.").max(1024),
  cta: z
    .string()
    .trim()
    .min(1, "Informe o texto do botão.")
    .max(20)
    .regex(/^[^\r\n]+$/),
});
export function whatsAppFlowPreview(value: unknown) {
  const result = WhatsAppFlowConfig.safeParse(value);
  if (!result.success) return null;
  const { flowId, screen, body, cta } = result.data;
  return {
    type: "flow",
    body: { text: body },
    action: {
      name: "flow",
      parameters: {
        flow_message_version: "3",
        flow_action: "navigate",
        flow_action_payload: { screen },
        flow_id: flowId,
        flow_cta: cta,
      },
    },
  };
}

export type WhatsAppFlowWait = {
  nodeId: string;
  waitId: string;
  field: string;
  body: string;
  cta: string;
};
const correlation = { nodeId: z.string().min(1).max(100), waitId: z.uuid() };
const answerValue = z.union([
  z.string().trim().min(1).max(1024),
  z.number().finite(),
  z.boolean(),
]);
export const WhatsAppFlowResponseSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...correlation, type: z.literal("FLOW_ERROR") }),
  z.strictObject({
    ...correlation,
    type: z.literal("FLOW_REPLY"),
    fields: z
      .record(flowKey, answerValue)
      .refine((x) => Object.keys(x).length <= 32),
  }),
]);
export type WhatsAppFlowResponse = z.infer<typeof WhatsAppFlowResponseSchema>;

// Extract a single scalar. The caller must authenticate the envelope and scope the wait.
export function readFlowReply(
  interactive: unknown,
  expected: string,
  field: string,
) {
  const parsed = z
    .object({
      type: z.literal("nfm_reply"),
      nfm_reply: z.object({
        name: z.literal("flow"),
        response_json: z.string().max(16384),
      }),
    })
    .safeParse(interactive);
  if (!parsed.success || !expected || !flowKey.safeParse(field).success)
    return null;
  try {
    const data = JSON.parse(parsed.data.nfm_reply.response_json);
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      data.flow_token !== expected ||
      !Object.hasOwn(data, field)
    )
      return null;
    const value = answerValue.safeParse(data[field]);
    return value.success ? value.data : null;
  } catch {
    return null;
  }
}
