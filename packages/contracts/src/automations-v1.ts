import {WhatsAppFlowDraft} from './whatsapp-flow.js';
import { z } from 'zod';
import { AttendanceDiagnosticSchema } from './attendance-resume-v1.js';
import { MenuWaitConfigV2Schema } from './automation-menu.js';
import {boxTemplateRoutes} from './automation-box-routing.js';

import { FlowGraphSchema, type FlowGraph } from './flows.js';
import { type FlowNode } from './flows.js';
import { AUTOMATION_NODE_DEFINITIONS, getNodeDefinition, type NodeDiagnostic } from './automation-node-definitions.js';
export { nodeDiagnosticsToStrings } from './automation-node-definitions.js';

export const AUTOMATION_CONTRACT_VERSION = 1 as const;
export const AUTOMATION_ORIGIN = 'jrc-automation-v2' as const;
export const AUTOMATION_NODE_CATALOG_V1 = AUTOMATION_NODE_DEFINITIONS.map(({ type, version, label, category, description, availability, unavailableReason, capabilitiesRequired, runtimeSupported }) => ({ type, version, label, category, description, availability, unavailableReason, capabilitiesRequired, runtimeSupported }));
export function automationNodePorts(node: FlowNode): string[] { return getNodeDefinition(node.type, 1)?.ports(node) ?? ['next']; }

const forbiddenSecretKey = /(?:access.?token|token|api.?key|secret|password|authorization|private.?key|connection.?string|credential)$/iu;

function findSecretKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSecretKey(item);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (forbiddenSecretKey.test(key)) return key;
    const found = findSecretKey(child);
    if (found) return found;
  }
  return null;
}

export const AutomationGraphV1Schema = FlowGraphSchema.superRefine((graph, context) => {
  graph.nodes.forEach((node,index)=>{
    if(node.type==='whatsapp-flow'&&!WhatsAppFlowDraft.safeParse(node.data).success)
      context.addIssue({code:'custom',path:['nodes',index,'data'],message:'Configuração de WhatsApp Flow inválida.'});
  });
  const key = findSecretKey(graph);
  if (key) context.addIssue({ code: 'custom', message: `Secret field is not allowed in automation DTO: ${key}` });
});

function configMessage(node: FlowNode, path: readonly PropertyKey[], fallback: string): string {
  const [field, part] = path;
  if (node.type === 'http' && (node.data.httpConfigVersion === 1 || node.data.httpConfigVersion === 2)) {
    if (field === 'credentialId') return 'Selecione uma credencial pelo nome em “Credencial da consulta”.';
    if (field === 'credentialRevision') return node.data.credentialId
      ? 'Use “Atualizar credenciais” e selecione novamente a “Credencial da consulta”.'
      : 'A revisão é preenchida automaticamente ao escolher a “Credencial da consulta”.';
  }
  const version = node.data.handoffVersion;
  if (node.type === 'handoff' && (version === 1 || version === 4)) {
    if (field === 'destination') {
      if (!part || part === 'integrationId') return 'Selecione a caixa da central em “Caixa de atendimento”.';
      const labels: Record<string, string> = { accountId: 'a conta', inboxId: 'a caixa',
        destinationRevision: 'a versão do vínculo', credentialRevision: 'a versão da credencial' };
      const label = labels[String(part)];
      if (label) return 'Use “Atualizar destinos” e selecione o destino para confirmar ' + label + ' da central.';
    }
    if (field === 'target' && version === 4) return 'Confirme “Fila geral da caixa” na caixa de atendimento selecionada.';
    if (field === 'target' && !node.data.target) return 'Escolha “Time de atendimento” ou “Agente de atendimento”.' +
      (node.data.intake === undefined ? ' Para atendimento sem atribuição, use “Fila geral da caixa” se disponível.' : '');
  }
  return fallback;
}

