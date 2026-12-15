import { Link } from "react-router";
import type { FlowNode } from "@jrc/contracts";
import { guidedSetupNavigation } from "../guided-setup/navigation.js";

type Destination = Pick<FlowNode, "id" | "label" | "type">;

const sections = [
  ["Comportamento", ["start", "menu", "input", "schedule", "condition", "switch", "delay"]],
  ["Atendimento humano", ["handoff", "directory-menu"]],
  ["WhatsApp Flow", ["whatsapp-flow"]],
  ["Integrações", ["http", "sql", "domain"]],
  ["Inteligência artificial", ["ai-classify", "ai-extract", "ai-generate", "ai-summarize", "ai-agent"]],
  ["Variáveis e tags", ["variable", "data-set", "data-rename", "data-pick", "data-merge", "data-map", "data-filter", "json-parse", "json-stringify", "expression", "tag", "attribute"]],
  ["Subfluxos", ["subflow"]],
] satisfies [string, string[]][];

export function BotDraftNavigation({ botId, nodes, suffix, locked }: {
  botId: string;
  nodes: readonly Destination[];
  suffix: string;
  locked: boolean;
}) {
  const editor = "/automations/" + encodeURIComponent(botId) + "/edit";
  function blockLink(node: Destination) {
    const query = new URLSearchParams(suffix);
    query.set("node", node.id);
    const search = query.toString();
    const label = node.label || node.id;
    return guidedSetupNavigation(search).nodeId === node.id
      ? <Link key={node.id} to={editor + "?" + search}>{label}</Link>
      : <span key={node.id}>{label} · Localize pelo nome no editor</span>;
  }
  return (
    <nav className="bot-draft-nav" aria-label="Configuração do fluxo">
      <strong>Configuração do fluxo</strong>
      {locked ? <p>Salve ou cancele as alterações de identidade antes de navegar.</p> : <>
        <Link to={editor + suffix}>Editar fluxo</Link>
        <Link to="/channels/meta/connect">Caixas e números da Meta</Link>
        <small>As caixas pertencem à empresa. Abrir a lista não vincula este bot.</small>
        {sections.map(([title, types]) => {
          const matches = nodes.filter(node => types.includes(node.type));
          if (!matches.length) return null;
          return <details key={title}>
            <summary><span>{title}</span> <small>({matches.length})</small></summary>
            {types.includes("whatsapp-flow") && <small>Disponível somente no simulador.</small>}
            {matches.map(blockLink)}
          </details>;
        })}
      </>}
    </nav>
  );
}
