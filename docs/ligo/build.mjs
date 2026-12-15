import fs from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const dir = "docs/ligo/";
const read = (f) => fs.readFileSync(dir + f, "utf8");
const write = (f, s) => fs.writeFileSync(dir + f, s.trimEnd() + "\n");
const data = JSON.parse(read("matriz.json"));
assert.equal(new Set(data.map((r) => r.id)).size, data.length);
write(
  "MATRIZ_PARIDADE.md",
  "# Matriz funcional • 15/12/2026\n\n[Dados e evidências](matriz.json) · [Painel local](dashboard/index.html)\n\nCada linha mede um cenário. A presença de um candidato não confirma equivalência. Os testes da importação cobrem apenas o comportamento descrito.\n\n| ID | Módulo | Categoria | Recurso | Candidato | Estado | Aceite |\n|---|---|---|---|---|---|---|\n" +
    data
      .map(
        (r) =>
          "| " +
          [
            r.id,
            r.module,
            r.category,
            r.name,
            r.candidate,
            r.status,
            r.expected,
          ].join(" | ") +
          " |",
      )
      .join("\n"),
);
const columns = ['id','module','category','name','expected','candidate','frontend','endpoint','backend','tables','worker','status','priority','evidence','pending'];
const csvCell = value => {
  const text = Array.isArray(value) ? value.join(', ') : String(value ?? '');
  return '"' + (/^[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"';
};
write('02-MATRIZ-PARIDADE.csv', [columns.join(','), ...data.map(row =>
  columns.map(key => csvCell(row[key])).join(','))].join('\n'));
const commits = execFileSync("git", ["log", "-3", "--format=%h %s"], {
  encoding: "utf8",
}).trim();
fs.mkdirSync(dir + "dashboard", { recursive: true });
write(
  "dashboard/index.html",
  read("dashboard/template.html").replace("/*DATA*/", () =>
    JSON.stringify({ data, commits }).replaceAll("<", "\\u003c"),
  ),
);
await import("./front-back.mjs");
