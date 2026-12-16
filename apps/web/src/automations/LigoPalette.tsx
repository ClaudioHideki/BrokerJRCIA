import { useState } from "react";
import { references } from "./ligo-palette.js";

export function normalizeBlockSearch(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLocaleLowerCase("pt-BR");
}
// Only offer empty native blocks. No copying settings or enabling integrations.
const native: Readonly<Record<string, string>> = {
  "JRC-001": "message",
  "JRC-002": "menu",
  "JRC-004": "input",
  "JRC-007": "delay",
  "JRC-011": "media",
  "JRC-012": "media",
  "JRC-013": "media",
  "JRC-014": "media",
  "JRC-015": "ai-generate",
  "JRC-016": "ai-generate",
  "JRC-027": "http",
  "JRC-021": "handoff",
  "JRC-028": "http",
  "JRC-029": "variable",
  "JRC-033": "subflow",
  "JRC-034": "condition",
};
export function LigoPalette({
  catalog,
  editable,
  onAdd,
  onPreview,
  expanded = false,
}: {
  expanded?: boolean;
  catalog: readonly {
    type: string;
    label: string;
    version?: number;
    availability?: string;
  }[];
  editable: boolean;
  onAdd: (type: string) => void;
  onPreview?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(expanded);
  const [group, setGroup] = useState("");
  const [origin, setOrigin] = useState("Chatbot");
  const [query, setQuery] = useState("");
  const term = normalizeBlockSearch(query);
  const rows = references.filter(
    ([id, module, category, name]) =>
      module === origin && (!group || category === group) &&
      normalizeBlockSearch([id, category, name].join(" ")).includes(term),
  );
  return (
    <details
      className="ligo-palette"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen(!open);
        }}
      >
        Referência Ligo · {references.length} blocos
      </summary>
      {open && (
        <>
          <label>
            Biblioteca de origem
            <select value={origin} onChange={(e) => { setGroup(""); setOrigin(e.target.value); }}>
              <option>Chatbot</option>
              <option>URA</option>
            </select>
          </label>
          {expanded && <label>
            Categoria de bloco
            <select value={group} onChange={e=>setGroup(e.target.value)}>
              <option value="">Todas as categorias</option>
              {Array.from(new Set(references.filter(r=>r[1]===origin).map(r=>r[2]))).map(c=><option key={c}>{c}</option>)}
            </select>
          </label>}
          <label>
            Pesquisar referência
            <input
              type="search"
              value={query}
              placeholder="Nome, categoria ou ID"
              maxLength={120}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </label>
          <small role="status">
            {rows.length === 0
              ? "Nenhum bloco encontrado"
              : rows.length === 1
                ? "1 resultado"
                : rows.length + " resultados"}
          </small>
          <p>
            {origin === "URA"
              ? "Referência de voz. Telefonia adiada."
              : "Os atalhos inserem blocos JRC para configurar. Confira as saídas antes de salvar."}
          </p>
          <ul>
            {rows.map(([id, module, category, name]) => {
              const item =
                module === "Chatbot" &&
                catalog.find(
                  (c) =>
                    c.version === 1 &&
                    c.type === native[id] &&
                    (!c.availability || c.availability === "AVAILABLE"),
                );
              return (
                <li key={id}>
                  <small>
                    {category} · {id}
                  </small>
                  <strong>{name}</strong>
                  {id==="JRC-029"&&<small>Atribuir variável sem executar JavaScript</small>}
                  {id === "JRC-024" && onPreview ? (
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={onPreview}
                    >
                      Criar prévia de WhatsApp Flow
                    </button>
                  ) : item ? (
                    <button
                      type="button"
                      disabled={!editable}
                      onClick={() => {
                        if (editable) onAdd(item.type);
                      }}
                    >
                      Adicionar {item.label}
                    </button>
                  ) : (
                    <small>Somente consulta</small>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </details>
  );
}
