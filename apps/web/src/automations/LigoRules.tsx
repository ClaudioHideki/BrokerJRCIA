import { useState, useRef } from "react";
import { type Diagram, readRules, reviewKeyword } from "./ligo.js";
export function LigoRules({
  maps,
  open,
}: {
  maps: Diagram[];
  open: (index: number, id: string) => void;
}) {
  const [rules, setRules] = useState<ReturnType<typeof readRules>>([]);
  const [text, setText] = useState(""),
    [error, setError] = useState(false);
  const seq = useRef(0);
  async function load(file: File) {
    const ticket = ++seq.current;
    setRules([]);
    setError(false);
    setText("");
    try {
      if (file.size > 500000) throw Error();
      const next = readRules(await file.text(), maps);
      if (ticket === seq.current) setRules(next);
    } catch {
      if (ticket === seq.current) setError(true);
    }
  }
  const labels = {
    none: "Sem correspondência",
    matched: "Um destino local",
    ambiguous: "Há mais de um candidato. Revise a prioridade e o grupo.",
    restricted: "Confirme os filtros de canal e horário.",
    unresolved: "Destino pendente",
  };
  return (
    <details>
      <summary>Revisar regras globais</summary>
      <p>
        Escolha regras_globais.json do mesmo bot. Confira os vínculos
        manualmente. A análise é local e não ativa as regras.
      </p>
      <label>
        Regras globais R2
        <input
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
      </label>
      {error && <p role="alert">Arquivo de regras incompatível.</p>}
      {rules.length > 0 && (
        <>
          <p>
            {rules.length} regras ·{" "}
            {rules.filter((r) => r.seconds !== null).length} temporizadores
          </p>
          <label>
            Testar palavra
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={200}
            />
          </label>
          <small>A busca ignora acentos e diferenças entre maiúsculas e minúsculas.</small>
          {text && <p role="status">{labels[reviewKeyword(rules, text)]}</p>}
          <ol>
            {rules.map((r, i) => (
              <li key={i}>
                {r.seconds !== null
                  ? "Inatividade em " + r.seconds + " s"
                  : r.labels.join(" / ")}
                {r.restricted && " · Filtros pendentes"}
                {r.seconds === null &&
                  !r.targets.length &&
                  " · Sem destino confirmado"}
                {r.targets.map((t) => (
                  <button
                    key={t.diagram}
                    type="button"
                    onClick={() => open(t.diagram, t.id)}
                  >
                    Ver em {maps[t.diagram]!.name}
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </>
      )}
    </details>
  );
}
