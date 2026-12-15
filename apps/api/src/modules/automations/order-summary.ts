import { z } from "zod";

const code = z.union([
  z.string().trim().min(1).max(160),
  z.number().int().nonnegative(),
]);
const item = z.object({
  numeroPedido: code,
  os: code.nullish(),
  status: z.string().trim().min(1).max(240),
  dataPrevistaExpedicao: z.string().trim().max(80).nullish(),
});
function invalid(): never {
  throw Error("AUTOMATION_DATA_ORDER_INVALID");
}

// Project only display fields. Vendor diagnostics, arbitrary links and raw
// customer records never become part of the summary.
export function orderSummary(input: unknown) {
  let data = input;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      invalid();
    }
  }
  for (let depth = 0; depth < 2 && !Array.isArray(data); depth++) {
    if (!data || typeof data !== "object") invalid();
    const obj = data as Record<string, unknown>;
    if (Object.hasOwn(obj, "erros")) {
      if (!Array.isArray(obj.erros)) invalid();
      if (obj.erros.length) {
        if (
          !z
            .object({ mensagem: z.string().trim().min(1) })
            .safeParse(obj.erros[0]).success
        )
          invalid();
        return {
          status: "BUSINESS_ERROR",
          total: 0,
          truncated: false,
          items: [],
        };
      }
    }
    const fields = depth === 0 ? ["data", "pedidos"] : ["pedidos"];
    const keys = fields.filter((k) => Object.hasOwn(obj, k));
    if (keys.length !== 1) invalid();
    data = obj[keys[0]!];
  }
  if (!Array.isArray(data)) invalid();
  const items = data.slice(0, 40).map((raw) => {
    const parsed = item.safeParse(raw);
    if (!parsed.success) invalid();
    const { numeroPedido, os, status, dataPrevistaExpedicao } = parsed.data;
    return {
      numeroPedido,
      status,
      ...(os != null ? { os } : {}),
      ...(dataPrevistaExpedicao ? { dataPrevistaExpedicao } : {}),
    };
  });
  return {
    status: items.length ? "OK" : "EMPTY",
    total: data.length,
    truncated: data.length > items.length,
    items,
  };
}
