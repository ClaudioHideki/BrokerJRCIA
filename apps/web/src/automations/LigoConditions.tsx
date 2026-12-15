import { useRef, useState } from "react";
import {
  readConditions,
  canAdapt,
  validLiteral,
  type LigoChoice,
  decideLigo,
  type Diagram,
  type ReviewCondition,
} from "./ligo.js";

export function LigoConditions({
  maps,
  choices,
  change,
  disabled,
  active,
  open,
}: {
  maps: Diagram[];
  choices: LigoChoice[];
  change: (next: LigoChoice[]) => void;
  disabled: boolean;
  active: string;
  open: (index: number, id: string) => void;
}) {
  const [items, setItems] = useState<ReviewCondition[]>([]),
    [error, setError] = useState(false),
    [index, setIndex] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const sequence = useRef(0);
  async function load(file: File) {
    const ticket = ++sequence.current;
    setError(false);
    setItems([]);
    change([]);
    setIndex(0);
    setValues({});
    try {
      if (file.size > 2000000) throw Error();
      const data = readConditions(await file.text(), maps);
      if (ticket === sequence.current) setItems(data);
    } catch {
      if (ticket === sequence.current) setError(true);
    }
  }
  const current = items[index],
    rules = items.flatMap((c) => c.routes);
  const result = current && decideLigo(current.routes, values);
  const labels: Record<string, string> = {
    matched: "Destino identificado",
    missing: "Preencha as variáveis",
    ambiguous: "Mais de uma regra corresponde. Revise a precedência.",
    review_escape: "Revise a saída padrão",
    invalid: "Comparação inválida",
    unresolved: "Destino não identificado",
  };
  return (
    <details>
      <summary>Simular condições do inventário</summary>
      <p>
        Use inventario.json e valores sintéticos. O teste fica no navegador e
        não altera o rascunho. As adaptações confirmadas entram na prévia.
      </p>
      <label>
        Inventário R2
        <input
          type="file"
          disabled={disabled}
          accept=".json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(file);
          }}
        />
      </label>
      {error && <p role="alert">Inventário incompatível com este mapa.</p>}
      {current && result && (
        <>
          <p>
            {items.length} condições · {rules.length} comparações ·{" "}
            {rules.filter((r) => !r.id_destino).length} sem destino
          </p>
          <label>
            Condição
            <select
              value={index}
              onChange={(e) => {
                setIndex(Number(e.target.value));
                setValues({});
              }}
            >
              {items.map((c, i) => (
                <option key={c.group + c.id} value={i}>
                  {maps.find((m) => m.root === c.group)?.name} · {c.id}
                </option>
              ))}
            </select>
          </label>
          {Array.from(new Set(current.routes.map((r) => r.variavel))).map(
            (k) => (
              <label key={k}>
                {k}
                <input
                  autoComplete="off"
                  value={Object.hasOwn(values, k) ? values[k] : ""}
                  onChange={(e) =>
                    setValues({ ...values, [k]: e.target.value })
                  }
                />
              </label>
            ),
          )}
          <ol>
            {current.routes.map((r) => (
              <li key={r.ordem}>
                {r.variavel} {r.operador} {r.valor} →{" "}
                {r.id_destino ?? "Revisar"}
              </li>
            ))}
          </ol>
          <p role="status">{labels[result.status]}</p>
          {current.group !== active ? (
            <p>Abra o diagrama da condição para adaptar as saídas.</p>
          ) : (
            <ChoiceForm
              key={current.group + current.id}
              diagram={maps.find((m) => m.root === active)!}
              condition={current}
              choices={choices}
              change={change}
              disabled={disabled}
            />
          )}
          {result.to && (
            <button
              type="button"
              onClick={() =>
                open(
                  maps.findIndex((m) => m.root === current.group),
                  result.to!,
                )
              }
            >
              Localizar destino {result.to}
            </button>
          )}
        </>
      )}
    </details>
  );
}

function ChoiceForm({
  diagram,
  condition,
  choices,
  change,
  disabled,
}: {
  diagram: Diagram;
  condition: ReviewCondition;
  choices: LigoChoice[];
  change: (next: LigoChoice[]) => void;
  disabled: boolean;
}) {
  const selected = choices.find((c) => c.condition === condition);
  const [field, setField] = useState(selected?.field ?? "");
  const [value, setValue] = useState(selected?.value ?? "");
  const [escape, setEscape] = useState(selected?.escape ?? "");
  if (!canAdapt(condition, diagram.edges))
    return (
      <p>
        Revisão manual necessária. A adaptação exige uma igualdade ou diferença
        com destino identificado e exatamente duas saídas distintas.
      </p>
    );
  const route = condition.routes[0]!;
  const alternatives = diagram.edges.filter(
    (e) => e.source === condition.id && e.target !== route.id_destino,
  );
  const ready =
    validLiteral(field, value) && alternatives.some((e) => e.target === escape);
  return (
    <fieldset className="bot-choice" disabled={disabled}>
      <legend>Adaptar para condição do Broker</legend>
      <p>
        Informe dados próprios, sem segredos. O Broker compara o texto exato,
        incluindo maiúsculas e espaços. Uma variável ausente é lida como texto
        vazio. Confirme que ela existe antes deste bloco.
      </p>
      <p>
        Se {route.operador === "==" ? "igual" : "diferente"}, seguir para{" "}
        {route.id_destino}.
      </p>
      <label>
        Variável no Broker
        <input
          disabled={!!selected}
          autoComplete="off"
          maxLength={100}
          value={field}
          onChange={(e) => setField(e.target.value)}
        />
      </label>
      <label>
        Valor literal no Broker
        <input
          disabled={!!selected}
          autoComplete="off"
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <label>
        Destino se não corresponder
        <select
          disabled={!!selected}
          value={escape}
          onChange={(e) => setEscape(e.target.value)}
        >
          <option value="">Confirme a saída alternativa</option>
          {alternatives.map((e) => (
            <option key={e.id} value={e.target}>
              {diagram.nodes.find((n) => n.id === e.target)?.type} · {e.target}
            </option>
          ))}
        </select>
      </label>
      {field && value && !validLiteral(field, value) && (
        <p role="alert">
          Use uma variável simples com letras, números e sublinhado. Evite nomes
          reservados e expressões no valor.
        </p>
      )}
      {selected ? (
        <button
          type="button"
          onClick={() => change(choices.filter((c) => c !== selected))}
        >
          Desfazer condição
        </button>
      ) : (
        <button
          type="button"
          disabled={!ready}
          onClick={() =>
            change([...choices, { condition, field, value, escape }])
          }
        >
          Aplicar condição à prévia
        </button>
      )}
    </fieldset>
  );
}