/** Version-1 graph semantics. Creation availability never rejects existing nodes. */
export function validateAutomationGraph(input: unknown): NodeDiagnostic[] {
  const parsed = AutomationGraphV1Schema.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map(issue => ({ nodeId: null, field: issue.path.join('.'), code: 'INVALID_GRAPH', message: issue.message }));
  const graph = parsed.data, diagnostics: NodeDiagnostic[] = [];
  try{boxTemplateRoutes(graph);}catch(error){diagnostics.push({nodeId:null,field:'data.boxRoutes',code:'FLOW_BOX_TEMPLATE_INVALID',message:error instanceof Error?error.message:'FLOW_BOX_TEMPLATE_INVALID'});}
  const add = (nodeId: string | null, field: string, code: string, message: string) => {
    const node = graph.nodes.find(item => item.id === nodeId);
    diagnostics.push({ nodeId, field, code, message: node ? `${node.label}: ${message}` : message });
  };
  const ids = new Set<string>(), edgeIds = new Set<string>(), connected = new Set<string>();
  for (const node of graph.nodes) {
    if (ids.has(node.id)) add(node.id, 'id', 'DUPLICATE_NODE_ID', 'Os identificadores dos blocos devem ser únicos.');
    ids.add(node.id);
  }
  if (graph.nodes.filter(node => node.type === 'start').length !== 1) add(null, 'nodes', 'START_COUNT', 'O fluxo precisa de exatamente um início.');
  for (const edge of graph.edges) {
    if (edgeIds.has(edge.id)) add(edge.source, `edges.${edge.id}.id`, 'DUPLICATE_EDGE_ID', 'Os identificadores das conexões devem ser únicos.');
    edgeIds.add(edge.id);
    if (!ids.has(edge.source) || !ids.has(edge.target)) add(ids.has(edge.source) ? edge.source : null, `edges.${edge.id}`, 'MISSING_NODE', 'Conexão aponta para um bloco inexistente.');
    const key = JSON.stringify([edge.source, edge.port]);
    if (connected.has(key)) add(edge.source, `edges.${edge.id}.port`, 'DUPLICATE_PORT', 'Cada saída permite uma única conexão.');
    connected.add(key);
    const source = graph.nodes.find(node => node.id === edge.source), target = graph.nodes.find(node => node.id === edge.target);
    if (source && !automationNodePorts(source).includes(edge.port)) add(source.id, `edges.${edge.id}.port`, 'INVALID_PORT', 'saída inválida.');
    if (target?.type === 'annotation') add(edge.source, `edges.${edge.id}.target`, 'ANNOTATION_INBOUND', 'Uma anotação não pode receber o fluxo da conversa.');
    if (target?.type === 'start') add(edge.source, `edges.${edge.id}.target`, 'START_REENTRY', 'Uma conexão não pode retornar ao início.');
  }
  for (const node of graph.nodes) {
    const definition = getNodeDefinition(node.type, 1);
    if (!definition) { add(node.id, 'type', 'UNKNOWN_NODE_TYPE', `tipo ${node.type} ainda não suportado.`); continue; }
    if(node.type==='input'&&typeof node.data.formGroupV1==='string'&&
      graph.nodes.filter(n=>n.type==='input'&&n.data.formGroupV1===node.data.formGroupV1).length>15)
      add(node.id,'data.formGroupV1','FORM_LIMIT','Cada formulário admite até 15 perguntas.');
    if(node.type==='annotation'&&node.data.linkedNodeId!==undefined&&
      (node.data.linkedNodeId===node.id||!ids.has(String(node.data.linkedNodeId)))){
      add(node.id,'data.linkedNodeId','ANNOTATION_LINK','Escolha outro bloco existente como referência visual.');
    }
    if (!definition.runtimeSupported) add(node.id, 'type', 'RUNTIME_UNAVAILABLE', definition.unavailableReason!);
    if (['tag', 'attribute', 'note', 'resolve', 'media','domain'].includes(node.type)) {
      const marker = node.type === 'media' ? 'mediaEffectVersion' : 'conversationEffectVersion';
      if (node.data[marker] !== 2) add(node.id, `data.${marker}`, 'ACTION_RECONFIGURATION_REQUIRED',
        'Abra este bloco e configure a caixa e os recursos autorizados antes de publicar.');
    }
    for (const port of definition.ports(node)) if (!connected.has(JSON.stringify([node.id, port]))) add(node.id, `ports.${port}`, 'MISSING_CONNECTION', `conecte a saída ${port}.`);
    const configured = definition.schema.safeParse(node.data);
    if (!configured.success) for (const issue of configured.error.issues) add(node.id, ['data', ...issue.path].join('.'), 'INVALID_CONFIG', configMessage(node, issue.path, issue.message));
  }
  const reachable = new Set<string>(), active = new Set<string>(), visited = new Set<string>();
  const walk = (id: string) => { if (reachable.has(id)) return; reachable.add(id); for (const edge of graph.edges.filter(item => item.source === id)) walk(edge.target); };
  const start = graph.nodes.find(node => node.type === 'start'); if (start) walk(start.id);
  for (const node of graph.nodes) if (node.type!=='annotation'&&!reachable.has(node.id)) add(node.id, 'id', 'UNREACHABLE_NODE', 'Há blocos sem caminho a partir do início.');
  const cycles = (id: string): boolean => {
    if (active.has(id)) return true; if (visited.has(id)) return false;
    visited.add(id); active.add(id);
    // V2 menus explicitly opt into durable event waits. Historical menus keep their original validation rule.
    const node=graph.nodes.find(node => node.id === id);
    const waitsForInput=node?.type==='input'||node?.type==='directory-menu'||node?.type==='menu'&&MenuWaitConfigV2Schema.safeParse(node.data).success;
    if (!waitsForInput) for (const edge of graph.edges.filter(item => item.source === id)) if (cycles(edge.target)) return true;
    active.delete(id); return false;
  };
  if (graph.nodes.some(node => cycles(node.id))) add(null, 'edges', 'CYCLE_WITHOUT_INPUT', 'Há um ciclo sem captura de resposta. Inclua uma espera por nova mensagem.');
  return diagnostics;
}

