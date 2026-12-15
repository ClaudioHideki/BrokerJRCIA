import { useState } from "react";
import {
  automationNodePorts,
  validateAutomationGraph,
  type FlowGraph,
} from "@jrc/contracts";

const titles: Record<string, string> = {
  INVALID_PORT: "Saída não associada",
  UNKNOWN_NODE_TYPE: "Bloco sem adaptação",
  RUNTIME_UNAVAILABLE: "Execução indisponível",
  UNREACHABLE_NODE: "Fora do caminho inicial",
  MISSING_CONNECTION: "Saída sem destino",
  DUPLICATE_PORT: "Saída com destinos duplicados",
  MISSING_NODE: "Bloco de destino ou origem ausente",
  START_REENTRY: "Retorno ao início",
  START_COUNT: "Confira o ponto inicial",
};
export function RouteReview({
  graph,
  focus,
}: {
  graph: FlowGraph;
  focus: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="route-review">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        Revisar caminhos
      </button>
      {open && <RouteList graph={graph} focus={focus} />}
    </section>
  );
}

function RouteList({
  graph,
  focus,
}: {
  graph: FlowGraph;
  focus: (id: string) => void;
}) {
  const problems = validateAutomationGraph(graph);
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const [all, setAll] = useState(false);
  return (
    <>
      <small role="status">
        {problems.length
          ? problems.length + " pendências"
          : "Sem alertas locais"}
      </small>
      <p>Revisão local. Valide no servidor e simule antes de publicar.</p>
      <label>
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => setAll(e.target.checked)}
        />{" "}
        Todos os blocos
      </label>
      <ul>
        {problems
          .filter((p) => !p.nodeId || !nodes.has(p.nodeId))
          .map((p, i) => (
            <li key={i}>{p.message}</li>
          ))}
        {graph.nodes.map((node, index) => {
          const issues = problems.filter((p) => p.nodeId === node.id);
          if (!all && !issues.length) return null;
          const outgoing = graph.edges.filter((e) => e.source === node.id);
          const ports = new Set([
            ...(node.type === "unsupported" ? [] : automationNodePorts(node)),
            ...outgoing.map((e) => e.port),
          ]);
          return (
            <li key={index}>
              <button
                type="button"
                aria-label={"Localizar " + node.label}
                onClick={() => focus(node.id)}
              >
                {node.label}
              </button>
              {issues.map((p, i) => (
                <small key={i}>
                  {node.type === "unsupported" && p.field === "type"
                    ? "Bloco sem adaptação"
                    : (titles[p.code] ?? p.message)}
                </small>
              ))}
              {[...ports].map((port) => (
                <div key={port}>
                  {port} →{" "}
                  {outgoing
                    .filter((e) => e.port === port)
                    .map((e) => nodes.get(e.target)?.label ?? "Destino ausente")
                    .join(", ") || "Sem destino"}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </>
  );
}
