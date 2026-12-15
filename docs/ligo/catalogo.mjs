import {
  AUTOMATION_NODE_CATALOG_V1,
  automationNodePorts,
} from "@jrc/contracts";
import fs from "node:fs";
import assert from "node:assert/strict";
const palette = JSON.parse(
  fs.readFileSync("docs/ligo/matriz.json", "utf8"),
).filter((r) => ["Chatbot", "URA"].includes(r.module));
assert.equal(palette.length, 142);
const catalog = new Map(AUTOMATION_NODE_CATALOG_V1.map((n) => [n.type, n]));
const checks = [
  [
    /áudio|tts|transcrição/i,
    "Comparar formato, duração, silêncio, idioma e entrada inválida",
  ],
  [
    /ia$|cognitivo|gpt|gemini|assistente|agente de ia/i,
    "Usar provedor simulado, testar resposta vazia, limite e indisponibilidade",
  ],
  [
    /menu|pesquisa|direcionador/i,
    "Conferir ordem, opção inválida, repetição e destino ausente",
  ],
  [
    /condicional/i,
    "Comparar tipos, acentos, variável ausente, precedência e escape",
  ],
  [
    /coleta|formulário|captura|variável/i,
    "Verificar tipo, valor inválido, escopo, repetição e expiração",
  ],
  [
    /temporizador|sleep|redial/i,
    "Conferir unidade, cancelamento e retomada única após reinício",
  ],
  [
    /imagem|vídeo|documento|anexo|arquivo|mídia/i,
    "Usar mídia sintética, verificar tamanho, tipo e indisponibilidade",
  ],
  [
    /api|webhook|script/i,
    "Revisar entradas, respostas, tempo limite e tratamento de erro sem executar a origem",
  ],
  [
    /transfer|fila|humano|derivar|chamada/i,
    "Conferir destino, aceite, recusa e retorno da sessão sem encaminhamento real",
  ],
  [/grupo$/i, "Distinguir ID local, versão do filho, retorno e ciclo"],
  [
    /listar|buscar|consultar|checar|dados /i,
    "Conferir escopo, paginação, resultado vazio e permissão com dados sintéticos",
  ],
  [
    /criar|inserir|adicionar|remover|finalizar|atualizar|checkout|anexar/i,
    "Simular repetição, resultado incerto e falha sem duplicar o efeito",
  ],
  [
    /texto|sms|mensagem|hsm|e-mail|card|carrossel/i,
    "Testar interpolação, limites, caracteres especiais e canal incompatível",
  ],
];
const rows = [
  "# Biblioteca de blocos e portas do Broker",
  "",
  "Nomes e ordem das duas paletas conferidos na [sessão autenticada](LIGO_AUTENTICADA.md) de 14/12/2026. Foram inspecionados "+palette.filter(r=>r.module==="Chatbot"&&r.visual?.includes("painel observado")).length+" painéis de chatbot. Restam "+palette.filter(r=>r.module==="Chatbot"&&!r.visual?.includes("painel observado")).length+" de chatbot e "+palette.filter(r=>r.module==="URA"&&!r.visual?.includes("painel observado")).length+" de URA. O vínculo é candidato. Os rótulos, a permissão de criação e as portas abaixo vêm do contrato nativo JRC v1, com configuração vazia. Menus, esperas e outros blocos podem ganhar saídas ao configurar. A ausência de porta na amostra não prova que o bloco é terminal. O roteiro é uma proposta de teste e não uma afirmação sobre o fornecedor.",
  "",
  "Após compilar os contratos, executar node docs/ligo/catalogo.mjs. Ver também a [matriz de implementação](../MATRIZ_FRONT_BACK.md).",
];
for (const area of ["Chatbot", "URA"]) {
  const items = palette.filter((r) => r.module === area);
  rows.push(
    "",
    "## " + area + " · " + items.length,
    "",
    "| ID | Categoria | Bloco | Painel visto | Controle JRC e criação | Saídas da amostra JRC | Verificação pendente |",
    "|---|---|---|---|---|---|---|",
  );
  for (const r of items) {
    const candidates =
      r.candidate === "—"
        ? []
        : r.candidate.split(" + ").map((type) => {
            const n = catalog.get(type);
            assert.ok(n, type);
            return n;
          });
    const controls = candidates.map(
      (n) =>
        n.label +
        (n.availability === "AVAILABLE"
          ? " (disponível)"
          : n.type==="whatsapp-flow"?" (somente prévia, execução bloqueada)":" (criação bloqueada)"),
    );
    const ports = candidates.map(
      (n) =>
        n.type +
        " → " +
        (automationNodePorts({ type: n.type, data: {} }).join(", ") ||
          "sem saída na amostra"),
    );
    const check =
      checks.find(([pattern]) => pattern.test(r.name))?.[1] ??
      "Registrar propriedades, validação, cancelamento e estado após reabertura";
    rows.push(
      "| " +
        [
          r.id,
          r.category,
          r.name,
          r.visual?.includes('painel observado')?'Sim':'Pendente',
          controls.join(" + ") || "Sem candidato",
          ports.join(" · ") || "—",
          check,
        ].join(" | ") +
        " |",
    );
  }
}
fs.writeFileSync("docs/ligo/frontend/BLOCOS.md", rows.join("\n") + "\n");

// Contagens das categorias na sessão de leitura de 14/12/2026.
assert.equal(new Set(palette.map(r=>r.id)).size,142);
for (const [origin,counts] of Object.entries({
  Chatbot:[8,6,4,8,4,5,8,7,11,2,8,11],
  URA:[17,9,4,2,8,3,3,8,4,2]
})) {
  const groups=new Map();
  for(const r of palette.filter(r=>r.module===origin))
    groups.set(r.category,(groups.get(r.category)??0)+1);
  assert.deepEqual([...groups.values()],counts);
}
const items=palette.map(({id,module,category,name})=>JSON.stringify([id,module,category,name]));
fs.writeFileSync("apps/web/src/automations/ligo-palette.ts",
  "// Gerado por node docs/ligo/catalogo.mjs\nexport const references = [\n  "+items.join(",\n  ")+"\n] as const;\n");
