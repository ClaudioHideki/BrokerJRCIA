import {FlowScriptSchema} from './grouped-flow.js';
import {WhatsAppFlowConfig} from './whatsapp-flow.js';
import { z } from 'zod';
import { CompatibleAutomationHandoffConfigSchema } from './automation-handoff-v1.js';
import {DirectoryMenuSchema} from './automation-box-routing.js';
import { ScheduleNodeConfigSchema } from './automation-schedule.js';
import { menuOptions, type FlowNode } from './flows.js';
import {DATA_NODE_TYPES,compatibleDataNodeSchema,dataNodePorts} from './automation-data-v2.js';
import {compatibleAiNodeSchema} from './automation-ai.js';
import {compatibleHttpQuerySchema} from './automation-http-query.js';
import {compatibleInputCaptureSchema,inputCapturePorts} from './automation-input.js';
import {compatibleMenuSchema,menuAttemptPorts} from './automation-menu.js';
import {compatibleConversationEffectSchema,conversationEffectPorts} from './automation-conversation-effects.js';
import {SwitchNodeConfigSchema,switchNodePorts} from './automation-switch.js';
import {DomainCommandConfigSchema} from './automation-domain-command.js';
import {compatibleAutomationEntrySchema} from './automation-entry.js';

export const NodeDiagnosticSchema = z.object({
  nodeId: z.string().nullable(), field: z.string(), code: z.string(), message: z.string(),
});
export type NodeDiagnostic = z.infer<typeof NodeDiagnosticSchema>;
export interface AutomationNodeDefinition {
  type: string; version: number; label: string; category: string; description: string;
  schema: z.ZodType; ports(node: FlowNode): string[]; capabilitiesRequired: readonly string[];
  availability: 'AVAILABLE' | 'UNAVAILABLE'; unavailableReason: string | null;
  runtimeSupported: boolean;
}

const safeKey = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.-]{0,99}$/)
  .refine(value => !value.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part)), 'Nome de variável inválido.');
const value = (input: unknown) => typeof input === 'string' ? input : typeof input === 'number' || typeof input === 'boolean' ? String(input) : '';
const text = z.unknown().refine(input => Boolean(value(input).trim()) && value(input).length <= 4096, 'Informe uma mensagem de até 4096 caracteres.');
const credentialId = z.string().regex(/^[0-9a-f-]{36}$/i, 'Selecione uma credencial do cofre.');
const config = (shape: z.ZodRawShape = {}) => z.object(shape).passthrough();
const next = () => ['next'];
const terminal = () => [];
const io = () => ['success', 'error'];
const define = (type: string, label: string, category: string, schema: z.ZodType, ports: AutomationNodeDefinition['ports'] = next,
  pending: string | null = null, runtimeSupported = true): AutomationNodeDefinition => ({
  type, version: 1, label, category, description: label, schema, ports, runtimeSupported,
  capabilitiesRequired: pending ? [pending] : [], availability: pending ? 'UNAVAILABLE' : 'AVAILABLE',
  unavailableReason: pending ? `A criação deste bloco aguarda ${pending}; grafos existentes são preservados.` : null,
});

