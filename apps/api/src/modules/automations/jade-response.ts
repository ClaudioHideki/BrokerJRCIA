import { createN8nFlowReview } from './n8n-flow-review.js';

type ReviewInput = Parameters<typeof createN8nFlowReview>;
export type JadeResponseContext = Readonly<{
  scope: ReviewInput[0] & Readonly<{botId: string; queueId: string}>;
  tenantId: string;
  routes: readonly (ReviewInput[1][number] & Readonly<{legacyLabel: string}>)[];
  groups?: readonly string[];
}>;
export type JadeResponseKind = 'REPLY' | 'END' | 'HANDOFF' | 'GROUP' | 'HOLD' | 'REVIEW_ROUTE' | 'BLOCKED';
export type JadeResponse = Readonly<{
  status: 200 | 202;
  fields: Readonly<{kind: JadeResponseKind; texto: string; complemento: string; setor: string; grupo: string}>;
}>;

function result(kind: JadeResponseKind, fields: Partial<Omit<JadeResponse['fields'], 'kind'>> = {}): JadeResponse {
  return {status: 200, fields: {kind, texto: '', complemento: '', setor: '', grupo: '', ...fields}};
}

type Data = Record<string, unknown>;
const record = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v);
const selectors = ['destino', 'destination_ligo', 'fila_destino'];
const groups = new Set(['TRABALHE_CONOSCO', 'PRIVACIDADE', 'JRC_CONVERSAS']);
const actions = new Set(['RESPONDER', 'ENCERRAR', 'IGNORAR', 'TRANSFERIR_HUMANO', 'ENTRAR_GRUPO', 'TRANSFERIR_BOT']);
const maxBytes = 32 * 1024;
const pending = (): JadeResponse => ({...result('BLOCKED'), status: 202});
const validId = (id: unknown): boolean => typeof id === 'string' && id.length > 0 && id.length <= 180 &&
  id.trim() === id && !/\$\$|[\u0000-\u001f\u007f]|\p{Surrogate}/u.test(id);

function allowedText(text: string): boolean {
  return text.length <= 4096 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\p{Surrogate}|\{\{|\}\}/u.test(text) &&
    !/\b(?:bearer|basic)\s+\S|-----BEGIN [^-]*PRIVATE KEY|(?:password|senha|token|authorization|secret|api.?key)\s*[:=]\s*\S/iu.test(text);
}

function parse(receipt: unknown): Data | null {
  if (!record(receipt) || receipt.status !== 200) return null;
  const raw = receipt.body;
  if (typeof raw !== 'string' || raw.length > maxBytes || Buffer.byteLength(raw) > maxBytes || /\p{Surrogate}/u.test(raw))
    return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!record(data)) return null;
  // JSON.parse collapses duplicate keys (including escaped spellings). Count
  // the original outer names outside strings before trusting any decision.
  let depth = 0, names = 0;
  for (const token of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?|[{}\[\]]/gu)) {
    if (token[0][0] === '"') {
      if (token[1] && depth === 1 && ++names > 128) return null;
    } else if (token[0] === '{' || token[0] === '[') {
      if (++depth > 8) return null;
    } else depth--;
  }
  return names === Object.keys(data).length ? data : null;
}

function correlated({scope, tenantId}: JadeResponseContext, data: Data): boolean {
  if (data.message_id !== scope.messageId || data.conversation_id !== scope.conversationId) return false;
  const optional = {
    tenant_id: tenantId, organization_id: scope.organizationId, inbox_id: scope.inboxId, workflow_id: scope.workflowId,
    profile_id: scope.profileId, bot_id: scope.botId, queue_id: scope.queueId,
  };
  return Object.entries(optional).every(([k, expected]) => !Object.hasOwn(data, k) || data[k] === expected);
}

