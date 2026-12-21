import {
  automationNodePorts,
  AutomationGraphV1Schema,
} from "./automations-v1.js";
import type { FlowGraph } from "./flows.js";

/** Split the success edge only. A question remains a separate durable wait. */
export function appendFlowQuestion(
  graph: FlowGraph,
  source: string,
  id: string,
  edgeId: string,
): FlowGraph | null {
  const current = graph.nodes.find((n) => n.id === source);
  if (
    !current ||
    current.type !== "input" ||
    graph.nodes.length >= 150 ||
    graph.edges.length >= 300
  )
    return null;
  if (
    new Set(graph.nodes.map((n) => n.id)).size !== graph.nodes.length ||
    graph.nodes.some((n) => n.id === id) ||
    graph.edges.some((e) => e.id === edgeId)
  )
    return null;
  const group=current.data.formGroupV1;
  if(typeof group==='string'&&graph.nodes.filter(n=>n.type==='input'&&n.data.formGroupV1===group).length>=15)return null;
  const routes = graph.edges.filter((e) => e.source === source);
  const valid = automationNodePorts(current);
  if (
    new Set(routes.map((e) => e.port)).size !== routes.length ||
    routes.some(
      (e) =>
        !valid.includes(e.port) || !graph.nodes.some((n) => n.id === e.target),
    )
  )
    return null;
  const next = routes.find((e) => e.port === "next");
  const taken = new Set(
    graph.nodes.flatMap((n) => [n.data.variable, n.data.target]),
  );
  let number = 2;
  while (
    taken.has("resposta" + number) ||
    graph.nodes.some((n) => n.label === "Pergunta " + number)
  )
    number++;
  const x =
    current.position.x <= 99720
      ? current.position.x + 280
      : current.position.x - 280;
  let y = current.position.y;
  const direction = y > 60000 ? -1 : 1;
  while (
    graph.nodes.some(
      (n) =>
        Math.abs(n.position.x - x) < 245 && Math.abs(n.position.y - y) < 180,
    )
  )
    y += direction * 190;
  const question = {
    id,
    label: "Pergunta " + number,
    type: "input",
    position: { x, y },
    data: {
      inputConfigVersion: 1,
      ...(typeof group==='string'?{formGroupV1:group}:{}),
      text: "Qual é sua resposta?",
      variable: "resposta" + number,
    },
  };
  const edges = graph.edges.map((e) => (e === next ? { ...e, target: id } : e));
  edges.push(
    next
      ? { id: edgeId, source: id, port: "next", target: next.target }
      : { id: edgeId, source, port: "next", target: id },
  );
  const parsed = AutomationGraphV1Schema.safeParse({
    nodes: [...graph.nodes, question],
    edges,
  });
  return parsed.success ? parsed.data : null;
}