// Version 1 accepts historical configurations without changing their execution semantics.
// Availability controls the creation palette only; it must never gate a published executor.
export const AUTOMATION_NODE_DEFINITIONS: readonly AutomationNodeDefinition[] = [
  define('start', 'Mensagem recebida', 'TRIGGERS', compatibleAutomationEntrySchema(config())),
  {...define('whatsapp-flow','WhatsApp Flow','CONVERSATION',WhatsAppFlowConfig,()=>['completed','timeout','error'],'homologação Meta',false),
   unavailableReason:'WhatsApp Flow disponível no Playground. Publicação bloqueada até homologar o transporte Meta.'},
  define('message', 'Enviar texto', 'CONVERSATION', config({ text, jrcAttendanceProtocolVersion:z.literal(1).optional() })),
  define('directory-menu','Atendentes da caixa','INPUTS',DirectoryMenuSchema,node=>['selected','back','exhausted',...(node.data.timeoutSeconds===undefined?[]:['timeout'])]),
  define('input', 'Capturar resposta', 'INPUTS', compatibleInputCaptureSchema(config({ variable: safeKey,
    text: z.unknown().refine(input => value(input).length <= 4096, 'Pergunta muito longa.').optional(),
    timeout: z.unknown().refine(input => !(Number(input ?? 0) > 0), 'Timeout importado ainda não suportado.').optional() })),inputCapturePorts),
  define('menu', 'Menu textual', 'INPUTS', compatibleMenuSchema(config({ text, options: z.unknown().refine(options => {
    const parsed = menuOptions({ id: '', label: '', position: { x: 0, y: 0 }, type: 'menu', data: { options } });
    return Array.isArray(options) && parsed.length >= 2 && parsed.length <= 30 && parsed.length === options.length && new Set(parsed.map(option => option.value)).size === parsed.length;
  }, 'Configure de 2 a 30 opções numeradas e únicas.') })), menuAttemptPorts),
  define('condition', 'Condição', 'LOGIC', config({ field: safeKey, operator: z.enum(['equals', 'not_equals', 'contains', 'starts_with', 'present', 'not_contains', 'in', 'not_in', 'lt', 'lte', 'gt', 'gte']) }), () => ['yes', 'no']),
  define('switch','Decidir por vários valores','LOGIC',SwitchNodeConfigSchema,node=>switchNodePorts(node.data)),
  define('variable', 'Definir variável', 'DATA', config({ variable: safeKey,scriptV1:FlowScriptSchema.optional() }).refine(data=>data.scriptV1===undefined||FlowScriptSchema.safeParse(data.scriptV1).data?.variable===data.variable)),
  ...DATA_NODE_TYPES.map(type =>
    define(type, ({ 'data-set': 'Definir dado', 'data-rename': 'Renomear dado', 'data-pick': 'Selecionar campos', 'data-merge': 'Mesclar objetos', 'data-map': 'Mapear lista', 'data-filter': 'Filtrar lista', 'json-parse': 'Ler JSON', 'json-stringify': 'Gerar JSON', expression: 'Expressão segura' } as Record<string, string>)[type]!, 'DATA',
      compatibleDataNodeSchema(type,config({ target: z.string(), ...(type === 'expression' ? { expression: z.string() } : {}) })), node=>dataNodePorts(node.data), null)),
  define('http', 'Consulta HTTPS', 'INTEGRATIONS', compatibleHttpQuerySchema(config({ target: safeKey, credentialId, url: z.string().startsWith('https://') })), () => ['success', 'client_error', 'server_error', 'timeout', 'unknown']),
  define('sql', 'Consulta SQL', 'INTEGRATIONS', config({ target: safeKey, credentialId, query: z.string() }), io, 'capacidade fora do escopo de criação Broker'),
  define('code', 'JavaScript isolado', 'LOGIC', config({ target: safeKey, code: z.string() }), io, 'capacidade fora do escopo de criação Broker'),
  ...['ai-generate', 'ai-classify', 'ai-extract', 'ai-summarize', 'ai-agent'].map(type => define(type,
    ({ 'ai-generate': 'IA: gerar', 'ai-classify': 'IA: classificar', 'ai-extract': 'IA: extrair', 'ai-summarize': 'IA: resumir', 'ai-agent': 'Agente de IA' } as Record<string, string>)[type]!, 'AI',
    compatibleAiNodeSchema(type,config({ target: safeKey, credentialId })), node=>node.data.aiConfigVersion===undefined?['success','error']:['success','error','timeout','unknown'], type === 'ai-agent' ? 'agente genérico fora do escopo de criação Broker' : null)),
  define('redirect','Direcionador','LOGIC',config(),next),
  define('annotation','Anotação','ORGANIZATION',config({
    text:z.string().max(4096), color:z.string().regex(/^#[0-9a-f]{6}$/i),
    linkedNodeId:z.string().min(1).max(100).optional(),
  }),terminal),
  define('delay', 'Aguardar', 'LOGIC', config({
    seconds:z.coerce.number().int().min(1).max(604800),
    timerMessagesV1:z.strictObject({
      enter:z.string().max(1000).optional(),waiting:z.string().max(1000).optional(),finish:z.string().max(1000).optional(),
    }).optional(),
  }), next),
  define('subflow', 'Subflow versionado', 'LOGIC', config({ automationId: credentialId, version: z.coerce.number().int().positive(), timeoutMs: z.preprocess(input => input ?? 10000, z.coerce.number().int().min(100).max(30000)).optional() }), next),
  define('handoff', 'Atendimento humano', 'HUMAN', CompatibleAutomationHandoffConfigSchema, terminal),
  define('end', 'Encerrar', 'LOGIC', config(), terminal),
  define('media', 'Enviar mídia', 'CONVERSATION', compatibleConversationEffectSchema('media',config({ url: z.url(), mediaType: z.enum(['image', 'audio', 'video', 'document']) })), node=>conversationEffectPorts(node.data,node.type)),
  define('schedule', 'Horário', 'LOGIC', ScheduleNodeConfigSchema, () => ['open', 'closed']),
  define('tag', 'Adicionar etiqueta', 'HUMAN', compatibleConversationEffectSchema('tag',config({ tag: z.string().min(1) })), node=>conversationEffectPorts(node.data,node.type)),
  define('attribute', 'Definir atributo', 'HUMAN', compatibleConversationEffectSchema('attribute',config({ name: z.string().min(1), value: z.unknown().refine(input => input !== undefined, 'Informe um valor.') })), node=>conversationEffectPorts(node.data,node.type)),
  define('note', 'Nota interna', 'HUMAN', compatibleConversationEffectSchema('note',config({ text })), node=>conversationEffectPorts(node.data,node.type)),
  define('resolve', 'Resolver e encerrar', 'HUMAN', compatibleConversationEffectSchema('resolve',config()), node=>conversationEffectPorts(node.data,node.type)),
  define('domain','CRM: lead, tarefa ou reunião','INTEGRATIONS',DomainCommandConfigSchema,node=>conversationEffectPorts(node.data,node.type)),
];
export function getNodeDefinition(type: string, version: number): AutomationNodeDefinition | null {
  return AUTOMATION_NODE_DEFINITIONS.find(definition => definition.type === type && definition.version === version) ?? null;
}
export function nodeDiagnosticsToStrings(diagnostics: readonly NodeDiagnostic[]): string[] { return diagnostics.map(item => item.message); }
export function legacyStringsToNodeDiagnostics(messages: readonly string[]): NodeDiagnostic[] {
  // Old messages cannot identify a node safely, especially when labels are duplicated.
  return messages.map(message => ({ nodeId: null, field: '', code: 'LEGACY_VALIDATION', message }));
}
