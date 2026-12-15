import { prepareQueryRoute, prepareFormRoute } from "./ligo-review-plan.js";
import type { AutomationGraphV1 } from "@jrc/contracts";
import { useEffect, useRef, useState } from "react";
import {
  readReviewPlan,
  purposeLabels,
  reviewDecision,
  type ReviewPlan,
  type ReviewItem,
} from "./ligo-review-plan.js";
import type { Diagram } from "./ligo.js";

function Decision({
  r,
  d,
  open,
}: {
  r: ReviewItem;
  d: Diagram;
  open: (id: string) => void;
}) {
  const [value, setValue] = useState("");
  if (r.kind !== "Conditional") return null;
  const to = reviewDecision(r, value);
  return (
    <div>
      {r.purpose === "WINDOW" && (
        <p>
          Ensaio JRC entre {r.after} e {r.before}, com limites exclusivos.
          Confirme como a origem combina as duas regras. Adaptação automática
          bloqueada.
        </p>
      )}
      <label>
        {r.purpose === "WINDOW"
          ? "Horário local"
          : r.purpose === "AVAILABLE"
            ? "Em expediente"
            : "Resposta para ensaio"}
        {r.purpose === "WINDOW" ? (
          <input
            type="time"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : (
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">Selecione</option>
            {r.purpose === "RESPONSES" ? (
              r.cases.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value}
                </option>
              ))
            ) : (
              <>
                <option value="true">Sim</option>
                <option value="false">Não</option>
              </>
            )}
          </select>
        )}
      </label>
      {to && (
        <button type="button" onClick={() => open(to)}>
          Ver destino · bloco {d.nodes.findIndex((x) => x.id === to) + 1}
        </button>
      )}
      {r.purpose === "RESPONSES" && (
        <small> Defina a saída padrão no editor.</small>
      )}
    </div>
  );
}
export function LigoPlan({
  maps,
  source,
  disabled,
  open,
  apply,
  rehearse,
}: {
  maps: Diagram[];
  source: Diagram;
  disabled: boolean;
  open: (id: string) => void;
  rehearse: ((title: string, graph: AutomationGraphV1) => void) | undefined;
  apply: (p: ReviewPlan | null) => void;
}) {
  const [plan, setPlan] = useState<ReviewPlan | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [bad, setBad] = useState(false);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const items = plan?.items.filter((r) => r.group === source.root) ?? [];
  const [filter, setFilter] = useState("");
  useEffect(() => setFilter(""), [source.root, plan]);
  const labels = {
    APIV2: "APIs",
    Script: "Scripts",
    Conditional: "Condições",
    Form: "Formulários",
  };
  const groups = Object.entries(labels)
    .map(([kind, label]) => ({
      kind,
      label,
      count: items.filter((i) => i.kind === kind).length,
    }))
    .filter((g) => g.count);
  async function read(file: File) {
    const request = ++version.current;
    setBad(false);
    setEnabled(false);
    setPlan(null);
    apply(null);
    try {
      if (file.size > 2000000) throw Error();
      const next = readReviewPlan(await file.text(), maps);
      if (version.current === request) setPlan(next);
    } catch {
      if (version.current === request) setBad(true);
    }
  }
  return (
    <section className="review-plan" aria-label="Contratos e rotas">
      <label>
        Plano de revisão
        <input
          type="file"
          disabled={disabled}
          accept=".json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      <small>
        Use revisao.json do mesmo bot. A conferência ocorre no navegador e não
        executa scripts ou chamadas.
      </small>
      {bad && (
        <p role="alert">Confira o bot, os blocos e os destinos do arquivo.</p>
      )}
      {plan && (
        <>
          <h3>Contratos e rotas</h3>
          <small>
            {source.name} · {items.length} de {plan.items.length} itens do bot
            neste diagrama
          </small>
          <div
            className="review-types"
            role="group"
            aria-label="Filtrar por tipo de contrato"
          >
            {groups.length > 1 && (
              <button
                type="button"
                aria-pressed={!filter}
                onClick={() => setFilter("")}
              >
                Todos
              </button>
            )}
            {groups.map((g) => (
              <button
                type="button"
                key={g.kind}
                aria-pressed={filter === g.kind || groups.length === 1}
                onClick={() => setFilter(g.kind)}
              >
                {g.label} · {g.count}
              </button>
            ))}
          </div>
          <div
            key={source.root + filter}
            style={{
              maxHeight: 320,
              overflow: "auto",
              overflowWrap: "anywhere",
            }}
          >
            {items
              .filter((r) => !filter || r.kind === filter)
              .map((r) => (
                <article
                  key={r.id}
                  style={{
                    borderBottom: "1px solid var(--bot-line,#d5e1ed)",
                    paddingBlock: 10,
                  }}
                >
                  <button type="button" onClick={() => open(r.id)}>
                    Bloco {source.nodes.findIndex((n) => n.id === r.id) + 1} ·{" "}
                    {r.kind}
                  </button>{" "}
                  <strong>{purposeLabels[r.purpose]}</strong>
                  {r.kind === "APIV2" && (
                    <div>
                      {r.method} ·{" "}
                      {r.timeout === null
                        ? "sem tempo confirmado"
                        : r.timeout + " s"}
                    </div>
                  )}
                  {r.kind === "APIV2" &&
                    r.purpose !== "CONTEXT" &&
                    r.timeout !== null &&
                    rehearse && (
                      <div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            rehearse(
                              "Ensaio · " +
                                purposeLabels[r.purpose] +
                                " · " +
                                (source.nodes.findIndex((n) => n.id === r.id) +
                                  1),
                              prepareQueryRoute(r),
                            )
                          }
                        >
                          Criar ensaio de API
                        </button>
                        <small>
                          {" "}
                          Use dados fictícios. Rascunho independente com leitura
                          de JSON e saídas de erro. Revise os campos antes de
                          usar.
                        </small>
                      </div>
                    )}
                  {r.kind === "Script" && r.marker && (
                    <p>
                      {r.marker.variable} → {r.marker.value}
                    </p>
                  )}
                  {r.kind === "Script" && r.summary && (
                    <p>
                      Resumo de até 40 pedidos. Confira a mensagem para listas
                      vazias e recusas.
                    </p>
                  )}
                  {r.kind === "APIV2" && r.profile && (
                    <p>
                      {r.profile === "DOCUMENT"
                        ? "CPF formatado. Falta definir usuario e TenantId por empresa."
                        : "Código numérico do cliente e telefone nacional" +
                          (r.purpose === "BY_ORDER" ? " com OS." : ".")}
                    </p>
                  )}
                  {r.kind === "Form" && (
                    <div>
                      {r.unlinked && (
                        <p>Sem saída no mapa. Confirme o destino.</p>
                      )}
                      <ol>
                        {r.questions.map((q) => (
                          <li key={q.variable}>
                            {q.text}
                            <br />
                            <small>
                              {q.variable} ·{" "}
                              {q.inputType === "text" && !q.maxAttempts
                                ? "texto livre"
                                : {
                                    text: "Texto",
                                    number: "Número",
                                    email: "EMAIL",
                                    cpf: "CPF",
                                  }[q.inputType] +
                                  " · " +
                                  (q.maxAttempts ?? 3) +
                                  " tentativas"}
                            </small>
                          </li>
                        ))}
                      </ol>
                      {rehearse && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            rehearse(
                              "Ensaio · Formulário " +
                                (source.nodes.findIndex((n) => n.id === r.id) +
                                  1),
                              prepareFormRoute(r),
                            )
                          }
                        >
                          Criar ensaio de formulário
                        </button>
                      )}
                    </div>
                  )}
                  <Decision r={r} d={source} open={open} />
                </article>
              ))}
            {!items.length && <p>Sem itens revisados neste diagrama.</p>}
          </div>
          <label>
            <input
              type="checkbox"
              disabled={disabled}
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked);
                apply(e.target.checked ? plan : null);
              }}
            />{" "}
            Aplicar adaptações revisadas
          </label>
          <p>
            Use uma nova revisão. O lote inclui todos os diagramas, mesmo com
            filtro ativo.
            {plan.items.some((i) => i.kind === "Form") &&
              " Confira as perguntas, tentativas e saídas de erro."}
            {plan.items.some((i) => i.kind === "APIV2") &&
              " Revise as variáveis e configure destino, credencial e saídas de cada API."}
            {plan.items.some((i) => i.kind === "Conditional") &&
              " Confira os textos de comparação, o expediente e os horários."}
          </p>
        </>
      )}
    </section>
  );
}