export const AutomationLifecycleStatusV1Schema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);

export const AutomationDefinitionV1Schema = z.strictObject({
  schemaVersion: z.literal(AUTOMATION_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(150).optional(),
  lifecycleStatus: AutomationLifecycleStatusV1Schema,
  draft: z.strictObject({
    revision: z.number().int().positive(),
    graph: AutomationGraphV1Schema,
  }),
  activeVersion: z.number().int().positive().nullable(),
  updatedAt: z.iso.datetime(),
}).refine(
  ({ lifecycleStatus, activeVersion }) => lifecycleStatus !== 'PUBLISHED' || activeVersion !== null,
  { message: 'Published automation requires an active version.', path: ['activeVersion'] },
);

export const AutomationPublishedVersionV1Schema = z.strictObject({
  schemaVersion: z.literal(AUTOMATION_CONTRACT_VERSION),
  automationId: z.uuid(),
  organizationId: z.uuid(),
  version: z.number().int().positive(),
  graph: AutomationGraphV1Schema,
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  publishedAt: z.iso.datetime(),
});

export const AutomationBindingV1Schema = z.strictObject({
  schemaVersion: z.literal(AUTOMATION_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  automationId: z.uuid(),
  version: z.number().int().positive(),
  channelId: z.uuid(),
  humanDestinationId: z.uuid().nullable(),
  status: z.enum(['ACTIVE', 'PAUSED', 'DISABLED']),
  revision: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const AutomationExecutionSummaryV1Schema = z.strictObject({
  schemaVersion: z.literal(AUTOMATION_CONTRACT_VERSION),
  id: z.uuid(),
  organizationId: z.uuid(),
  automationId: z.uuid(),
  version: z.number().int().positive(),
  bindingId: z.uuid(),
  channelId: z.uuid(),
  status: z.enum(['QUEUED', 'RUNNING', 'WAITING', 'HANDOFF', 'COMPLETED', 'FAILED', 'CANCELED', 'UNKNOWN']),
  currentNodeId: z.string().min(1).max(100).nullable(),
  correlationId: z.uuid(),
  startedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  attendanceDiagnostic: AttendanceDiagnosticSchema.optional(),
});

export interface LegacyFlowRecordV1 {
  id: string;
  name: string;
  graph: FlowGraph;
  revision: number;
  publishedVersion: number | null;
  updatedAt: string;
}

export function adaptLegacyFlowRecordToAutomationV1(
  flow: LegacyFlowRecordV1,
  organizationId: string,
): AutomationDefinitionV1 {
  return AutomationDefinitionV1Schema.parse({
    schemaVersion: AUTOMATION_CONTRACT_VERSION,
    id: flow.id,
    organizationId,
    name: flow.name,
    lifecycleStatus: flow.publishedVersion === null ? 'DRAFT' : 'PUBLISHED',
    draft: { revision: flow.revision, graph: flow.graph },
    activeVersion: flow.publishedVersion,
    updatedAt: flow.updatedAt,
  });
}

export type AutomationGraphV1 = z.infer<typeof AutomationGraphV1Schema>;
export type AutomationDefinitionV1 = z.infer<typeof AutomationDefinitionV1Schema>;
export type AutomationPublishedVersionV1 = z.infer<typeof AutomationPublishedVersionV1Schema>;
export type AutomationBindingV1 = z.infer<typeof AutomationBindingV1Schema>;
export type AutomationExecutionSummaryV1 = z.infer<typeof AutomationExecutionSummaryV1Schema>;

export const LigoOriginSchema=z.strictObject({
  bot:z.string().regex(/^[a-f0-9]{24}$/),
  group:z.string().regex(/^[a-f0-9]{24}$/),
  revision:z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/)
});
export type LigoOrigin=z.infer<typeof LigoOriginSchema>;