function authorizedHandoff({scope, routes}: JadeResponseContext, data: Data): boolean {
  if ((data.destino !== 'SUPORTE' && data.destino !== 'FINANCEIRO') ||
      data.estado_conversa !== 'HANDOFF_PENDING' || data.handoff_status !== 'PENDING' ||
      data.handoff_request_id !== scope.messageId || data.transferir_ligo !== 'SIM' || data.encerrar_ligo !== 'NAO')
    return false;
  const matches = routes.filter(route => route.organizationId === scope.organizationId && route.inboxId === scope.inboxId &&
    route.workflowId === scope.workflowId && route.profileId === scope.profileId && route.destination === data.destino);
  const route = matches[0];
  return matches.length === 1 && !!route && route.contextProfileId === scope.profileId &&
    route.botId === scope.botId && route.queueId === scope.queueId &&
    validId(route.legacyLabel) && route.legacyLabel === data.destination_ligo;
}

function project(trusted: JadeResponseContext, data: Data): JadeResponse {
  if (data.ok_ligo !== 'SIM' || typeof data.acao !== 'string' || !actions.has(data.acao)) return result('BLOCKED');
  if (data.erro) return pending();
  if (data.estado_conversa === 'HUMAN_ACTIVE' || data.current_agent === 'HUMAN') data.ignorar_ligo = 'SIM';
  if (data.acao !== 'IGNORAR' && data.ignorar_ligo !== 'SIM') {
    if (data.acao === 'TRANSFERIR_HUMANO') {
      if (!authorizedHandoff(trusted, data)) return result('BLOCKED');
      // The verified legacy alias is not the destination of the Flow handoff.
      delete data.destination_ligo;
    } else {
      if (data.handoff_status !== 'NONE' || data.handoff_request_id ||
          data.estado_conversa === 'HANDOFF_PENDING' || data.estado_conversa === 'HANDOFF_FAILED') return pending();
      const closing = data.acao === 'ENCERRAR';
      if (data.estado_conversa !== (closing ? 'CLOSED' : 'BOT_ACTIVE') ||
          data.encerrar_ligo !== (closing ? 'SIM' : 'NAO') || data.transferir_ligo !== 'NAO') return result('BLOCKED');
    }
  }
  const plan = createN8nFlowReview(trusted.scope, trusted.routes).review(data);
  switch (plan.kind) {
    case 'REVIEW_ROUTE':
      if (data.acao === 'ENTRAR_GRUPO' && typeof data.destino === 'string' && groups.has(data.destino) &&
          trusted.groups?.includes(data.destino) && !data.destination_ligo && !data.fila_destino && !data.crossbot_context_uri)
        return result('GROUP', {grupo: data.destino});
      return result('REVIEW_ROUTE');
    case 'HANDOFF': return result('HANDOFF', {setor: plan.context.destination});
    case 'HOLD': return result('HOLD');
    case 'END':
    case 'REPLY':
      if (!plan.messages.every(allowedText)) return result('BLOCKED');
      if (plan.kind === 'END' && plan.messages.length > 1) return result('BLOCKED');
      if (selectors.some(key => Object.hasOwn(data, key)) || data.crossbot_context_uri) return result('REVIEW_ROUTE');
      return result(plan.kind, {texto: plan.messages[0] ?? '', complemento: plan.messages[1] ?? ''});
    default: return result('BLOCKED');
  }
}

// The worker supplies bound identities, ownership and routes. This pure step
// does not reserve a turn. A 202 requires reconciliation before another effect.
export function normalizeJadeResponse(trusted: JadeResponseContext, receipt: unknown): JadeResponse {
  const s = trusted?.scope;
  if (s?.authenticated !== true || ![trusted.tenantId, s.organizationId, s.inboxId, s.conversationId,
    s.messageId, s.workflowId, s.profileId, s.botId, s.queueId].every(validId) ||
    !Array.isArray(trusted.routes) || trusted.routes.length > 64 || !trusted.routes.every(record) ||
    (trusted.groups !== undefined && !Array.isArray(trusted.groups))) return result('BLOCKED');
  if (s.owner !== 'BOT') return result('HOLD');
  const data = parse(receipt);
  if (!data) return pending();
  if (!correlated(trusted, data)) return result('BLOCKED');
  // Jade tenant aliases can differ from the internal organization identifier.
  delete data.tenant_id;
  for (const key of [...selectors, 'handoff_request_id']) if (data[key] === '') delete data[key];
  return project(trusted, data);
}
