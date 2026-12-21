import { Link } from "react-router";
import type { AutomationDefinitionV1, } from "@jrc/contracts";

export function FlowOverview({
  items, families,
  more,
  admin,
}: {
  items: AutomationDefinitionV1[];
  families?:ReadonlyMap<string,readonly {item:AutomationDefinitionV1}[]>;
  more: boolean;
  admin: boolean;
}) {
  const graphs = items.map(i => families?.get(i.id)?.filter(b=>b.item.organizationId===i.organizationId).flatMap(b=>b.item.draft.graph.nodes) ?? i.draft.graph.nodes);
  const count = (match: (type: string) => boolean) =>
    graphs.filter((nodes) => nodes.some((n) => match(n.type))).length;
  const groups = [
    ["Bots na lista", items.length],
    ["Com API", count((t) => t === "http")],
    ["Com IA", count((t) => t.startsWith("ai-"))],
    ["WhatsApp Flow", count((t) => t === "whatsapp-flow")],
  ];
  return (
    <section className="jrc-flow-summary" aria-label="Visão geral do Flow">
      <header>
        <strong>Visão geral do Flow</strong>
        <div>
          {admin && <Link to="/channels/meta/connect">Números da Meta</Link>}
          <Link to="/automation-executions">Relatório de execuções</Link>
        </div>
      </header>
      <dl>
        {groups.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <small>
        Contagem por bot nos rascunhos visíveis, incluindo os de bots
        publicados.{" "}
        {more ? "Carregue mais para incluir outros resultados." : ""}
      </small>
    </section>
  );
}
