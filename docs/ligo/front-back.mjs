import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dir = "docs/ligo/";
const data = JSON.parse(fs.readFileSync(dir + "matriz.json", "utf8"));
for (const [module, count] of [
  ["Chatbot", 82],
  ["URA", 60],
]) {
  assert.equal(data.filter((r) => r.module === module).length, count);
}
const link = (p) => (p ? "[" + path.basename(p) + "](../../" + p + ")" : "—");
const lines = [
  "# Matriz de equivalência visual e funcional",
  "",
  "[Inventário](frontend/INVENTARIO_TELAS.md) · [Cenários e requisitos](MATRIZ_PARIDADE.md) · [Contratos](backend/CONTRATOS.md)",
  "",
  "Cada linha é um recorte. TESTADO significa evidência do cenário local indicado. Em linhas sem evidência os componentes são candidatos e o traço indica vínculo sem prova ou não aplicável. A [inspeção autenticada](frontend/LIGO_AUTENTICADA.md) confirma controles visíveis. O aceite operacional continua pendente. Consulte matriz.json para dependências e pendências. Para atualizar, execute node docs/ligo/build.mjs.",
  "",
  "| ID | Tela de referência | Elemento | Função | Regra ou verificação | React | Fastify | Serviço | Tabelas | Worker | Teste | Estado |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
];
for (const r of [...data].sort(
  (a, b) => Number(b.module === "Bots") - Number(a.module === "Bots"),
)) {
  const block = ["Chatbot", "URA"].includes(r.module);
  const screen = block
    ? "Biblioteca " + r.module
    : r.module === "Bots"
      ? r.name
      : r.module;
  const tested = r.status === "TESTADO";
  if (tested) assert.ok(r.evidence && fs.existsSync(r.evidence), r.id);
  const worker =
    r.id === "JRC-191"
      ? "createExecutionService.runOnce"
      : (r.worker ?? (tested ? "Sem fila neste teste" : "—"));
  lines.push(
    "| " +
      [
        r.id,
        screen,
        r.visual ?? r.category,
        r.name,
        r.expected,
        link(r.frontend) +
          (block && r.candidate !== "—" ? " · " + r.candidate : ""),
        r.endpoint,
        link(r.backend),
        r.tables.join(", "),
        worker,
        link(r.evidence),
        r.status,
      ]
        .map((s) =>
          String(s || "—")
            .replaceAll("|", "&#124;")
            .replaceAll("\n", " "),
        )
        .join(" | ") +
      " |",
  );
}
fs.writeFileSync(dir + "MATRIZ_FRONT_BACK.md", lines.join("\n") + "\n");
