import { z } from "zod";
const document = z.strictObject({
  cpf: z.string().regex(/^\d{3}\.\d{3}\.\d{3}-\d{2}$/),
  usuario: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[^{}]+$/),
  TenantId: z.union([
    z.number().int().positive(),
    z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  ]),
});
const base = z.strictObject({
  codigoCliente: z.number().int().positive(),
  telefone: z.string().regex(/^\d{10,11}$/),
});
const profiles = {
  N8N_AGENT_HML: z.strictObject({
    operacao: z.literal('AGENT'),
    texto: z.string().min(1).max(4000).refine(v=>!!v.trim()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\p{Surrogate}]/u.test(v)),
  }),
  FORWARD_CONTACT: z.strictObject({
    destination:z.string().trim().min(1).max(250).regex(/^[^{}\x00-\x1f]+$/),
    contact:z.string().trim().min(1).max(100).regex(/^[^{}\x00-\x1f]+$/),
  }),
  DOCUMENT: document,
  RECENT: base.extend({ opcaoConsulta: z.literal(1) }),
  OPEN: base.extend({ opcaoConsulta: z.literal(2) }),
  BY_ORDER: base.extend({
    opcaoConsulta: z.literal(3),
    os: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[^{}\x00-\x1f]+$/),
  }),
};
export function validateRequestProfile(
  profile: keyof typeof profiles,
  body: unknown,
) {
  if (!profiles[profile].safeParse(body).success)
    throw Error("AUTOMATION_HTTP_BODY_INVALID");
}
