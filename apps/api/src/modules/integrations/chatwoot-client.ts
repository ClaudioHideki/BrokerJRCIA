import {railsAttributes} from './direct-source-policy.js';
import {clockAttributes} from './meta-api-inbox-clock.js';
import {humanReplyMediaFingerprint,humanReplyRecipientFingerprint} from './chatwoot-human-intent.js';
import {canonicalCampaignRecipient} from './chatwoot-campaign-authority.js';
import { z } from "zod";
import { ConversationAttributeDefinitionSchema,type AttendanceScope,type HumanTarget,type IntakeHandoffRequest } from '@jrc/contracts';
import {
  CONVERSATION_EFFECT_PROTOCOL, ConversationEffectContextSchema,
  ConversationEffectReceiptSchema, ConversationEffectRequestSchema,matchConversationEffectReceipt,
} from '../automations/conversation-effect-protocol.js';
import { createChatwootSafeFetch } from './chatwoot-safe-http.js';
import { createHistoryConsumer } from '../history-sync/consumer.js';
import { createLiveIngressConsumer, liveIngressLookup, type LiveIngressLookup } from './chatwoot-live-ingress.js';
import {
  MediaError,
  canonicalMediaMime,
  readMediaBytes,
  mediaKind,
  safeMediaName,
  validateMedia,
  validateVoiceNote,
  validateQrMedia,
  MAX_QR_MEDIA_BYTES,
  type BinaryMedia,
} from "@jrc/providers";

const integer = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const missingScopedReceipt = Symbol('missing scoped receipt');
const canonicalInteger = z.union([integer, z.string().regex(/^[1-9]\d{0,15}$/).transform(Number).pipe(integer)]);
type MirrorContactBinding = {contact_id:string; source_id:string; phone:string};
const snapshotContact = z.object({id:integer,phone_number:z.string()});
const emptySnapshotPage = z.object({meta:z.object({contact:snapshotContact}),payload:z.tuple([])});
const emptySnapshotDetail = z.object({
  id:integer,account_id:integer,inbox_id:integer,messages:z.array(z.object({id:canonicalInteger})).max(1),
  meta:z.object({sender:snapshotContact}),
  contact_inbox:z.object({id:integer,contact_id:integer,inbox_id:integer,source_id:z.string()}),
});
const catalogName=z.string().max(1000);
// Existing remote email is display metadata; authorization uses the account-scoped ID.
const catalogAgents=z.array(z.object({id:integer,name:catalogName,email:z.string().max(320)})).max(10000);
const effectIdentity = z.uuid().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
const effectCapabilities = z.strictObject({
  protocol: z.literal(CONVERSATION_EFFECT_PROTOCOL), account_id: integer, inbox_id: integer,
  control_revision_supported: z.boolean(),
  operations: z.array(z.enum(['tag', 'attribute', 'note', 'resolve'])).max(4),
  resources: z.array(z.strictObject({ id: integer, kind: z.enum(['LABEL', 'ATTRIBUTE']),
    name: z.string().min(1).max(120), key: z.string().min(1).max(100),
    revision: z.string().regex(/^[a-f0-9]{64}$/), definition: ConversationAttributeDefinitionSchema.nullable(),
  }).refine(resource => (resource.kind === 'ATTRIBUTE') === (resource.definition !== null))).max(2000),
}).refine(value => new Set(value.operations).size === value.operations.length)
  .refine(value => value.control_revision_supported || value.operations.length === 0 && value.resources.length === 0);
function parseEffect<T>(schema: z.ZodType<T>, value: unknown, mutation = false): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ChatwootError('CHATWOOT_INVALID_RESPONSE', !mutation, mutation);
  return result.data;
}
const workingHour=z.object({day_of_week:z.number().int().min(0).max(6),closed_all_day:z.boolean(),open_all_day:z.boolean().optional(),
  open_hour:z.number().int().min(0).max(23).nullable().optional(),open_minutes:z.number().int().min(0).max(59).nullable().optional(),
  close_hour:z.number().int().min(0).max(23).nullable().optional(),close_minutes:z.number().int().min(0).max(59).nullable().optional()});
function parseCatalog<T>(schema:z.ZodType<T>,value:unknown):T {
  const result=schema.safeParse(value);
  if(!result.success)throw new ChatwootError('CHATWOOT_INVALID_RESPONSE',true);
  return result.data;
}
const dashboardApp = z.object({ id: integer, title: z.string().max(1000),
  content: z.array(z.object({ type: z.string().max(100), url: z.string().max(4096) })).max(100) });
export type DashboardApp = z.infer<typeof dashboardApp>;
export type DashboardAppPayload = { dashboard_app: { title: string; content: { type: 'frame'; url: string }[] } };
const inbox = z.object({
  id: integer,
  name: z.string(),
  channel_type: z.string(),
  webhook_url: z.string().nullable().optional(),
  secret: z.string().optional(),
});
export type ChatwootInbox = z.infer<typeof inbox>;
const inboxResponse = inbox.extend({ account_id: canonicalInteger.optional() });

function readScopedInbox(value: unknown, accountId: number, inboxId: number | undefined, mutation: boolean): ChatwootInbox {
  const { account_id, ...remote } = parseEffect(inboxResponse, value, mutation);
  if ((account_id !== undefined && account_id !== accountId) || (inboxId !== undefined && remote.id !== inboxId))
    throw new ChatwootError('CHATWOOT_BINDING_MISMATCH', false, mutation);
  return remote;
}
const flowBot = z.object({ id: integer, name: z.string(), outgoing_url: z.string().nullable().optional(),
  secret: z.string().optional(), access_token: z.union([z.string(), z.object({ token: z.string() })]).optional(),
}).transform(({ access_token, ...bot }) => ({ ...bot, token: typeof access_token === 'string' ? access_token : access_token?.token }));
export class ChatwootError extends Error {
  readonly diagnostic: Readonly<{
    phase: 'TRANSPORT' | 'HTTP_STATUS' | 'RESPONSE_BODY' | 'UNKNOWN';
    method: 'GET' | 'POST' | 'PATCH' | null;
    httpStatus: number | null;
  }>;
  constructor(
    readonly code: string,
    readonly retrySafe = false,
    readonly uncertain = false,
    readonly httpStatus?: number,
    diagnostic?: unknown,
  ) {
    super(code);
    const value = typeof diagnostic === 'object' && diagnostic !== null
      ? diagnostic as Record<string, unknown> : {};
    const phase = value.phase;
    const method = value.method;
    const status = value.httpStatus ?? httpStatus;
    this.diagnostic = Object.freeze({
      phase: phase === 'TRANSPORT' || phase === 'HTTP_STATUS' || phase === 'RESPONSE_BODY' ? phase : 'UNKNOWN',
      method: method === 'GET' || method === 'POST' || method === 'PATCH' ? method : null,
      httpStatus: typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
    });
  }
}
type Options = {
  baseUrl: string;
  token: string;
  branefAttendanceView?: boolean;
  fetch?: typeof globalThis.fetch | undefined;
  timeoutMs?: number;
  allowLocal?: boolean | undefined;
  mediaOrigins?: readonly string[] | undefined;
};
const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
export interface ChatwootDeliveryReceipt {
  version:1;
  canonical_message_id:string;
  provider_message_id:string|null;
  state:'SENT'|'DELIVERED'|'READ'|'FAILED';
}
const deliveryReceiptSchema=z.object({version:z.literal(1),canonical_message_id:z.uuid(),
  provider_message_id:z.string().regex(/^[^\s\x00-\x1f\x7f]{1,512}$/u).nullable(),
  state:z.enum(['SENT','DELIVERED','READ','FAILED'])}).strict();

export class ChatwootClient {
  private readonly origin: string;
  private readonly fetch: typeof globalThis.fetch;
  /** Versioned, callback-free historical receiver. No fallback to live sends. */
  historySyncV2() { return createHistoryConsumer((method,path,body)=>this.request(method,path,body)); }
  liveIngress() { return createLiveIngressConsumer((method,path,body)=>this.request(method,path,body,false,!path.endsWith('/messages')),
    (code,uncertain=false)=>new ChatwootError(code,false,uncertain)); }

  /** An operator repairing a pre-dispatch failure requires the receiver's explicit negative answer. */
  async requireMissingLiveReceipt(accountId:number,inboxId:number,lookup:LiveIngressLookup):Promise<void>{
    const {broker_message_id,conversation_id:_,...body}=liveIngressLookup(lookup);
    const path=`/api/v1/accounts/${integer.parse(accountId)}/jrc_broker/inboxes/${integer.parse(inboxId)}/live-ingress/v1/receipts/${broker_message_id}`;
    const result=await this.request('POST',path,body,false,true,false,true);
    if(result!==missingScopedReceipt)throw new ChatwootError('CHATWOOT_RECEIPT_ABSENCE_UNPROVEN');
  }
  constructor(private readonly options: Options) {
    const url = new URL(options.baseUrl);
    const local =
      options.allowLocal &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      url.protocol === "http:";
    if (
      (!local && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      !options.token ||
      /[\r\n]/u.test(options.token)
    )
      throw new Error("INVALID_CHATWOOT_ORIGIN");
    this.origin = url.origin;
    this.fetch = options.fetch ?? (local ? globalThis.fetch : createChatwootSafeFetch({
      origin: this.origin, mediaOrigins: options.mediaOrigins,
    }));
  }
  private async request(
    method: "GET" | "POST" | "PATCH",
    path: string,
    body?: unknown,
    allowEmpty = false,
    readOnly = false,
    requireFullResponse = false,
    requireMissingReceipt = false,
  ): Promise<unknown> {
    const safe = method !== "POST" || readOnly;
    let response: Response;
    try {
      response = await this.fetch(this.origin + path, {
        method,
        redirect: "error",
        headers: {
          api_access_token: this.options.token,
          Accept: "application/json",
          ...(body instanceof FormData
            ? {}
            : { "Content-Type": "application/json" }),
        },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
        ...(body === undefined
          ? {}
          : { body: body instanceof FormData ? body : JSON.stringify(body) }),
      });
    } catch {
      throw new ChatwootError(
        safe ? "CHATWOOT_UNAVAILABLE" : "CHATWOOT_OUTCOME_UNKNOWN",
        safe,
        !safe,
        undefined,
        { phase: 'TRANSPORT', method },
      );
    }
    if(requireMissingReceipt&&response.status===404){
      try{
        if(!response.headers.has('content-range')&&response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()==='application/json'){
          const bytes=await readMediaBytes(response,1024);
          const declared=response.headers.get('content-length');
          if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==bytes.byteLength))throw new Error('partial receipt response');
          const parsed=z.strictObject({error:z.literal('JRC_LIVE_RECEIPT_NOT_FOUND')}).safeParse(JSON.parse(new TextDecoder().decode(bytes)));
          if(parsed.success)return missingScopedReceipt;
        }
      }catch{ /* A partial, oversized or malformed response cannot establish absence. */ }
      finally{try{await response.body?.cancel();}catch{ /* Reader may have closed. */ }}
      throw new ChatwootError('CHATWOOT_RECEIPT_ABSENCE_UNPROVEN');
    }
    if (!response.ok || (requireFullResponse && (response.status!==200||response.headers.has('content-range')))) {
      // Releasing an unread rejected body must not replace the observed status
      // with an arbitrary transport/stream error or change retry semantics.
      try { await response.body?.cancel(); } catch { /* preserve bounded HTTP evidence */ }
      const retrySafe =
        response.status === 429 || (safe && response.status >= 500);
      const uncertain =
        !safe && (response.status >= 500 || response.status === 408);
      throw new ChatwootError(
        uncertain ? "CHATWOOT_OUTCOME_UNKNOWN" : "CHATWOOT_REQUEST_REJECTED",
        retrySafe,
        uncertain,
        response.status,
        { phase: 'HTTP_STATUS', method, httpStatus: response.status },
      );
    }
    try {
      const reader = response.body?.getReader();
      if (!reader) { if (allowEmpty) return undefined; throw new Error(); }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 2_097_152) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(chunk.value);
      }
      if (allowEmpty && size === 0) return undefined;
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    } catch {
      throw new ChatwootError("CHATWOOT_INVALID_RESPONSE", safe, !safe, response.status,
        { phase: 'RESPONSE_BODY', method, httpStatus: response.status });
    }
  }
  private account(id: number) {
    return `/api/v1/accounts/${integer.parse(id)}`;
  }
  withRequestTimeout(timeoutMs: number): ChatwootClient {
    return new ChatwootClient({ ...this.options, fetch: this.fetch,
      timeoutMs: z.number().int().min(100).max(30_000).parse(timeoutMs) });
  }
  async historyImportCapability(accountId:number,input:{organizationId:string;integrationId:string;inboxId:number}) {
    const query=new URLSearchParams({organization_id:effectIdentity.parse(input.organizationId),integration_id:effectIdentity.parse(input.integrationId)});
    let raw:unknown;
    try{raw=await this.request('GET',`${this.account(accountId)}/jrc_history_import/inboxes/${integer.parse(input.inboxId)}?${query}`);}
    catch(error){if(error instanceof ChatwootError&&[404,405].includes(error.httpStatus??0))throw new ChatwootError('CHATWOOT_HISTORY_UNSUPPORTED');throw error;}
    const data=parseCatalog(z.strictObject({protocol:z.literal('jrc-history-import/1'),account_id:integer,inbox_id:integer,
      organization_id:effectIdentity,integration_id:effectIdentity,supports_text:z.literal(true),supports_silent_bootstrap:z.boolean().optional()}),raw);
    if(data.account_id!==accountId||data.inbox_id!==input.inboxId||data.organization_id!==input.organizationId||data.integration_id!==input.integrationId)
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return data;
  }
  async bootstrapHistoryConversation(accountId:number,input:{organizationId:string;integrationId:string;inboxId:number;
    brokerContactId:string;brokerConversationId:string;phone:string;name:string;occurredAt:number;observed?:true}) {
    const body=z.strictObject({organization_id:effectIdentity,integration_id:effectIdentity,broker_contact_id:effectIdentity,
      broker_conversation_id:effectIdentity,phone:z.string().regex(input.observed?/^(?:[1-9][0-9]{7,14}|bsuid_[0-9a-f]{64})$/:/^[1-9][0-9]{7,14}$/),name:z.string().min(1).max(160),
      occurred_at:z.number().int().nonnegative().safe()}).parse({organization_id:input.organizationId,integration_id:input.integrationId,
        broker_contact_id:input.brokerContactId,broker_conversation_id:input.brokerConversationId,phone:input.phone,name:input.name,occurred_at:input.occurredAt});
    let raw:unknown;
    try{raw=await this.request('POST',`${this.account(accountId)}/jrc_history_import/inboxes/${integer.parse(input.inboxId)}/bootstrap`,body);}
    catch(error){if(error instanceof ChatwootError&&(error.uncertain||error.retrySafe))throw new ChatwootError('CHATWOOT_HISTORY_UNAVAILABLE',true,false);throw error;}
    const data=parseCatalog(z.strictObject({protocol:z.literal('jrc-history-import/1'),account_id:integer,inbox_id:integer,
      organization_id:effectIdentity,integration_id:effectIdentity,contact_id:integer,source_id:z.string().min(1).max(256),
      conversation_id:integer,broker_contact_id:effectIdentity,broker_conversation_id:effectIdentity}),raw);
    if(data.account_id!==accountId||data.inbox_id!==input.inboxId||data.organization_id!==input.organizationId||data.integration_id!==input.integrationId||
      data.broker_contact_id!==input.brokerContactId||data.broker_conversation_id!==input.brokerConversationId)throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return data;
  }
  async importHistoryMessage(accountId:number,conversationId:number,input:{organizationId:string;integrationId:string;inboxId:number;
    brokerMessageId:string;text:string;incoming:boolean;occurredAt:number;status:'sent'|'delivered'|'read'|'failed';observed?:true}) {
    const body=z.strictObject({organization_id:effectIdentity,integration_id:effectIdentity,inbox_id:integer,broker_message_id:effectIdentity,
      observed:z.literal(true).optional(),content:z.string().min(1).max(4096),direction:z.enum(['incoming','outgoing']),occurred_at:z.number().int().nonnegative().safe(),
      status:z.enum(['sent','delivered','read','failed'])}).parse({organization_id:input.organizationId,integration_id:input.integrationId,
      ...(input.observed?{observed:true}:{}),inbox_id:input.inboxId,broker_message_id:input.brokerMessageId,content:input.text,direction:input.incoming?'incoming':'outgoing',occurred_at:input.occurredAt,status:input.status});
    let raw:unknown;
    try{raw=await this.request('POST',`${this.account(accountId)}/conversations/${integer.parse(conversationId)}/jrc_history_import`,body);}
    catch(error){
      // This endpoint is idempotent by immutable broker message identity + body.
      // Retrying it cannot send to WhatsApp or rerun central live-message callbacks.
      if(error instanceof ChatwootError&&(error.uncertain||error.retrySafe))throw new ChatwootError('CHATWOOT_HISTORY_UNAVAILABLE',true,false);
      throw error;
    }
    const data=parseCatalog(z.strictObject({protocol:z.literal('jrc-history-import/1'),id:integer,account_id:integer,inbox_id:integer,
      conversation_id:integer,organization_id:effectIdentity,integration_id:effectIdentity,broker_message_id:effectIdentity}),raw);
    if(data.account_id!==accountId||data.inbox_id!==input.inboxId||data.conversation_id!==conversationId||data.organization_id!==input.organizationId||
      data.integration_id!==input.integrationId||data.broker_message_id!==input.brokerMessageId)throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return data.id;
  }
  async flowEffectCapabilities(accountId: number, inboxId: number) {
    const data = parseEffect(effectCapabilities, await this.request('GET',
      `${this.account(accountId)}/jrc_flow_effects/capabilities?inbox_id=${integer.parse(inboxId)}`));
    if (data.account_id !== accountId || data.inbox_id !== inboxId) throw new ChatwootError('CHATWOOT_BINDING_MISMATCH', true);
    return data;
  }
  async flowDomainCapabilities(accountId:number,inboxId:number,scope:{organizationId:string;integrationId:string;intakeProtocol?:'1'|'2'}){
    const query=new URLSearchParams({inbox_id:String(integer.parse(inboxId)),organization_id:effectIdentity.parse(scope.organizationId),integration_id:effectIdentity.parse(scope.integrationId),intake_protocol:scope.intakeProtocol??'1'});
    const data=parseEffect(z.strictObject({protocol:z.literal('jrc-domain-commands/1'),account_id:integer,inbox_id:integer,
      organization_id:effectIdentity,integration_id:effectIdentity,commands:z.array(z.enum(['create_lead','create_task','create_meeting','service_desk_intake','service_desk_status','service_desk_handoff'])).max(6),
      owners:z.array(z.strictObject({id:integer,name:z.string().min(1).max(160)})).max(200)})
      .refine(value=>new Set(value.commands).size===value.commands.length&&new Set(value.owners.map(owner=>owner.id)).size===value.owners.length),
      await this.request('GET',`${this.account(accountId)}/jrc_domain_commands/capabilities?${query}`));
    if(data.account_id!==accountId||data.inbox_id!==inboxId||data.organization_id!==scope.organizationId||data.integration_id!==scope.integrationId)
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return data;
  }
  async flowEffectContext(accountId: number, inboxId: number, conversationId: number) {
    integer.parse(inboxId);
    const data = parseEffect(ConversationEffectContextSchema, await this.request('GET',
      `${this.account(accountId)}/conversations/${integer.parse(conversationId)}/jrc_flow_effects/context`));
    if (data.account_id !== accountId || data.inbox_id !== inboxId || data.conversation_id !== conversationId) {
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH', true);
    }
    return data;
  }
  async applyFlowEffect(accountId: number, conversationId: number, raw: unknown) {
    const input = ConversationEffectRequestSchema.parse(raw);
    const data = parseEffect(ConversationEffectReceiptSchema, await this.request('POST',
      `${this.account(accountId)}/conversations/${integer.parse(conversationId)}/${input.operation==='domain'?'jrc_domain_commands':'jrc_flow_effects'}`, input), true);
    if (data.account_id !== accountId || data.inbox_id !== Number(input.inbox_id) || data.conversation_id !== conversationId ||
        data.organization_id !== input.organization_id || data.operation_id !== input.operation_id) {
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH', false, true);
    }
    return data;
  }
  async flowEffectReceipt(accountId: number, conversationId: number,
    input: { organizationId: string; operationId: string; dispatchProof: string; domainScope?:{integrationId:string;inboxId:number} }) {
    const query = new URLSearchParams({ organization_id: effectIdentity.parse(input.organizationId),
      dispatch_proof: effectIdentity.parse(input.dispatchProof) });
    if(input.domainScope){query.set('integration_id',effectIdentity.parse(input.domainScope.integrationId));query.set('inbox_id',String(integer.parse(input.domainScope.inboxId)));}
    const data = parseEffect(ConversationEffectReceiptSchema, await this.request('GET',
      `${this.account(accountId)}/conversations/${integer.parse(conversationId)}/${input.domainScope?'jrc_domain_commands':'jrc_flow_effects'}/${effectIdentity.parse(input.operationId)}?${query}`));
    if (data.account_id !== accountId || data.conversation_id !== conversationId ||
        data.organization_id !== input.organizationId || data.operation_id !== input.operationId ||
        input.domainScope&&(data.operation!=='domain'||data.inbox_id!==input.domainScope.inboxId)) {
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH', true);
    }
    return data;
  }
  async verifyAccount(accountId: number): Promise<void> {
    const profile = record(await this.request("GET", "/api/v1/profile"));
    const accounts = z
      .array(z.object({ id: integer, role: z.string() }))
      .parse(profile.accounts);
    if (
      !accounts.some(
        (value) => value.id === accountId && value.role === "administrator",
      )
    )
      throw new ChatwootError("CHATWOOT_ACCOUNT_ACCESS_REQUIRED");
  }
  /** Author of messages created through this user token, verified in the exact account. */
  async centralSender(accountId: number): Promise<number> {
    const profile = record(await this.request('GET', '/api/v1/profile'));
    const accounts = z.array(z.object({ id: integer, role: z.string() })).max(10000).parse(profile.accounts);
    if (!accounts.some(account => account.id === accountId && account.role === 'administrator'))
      throw new ChatwootError('CHATWOOT_ACCOUNT_ACCESS_REQUIRED');
    return integer.parse(profile.id);
  }
  async listInboxes(accountId: number): Promise<ChatwootInbox[]> {
    const data = record(
      await this.request("GET", this.account(accountId) + "/inboxes"),
    );
    return z.array(z.unknown()).max(10000).parse(data.payload).map(value => readScopedInbox(value, accountId, undefined, false));
  }
  async listDashboardApps(accountId: number): Promise<DashboardApp[]> {
    return z.array(dashboardApp).max(1000).parse(await this.request('GET', this.account(accountId) + '/dashboard_apps'));
  }
  async listFlowBots(accountId: number) {
    return z.array(flowBot).max(1000).parse(await this.request('GET', this.account(accountId) + '/agent_bots'));
  }
  async createFlowBot(accountId: number, name: string, outgoingUrl: string) {
    return flowBot.parse(await this.request('POST', this.account(accountId) + '/agent_bots',
      { name, description: 'Automação JRC Broker', outgoing_url: outgoingUrl, bot_type: 'webhook' }));
  }
  async inboxFlowBot(accountId: number, inboxId: number) {
    // Stock agent_bot.json.jbuilder returns {} when the inbox has no bot.
    // Only that exact empty envelope means absence; malformed bot data stays invalid.
    return parseCatalog(z.union([
      z.object({}).strict().transform(()=>null),
      z.object({agent_bot:flowBot.nullable()}).transform(data=>data.agent_bot),
    ]),
      await this.request('GET', this.account(accountId) + `/inboxes/${integer.parse(inboxId)}/agent_bot`));
  }
  async setInboxFlowBot(accountId: number, inboxId: number, botId: number | null) {
    await this.request('POST', this.account(accountId) + `/inboxes/${integer.parse(inboxId)}/set_agent_bot`,
      { agent_bot: botId === null ? null : integer.parse(botId) }, true);
  }
  async flowConversation(accountId: number, conversationId: number) {
    return z.object({ id: integer, account_id: integer, inbox_id: integer, status: z.string(),
      meta: z.object({ assignee: z.object({ id: integer, type: z.string().optional() }).nullable().optional(),
        sender: z.object({ id: integer, name: z.string().nullish() }) }),
    }).parse(await this.request('GET', this.account(accountId) + `/conversations/${integer.parse(conversationId)}`));
  }
  async sendFlowMessage(accountId: number, conversationId: number, text: string, deliveryId: string) {
    return integer.parse(record(await this.request('POST', this.account(accountId) + `/conversations/${integer.parse(conversationId)}/messages`,
      { content: text, message_type: 'outgoing', private: false, content_attributes: { jrc_flow_delivery_id: deliveryId } })).id);
  }
  async assignAttendanceConversation(accountId:number,conversationId:number,target:{teamId:number|null;agentId:number|null}) {
    const chosen=z.object({teamId:integer.nullable(),agentId:integer.nullable()}).strict()
      .refine(value=>(value.teamId===null)!==(value.agentId===null)).parse(target);
    // Stock Chatwoot checks the presence of assignee_id before team_id. Do not send null.
    await this.request('POST',this.account(accountId)+`/conversations/${integer.parse(conversationId)}/assignments`,
      chosen.teamId!==null?{team_id:chosen.teamId}:{assignee_id:chosen.agentId});
  }
  async handoffFlowConversation(accountId: number, conversationId: number) {
    await this.request('POST', this.account(accountId) + `/conversations/${integer.parse(conversationId)}/toggle_status`, { status: 'open' });
  }
  async handoffIntakeConversation(accountId:number,conversationId:number,input:{scope:AttendanceScope;operationId:string;dispatchProof:string;
    target:HumanTarget;intake:IntakeHandoffRequest;authorize:()=>Promise<unknown>}){
    const capabilities=await this.flowDomainCapabilities(accountId,input.scope.inboxId,
      {organizationId:input.scope.organizationId,integrationId:input.scope.integrationId,intakeProtocol:'2'});
    if(!capabilities.commands.includes('service_desk_handoff'))throw new ChatwootError('CHATWOOT_INTAKE_HANDOFF_UNAVAILABLE');
    const context=await this.flowEffectContext(accountId,input.scope.inboxId,conversationId);
    if(context.status!=='pending'||context.assignee_id!==null||context.team_id!==null)throw new ChatwootError('CHATWOOT_HANDOFF_CONTROL_CHANGED');
    const request=ConversationEffectRequestSchema.parse({organization_id:input.scope.organizationId,operation_id:input.operationId,
      dispatch_proof:input.dispatchProof,inbox_id:String(input.scope.inboxId),remote_contact_id:String(context.remote_contact_id),
      expected_control_revision:String(context.control_revision),operation:'domain',integration_id:input.scope.integrationId,
      value_json:JSON.stringify({...input.intake,command:'service_desk_handoff',phase:'handoff',
        target:{team_id:input.target.teamId,agent_id:input.target.agentId}})});
    await input.authorize();
    const receipt=await this.applyFlowEffect(accountId,conversationId,request);
    if(!matchConversationEffectReceipt(receipt,{context,request}).matched)throw new ChatwootError('CHATWOOT_INVALID_RESPONSE',false,true);
    return receipt;
  }
  async createDashboardApp(accountId: number, input: DashboardAppPayload): Promise<DashboardApp> {
    return dashboardApp.parse(await this.request('POST', this.account(accountId) + '/dashboard_apps', input));
  }
  async nativeGreeting(accountId: number, inboxId: number): Promise<string | undefined> {
    const policy = z.object({
      id: integer,
      channel_type: z.string(),
      greeting_enabled: z.boolean().optional(),
      greeting_message: z.string().nullable().optional(),
    }).parse(await this.request('GET', this.account(accountId) + `/inboxes/${integer.parse(inboxId)}`));
    if (policy.id !== inboxId || policy.channel_type !== 'Channel::Api')
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return policy.greeting_enabled ? policy.greeting_message ?? undefined : undefined;
  }

  async getInbox(accountId: number, inboxId: number): Promise<ChatwootInbox> {
    return readScopedInbox(
      await this.request(
        "GET",
        this.account(accountId) + `/inboxes/${integer.parse(inboxId)}`,
      ),
      accountId, inboxId, false,
    );
  }
  async createInbox(
    accountId: number,
    name: string,
    webhookUrl: string,
  ): Promise<ChatwootInbox> {
    return readScopedInbox(
      await this.request("POST", this.account(accountId) + "/inboxes", {
        name,
        greeting_enabled: false,
        enable_auto_assignment: false,
        channel: { type: "api", webhook_url: webhookUrl },
      }),
      accountId, undefined, true,
    );
  }
  async configureInbox(
    accountId: number,
    inboxId: number,
    webhookUrl: string,
  ): Promise<ChatwootInbox> {
    return readScopedInbox(
      await this.request(
        "PATCH",
        this.account(accountId) + `/inboxes/${integer.parse(inboxId)}`,
        { channel: { webhook_url: webhookUrl } },
      ),
      accountId, inboxId, true,
    );
  }
  async assignAgents(
    accountId: number,
    inboxId: number,
    userIds: number[],
  ): Promise<void> {
    await this.request("POST", this.account(accountId) + "/inbox_members", {
      inbox_id: integer.parse(inboxId),
      user_ids: z.array(integer).max(100).parse(userIds),
    });
  }
  async replaceAgents(accountId: number, inboxId: number, userIds: number[]): Promise<void> {
    await this.request('PATCH', this.account(accountId) + '/inbox_members', {
      inbox_id: integer.parse(inboxId),
      user_ids: z.array(integer).max(100).parse(userIds),
    });
  }
  async agents(accountId: number) {
    return parseCatalog(catalogAgents, await this.request("GET", this.account(accountId) + "/agents"));
  }
  async teams(accountId:number) {
    const teams=parseCatalog(z.array(z.object({id:integer,name:catalogName,account_id:integer,allow_auto_assign:z.boolean().optional()})).max(10000),
      await this.request('GET',this.account(accountId)+'/teams'));
    if(teams.some(team=>team.account_id!==accountId))throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return teams;
  }
  async teamAgents(accountId:number,teamId:number) {
    return parseCatalog(z.array(z.object({id:integer,name:catalogName})).max(10000),
      await this.request('GET',this.account(accountId)+`/teams/${integer.parse(teamId)}/team_members`));
  }
  async labels(accountId:number) {
    return parseCatalog(z.array(z.object({id:integer,title:catalogName})).max(10000),
      record(await this.request('GET',this.account(accountId)+'/labels')).payload);
  }
  async attributeDefinitions(accountId:number) {
    return parseCatalog(z.array(z.object({id:integer,attribute_key:catalogName,attribute_display_name:catalogName,
      attribute_display_type:z.string().max(100),attribute_model:z.string().max(100),attribute_values:z.array(catalogName).max(1000).nullable().optional()})).max(10000),
      await this.request('GET',this.account(accountId)+'/custom_attribute_definitions'));
  }
  async attendanceInbox(accountId:number,inboxId:number) {
    return parseCatalog(z.object({id:integer,name:catalogName,channel_type:z.string().max(100),
      greeting_enabled:z.boolean().optional(),enable_auto_assignment:z.boolean().optional(),working_hours_enabled:z.boolean().optional(),
      timezone:z.string().max(200).nullable().optional(),working_hours:z.array(workingHour).max(7).optional()}),
      await this.request('GET',this.account(accountId)+`/inboxes/${integer.parse(inboxId)}`));
  }
  async inboxAgents(accountId: number, inboxId: number) {
    const result = record(
      await this.request(
        "GET",
        this.account(accountId) + `/inbox_members/${integer.parse(inboxId)}`,
      ),
    );
    return parseCatalog(catalogAgents, result.payload);
  }
  async createAccount(name: string, organizationId: string): Promise<number> {
    const result = record(
      await this.request("POST", "/platform/api/v1/accounts", {
        name,
        locale: "pt_BR",
        custom_attributes: { jrc_organization_id: organizationId },
      }),
    );
    return integer.parse(result.id);
  }
  async platformAccount(accountId: number) {
    return z
      .object({
        id: integer,
        custom_attributes: z.record(z.string(), z.unknown()).default({}),
      })
      .parse(
        await this.request(
          "GET",
          `/platform/api/v1/accounts/${integer.parse(accountId)}`,
        ),
      );
  }
  async platformUser(userId: number) {
    return z
      .object({
        id: integer,
        email: z.email(),
        access_token: z.string().min(1),
      })
      .parse(
        await this.request(
          "GET",
          `/platform/api/v1/users/${integer.parse(userId)}`,
        ),
      );
  }
  async platformAccountUsers(accountId: number) {
    return z
      .array(
        z.object({ user_id: integer, role: z.union([z.string(), z.number()]) }),
      )
      .parse(
        await this.request(
          "GET",
          `/platform/api/v1/accounts/${integer.parse(accountId)}/account_users`,
        ),
      );
  }
  async createUser(input: {
    name: string;
    email: string;
    password: string;
    organizationId: string;
  }): Promise<{ id: number; token: string }> {
    const result = record(
      await this.request("POST", "/platform/api/v1/users", {
        name: input.name,
        email: input.email,
        password: input.password,
        custom_attributes: { jrc_organization_id: input.organizationId },
      }),
    );
    return {
      id: integer.parse(result.id),
      token: z.string().min(1).parse(result.access_token),
    };
  }
  async addAccountUser(
    accountId: number,
    userId: number,
    role: "administrator" | "agent",
  ): Promise<void> {
    await this.request(
      "POST",
      `/platform/api/v1/accounts/${integer.parse(accountId)}/account_users`,
      { user_id: integer.parse(userId), role },
    );
  }
  async findGroupContact(accountId:number,identifier:string,scopeKey:string):Promise<number|undefined>{
    if(!/^[a-f0-9]{64}$/u.test(scopeKey)||identifier!==`jrc-group-${scopeKey}`)throw new ChatwootError('CHATWOOT_GROUP_CONTACT_MISMATCH');
    const data=record(await this.request('GET',this.account(accountId)+'/contacts/search?q='+encodeURIComponent(identifier)));
    const matches=z.array(z.object({id:integer,identifier:z.string().nullable().optional(),phone_number:z.string().nullable().optional(),email:z.string().nullable().optional(),additional_attributes:z.record(z.string(),z.unknown()).optional()})).max(200).parse(data.payload);
    const exact=matches.filter(contact=>contact.identifier===identifier);
    if(exact.length>1)throw new ChatwootError('CHATWOOT_CONTACT_AMBIGUOUS');
    const contact=exact[0];if(!contact)return;
    if(contact.phone_number||contact.email||contact.additional_attributes?.jrc_broker_recipient_kind!=='GROUP'||contact.additional_attributes?.jrc_broker_group_scope!==scopeKey)throw new ChatwootError('CHATWOOT_GROUP_CONTACT_MISMATCH');
    return contact.id;
  }
  async createGroupContact(accountId:number,input:{name:string;identifier:string;additional_attributes:{jrc_broker_recipient_kind:'GROUP';jrc_broker_group_scope:string}}):Promise<number>{
    const group=z.strictObject({name:z.string().min(1).max(264),identifier:z.string().regex(/^jrc-group-[a-f0-9]{64}$/u),additional_attributes:z.strictObject({jrc_broker_recipient_kind:z.literal('GROUP'),jrc_broker_group_scope:z.string().regex(/^[a-f0-9]{64}$/u)})}).parse(input);
    if(group.identifier!==`jrc-group-${group.additional_attributes.jrc_broker_group_scope}`)throw new ChatwootError('CHATWOOT_GROUP_CONTACT_MISMATCH');
    // No inbox_id here: the next durable stage creates the explicit source ID.
    const data=record(await this.request('POST',this.account(accountId)+'/contacts',group));
    const id=integer.safeParse(record(record(data.payload).contact).id);
    if(!id.success)throw new ChatwootError('CHATWOOT_INVALID_RESPONSE',false,true);
    return id.data;
  }
  async findContact(
    accountId: number,
    phone: string,
  ): Promise<number | undefined> {
    const data = record(
      await this.request(
        "GET",
        this.account(accountId) +
          "/contacts/search?q=" +
          encodeURIComponent("+" + phone),
      ),
    );
    const matches = z
      .array(
        z.object({
          id: integer,
          phone_number: z.string().nullable().optional(),
        }),
      )
      .parse(data.payload);
    const exact = matches.filter(
      (contact) => contact.phone_number?.replace(/\D/gu, "") === phone,
    );
    if (exact.length > 1) throw new ChatwootError("CHATWOOT_CONTACT_AMBIGUOUS");
    return exact[0]?.id;
  }
  async createContact(
    accountId: number,
    input: { inboxId: number; phone: string; name: string; identifier: string },
  ): Promise<number> {
    const data = record(
      await this.request("POST", this.account(accountId) + "/contacts", {
        inbox_id: input.inboxId,
        name: input.name,
        phone_number: "+" + input.phone,
        identifier: input.identifier,
      }),
    );
    return integer.parse(record(record(data.payload).contact).id);
  }
  async linkContactInbox(
    accountId: number,
    contactId: number,
    inboxId: number,
    sourceId: string,
  ): Promise<string> {
    const data = record(
      await this.request(
        "POST",
        this.account(accountId) +
          `/contacts/${integer.parse(contactId)}/contact_inboxes`,
        { inbox_id: integer.parse(inboxId), source_id: sourceId },
      ),
    );
    return z.string().min(1).parse(data.source_id);
  }
  async createConversation(
    accountId: number,
    input: { inboxId: number; contactId: number; sourceId: string; status?: 'open' | 'pending' },
  ): Promise<number> {
    const data = record(
      await this.request("POST", this.account(accountId) + "/conversations", {
        inbox_id: input.inboxId,
        contact_id: input.contactId,
        source_id: input.sourceId,
        status: input.status ?? "open",
      }),
    );
    return integer.parse(data.id);
  }
  async contact(accountId: number, contactId: number) {
    const result = record(
      await this.request(
        "GET",
        this.account(accountId) + `/contacts/${integer.parse(contactId)}`,
      ),
    );
    return z
      .object({
        id: integer,
        phone_number: z.string().nullable(),
        contact_inboxes: z
          .array(
            z.object({
              source_id: z.string(),
              inbox: z.object({ id: integer }),
            }),
          )
          .default([]),
      })
      .parse(result.payload);
  }
  private attendancePath(accountId:number,conversationId:number,inboxId?:number) {
    // The current episode needs live status and ownership, not a GLPI history refresh.
    const compact=this.options.branefAttendanceView===true&&accountId===3&&(inboxId===undefined||inboxId===13);
    return this.account(accountId)+`/conversations/${integer.parse(conversationId)}`+(compact?'?jrc_view=attendance':'');
  }
  async attendanceProtocol(accountId:number,inboxId:number,conversationId:number,contactId:number):Promise<string> {
    const value=parseCatalog(z.object({id:integer,account_id:integer,inbox_id:integer,status:z.enum(['pending','open']),
      meta:z.object({sender:z.object({id:integer})}),
      branef_resolution:z.object({enabled:z.literal(true),protocol:z.string().max(100),state:z.literal('open')})}),
      await this.request('GET',this.attendancePath(accountId,conversationId,inboxId)));
    if(value.id!==conversationId||value.account_id!==accountId||value.inbox_id!==inboxId||value.meta.sender.id!==contactId||
      !new RegExp(`^JRC-${conversationId}-[1-9][0-9]*$`).test(value.branef_resolution.protocol))
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return value.branef_resolution.protocol;
  }
  async attendanceConversation(accountId:number,conversationId:number) {
    const result=parseCatalog(z.object({id:integer,account_id:integer,inbox_id:integer,status:z.enum(['pending','open','resolved','snoozed']),
      branef_resolution:z.object({enabled:z.boolean().optional(),menu_reentry:z.boolean().optional()}).nullish(),
      updated_at:z.number().finite().nonnegative().optional(),
      // GET show omits assignee/team when no assignment exists. Normalize only
      // those documented omissions; retain the remote control clock unchanged.
      meta:z.object({sender:z.object({id:integer}),assignee:z.object({id:integer,type:z.string().optional()}).nullable().default(null),
        assignee_type:z.enum(['User','AgentBot']).nullable().optional(),team:z.object({id:integer}).nullable().default(null)})}),
    await this.request('GET',this.attendancePath(accountId,conversationId)));
    if(result.id!==conversationId||result.account_id!==accountId)throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return result;
  }
  async clearAttendanceAssignment(accountId:number,conversationId:number,kind:'AGENT'|'TEAM') {
    // Stock Chatwoot chooses assignee_id before team_id. Never combine these fields.
    await this.request('POST',this.account(accountId)+`/conversations/${integer.parse(conversationId)}/assignments`,
      kind==='AGENT'?{assignee_id:null}:{team_id:null});
  }
  async pendingAttendanceConversation(accountId:number,conversationId:number,restartUra=false) {
    await this.request('POST',this.account(accountId)+`/conversations/${integer.parse(conversationId)}/toggle_status`,
      {status:'pending',...(restartUra?{jrc_restart_ura:true}:{})});
  }
  async conversation(accountId: number, conversationId: number, reviewedInboxId?: number) {
    return z
      .object({
        id: integer,
        account_id: integer,
        inbox_id: integer,
        contact_inbox: z.object({id:integer,contact_id:integer,inbox_id:integer,source_id:z.string().min(1).max(255)}).nullable().optional(),
        meta: z.object({
          sender: z.object({
            id: integer,
            phone_number: z.string().nullable(),
            name: z.string().nullish(),
          }),
        }),
      })
      .parse(
        await this.request(
          "GET",
          reviewedInboxId === undefined
            ? this.account(accountId) + `/conversations/${integer.parse(conversationId)}`
            : this.attendancePath(accountId, conversationId, reviewedInboxId),
        ),
      );
  }
  async findBrokerMessage(
    accountId: number,
    conversationId: number,
    brokerMessageId: string,
    remoteId?: number,
  ): Promise<number | undefined> {
    const query = remoteId
      ? `?after=${integer.max(Number.MAX_SAFE_INTEGER - 1).parse(remoteId)}&before=${remoteId + 1}`
      : "";
    const data = record(
      await this.request(
        "GET",
        this.account(accountId) +
          `/conversations/${integer.parse(conversationId)}/messages` +
          query,
      ),
    );
    const messages = z
      .array(
        z.object({
          id: integer,
          content_attributes: z.record(z.string(), z.unknown()).default({}),
        }),
      )
      .max(1000)
      .parse(data.payload);
    const matches = messages.filter(
      (m) =>
        m.content_attributes.jrc_broker_message_id === brokerMessageId &&
        (!remoteId || m.id === remoteId),
    );
    if (matches.length > 1)
      throw new ChatwootError("CHATWOOT_MESSAGE_AMBIGUOUS");
    return matches[0]?.id;
  }
  // The native receiver has no precondition tying this observation to its next write.
  // A provider-only legacy insert can commit after the final GET; never return eligibility here.
  private async diagnoseEmptyMirrorHistory(accountId:number,inboxId:number,conversationId:number,
    binding:MirrorContactBinding,firstPage:unknown):Promise<never>{
    const path=this.account(accountId)+`/conversations/${integer.parse(conversationId)}`;
    const matches=(contact:z.infer<typeof snapshotContact>)=>
      String(contact.id)===binding.contact_id && contact.phone_number.replace(/\D/g,'')===binding.phone;
    const verifyPage=(raw:unknown)=>{
      const page=parseCatalog(emptySnapshotPage,raw);
      if(!matches(page.meta.contact))throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    };
    verifyPage(firstPage);
    const detail=parseCatalog(emptySnapshotDetail,await this.request('GET',path,undefined,false,true,true));
    if(detail.account_id!==accountId || detail.inbox_id!==inboxId || detail.id!==conversationId ||
      !matches(detail.meta.sender) || String(detail.contact_inbox.contact_id)!==binding.contact_id ||
      detail.contact_inbox.inbox_id!==inboxId || detail.contact_inbox.source_id!==binding.source_id){
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    }
    if(detail.messages.length)throw new ChatwootError('CHATWOOT_REVIEW_HISTORY_INCOMPLETE');
    verifyPage(await this.request('GET',path+'/messages',undefined,false,true,true));
    throw new ChatwootError('CHATWOOT_REVIEW_EMPTY_SNAPSHOT_ONLY');
  }
  /** Read-only operator preflight. LAB2 orders pages chronologically, including late historical inserts. */
  async reviewMirrorHistory(accountId:number,inboxId:number,conversationId:number,brokerId:string,providerId:string,org:string,
    emptyDiagnosticBinding?:MirrorContactBinding){
    const path=this.account(accountId)+`/conversations/${integer.parse(conversationId)}/messages`;
    const schema=z.object({payload:z.array(z.object({id:canonicalInteger.refine(n=>n<Number.MAX_SAFE_INTEGER),inbox_id:canonicalInteger,conversation_id:canonicalInteger,
      created_at:z.number().int().nonnegative(),source_id:z.string().nullable(),content_attributes:z.record(z.string(),z.unknown())})).max(20)});
    const read=async(query:string,firstPage=false)=>{
      const raw=await this.request('GET',path+query,undefined,false,true,true);
      const {payload}=parseCatalog(schema,raw);
      if(firstPage && !payload.length && emptyDiagnosticBinding){
        return this.diagnoseEmptyMirrorHistory(accountId,inboxId,conversationId,emptyDiagnosticBinding,raw);
      }
      if(payload.some(m=>m.inbox_id!==inboxId||m.conversation_id!==conversationId))throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
      return payload;
    };
    const seen=new Set<number>();
    let cursor:number|undefined, oldest=Infinity, latest:number|undefined;
    for(let page=0;page<100;page++){
      const rows=await read(cursor===undefined?'':`?before=${cursor}`,cursor===undefined);
      if(!rows.length){
        // An invalid/disappearing anchor also gives an empty page. Confirm it by an exact ID-range read.
        if(cursor===undefined)throw new ChatwootError('CHATWOOT_REVIEW_HISTORY_INCOMPLETE');
        const anchor=await read(`?after=${cursor}&before=${cursor+1}`);
        const head=await read('');
        if(anchor.length!==1||anchor[0]?.id!==cursor||head.at(-1)?.id!==latest)throw new ChatwootError('CHATWOOT_REVIEW_HISTORY_INCOMPLETE');
        return;
      }
      latest??=rows.at(-1)!.id;
      let previous=-1;
      for(const row of rows){
        if(seen.has(row.id)||row.created_at<previous||row.created_at>oldest)throw new ChatwootError('CHATWOOT_REVIEW_HISTORY_INCOMPLETE');
        seen.add(row.id);
        previous=row.created_at;
        const marker=row.content_attributes.jrc_broker_message_id;
        if((typeof marker==='string'&&marker.toLowerCase()===brokerId.toLowerCase())||
          row.content_attributes.jrc_broker_provider_message_id===providerId||row.source_id===providerId||
          row.source_id===brokerId||row.source_id===`jrc-history:${org}:${brokerId}`||
          (row.source_id?.startsWith(`jrc-history-v2:${org}:`)&&row.source_id.endsWith(':'+brokerId)))
          throw new ChatwootError('CHATWOOT_REVIEW_REMOTE_MESSAGE_EXISTS');
      }
      cursor=rows[0]!.id;
      oldest=rows[0]!.created_at;
    }
    throw new ChatwootError('CHATWOOT_REVIEW_HISTORY_INCOMPLETE');
  }
  /** Chatwoot exposes a bounded message list, not a GET for an individual message. */
  async canonicalMessage(accountId:number,inboxId:number,conversationId:number,messageId:number,decodeRailsAttributes=false) {
    const messages=await this.centralMessages(accountId,inboxId,conversationId,messageId,decodeRailsAttributes);
    const matches=messages.filter(message=>message.id===messageId);
    if(matches.length!==1)throw new ChatwootError('CHATWOOT_MESSAGE_NOT_PROVEN',true);
    return matches[0]!;
  }
  async centralMessages(accountId:number,inboxId:number,conversationId:number,beforeId?:number,decodeRailsAttributes=false) {
    integer.parse(inboxId);
    // The chronological LAB2 finder requires an existing anchor for before-only
    // pagination. An exact inclusive/exclusive ID range also works in stock
    // Chatwoot 3.x/4.x and never substitutes a neighbouring message as proof.
    const query=beforeId===undefined?'':`?after=${integer.max(Number.MAX_SAFE_INTEGER-1).parse(beforeId)}&before=${beforeId+1}`;
    const data=record(await this.request('GET',this.account(accountId)+`/conversations/${integer.parse(conversationId)}/messages${query}`));
    const attributes=decodeRailsAttributes?railsAttributes:z.record(z.string(),z.unknown());
    const schema=z.object({id:canonicalInteger,account_id:canonicalInteger.optional(),inbox_id:canonicalInteger,conversation_id:canonicalInteger,
      message_type:z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(3),z.enum(['incoming','outgoing','activity','template'])]),
      additional_attributes:attributes.optional(),private:z.boolean(),content:z.string().nullable(),content_type:z.string().optional(),source_id:z.unknown().optional(),attachments:z.array(z.unknown()).max(100).optional(),
      content_attributes:attributes.default({}),status:z.enum(['sent','delivered','read','failed']).optional(),
      sender:z.object({id:canonicalInteger,type:z.string().optional()}).nullable().optional(),created_at:z.number().finite().nonnegative()});
    const messages=parseCatalog(z.array(schema).max(100),data.payload);
    if(messages.some(message=>message.account_id!==undefined&&message.account_id!==accountId||message.inbox_id!==inboxId||message.conversation_id!==conversationId))
      throw new ChatwootError('CHATWOOT_BINDING_MISMATCH');
    return messages.map(message=>({...message,message_type:typeof message.message_type==='number'?['incoming','outgoing','activity','template'][message.message_type]!:message.message_type}));
  }
  async sendMessage(
    accountId: number,
    conversationId: number,
    input: { text: string; incoming: boolean; brokerMessageId: string; dispatchProof?: string; messageOrigin?:'EXTERNAL_OBSERVED'; delayedMirror?:boolean; metaReceivedAt?:number },
  ): Promise<number> {
    const data = record(
      await this.request(
        "POST",
        this.account(accountId) +
          `/conversations/${integer.parse(conversationId)}/messages`,
        {
          content: input.text,
          message_type: input.incoming ? "incoming" : "outgoing",
          private: false,
          content_attributes: { jrc_broker_message_id: input.brokerMessageId,
            ...clockAttributes(input),
            ...(input.incoming&&input.delayedMirror?{jrc_broker_historical:true}:{}),
            ...(input.messageOrigin==='EXTERNAL_OBSERVED'?{jrc_broker_message_origin:input.messageOrigin}:{}),
            ...(input.dispatchProof ? {jrc_broker_dispatch_proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(input.dispatchProof)} : {}) },
        },
      ),
    );
    return integer.parse(data.id);
  }
  async sendMedia(
    accountId: number,
    conversationId: number,
    file: BinaryMedia,
    input: { incoming: boolean; brokerMessageId: string; messageOrigin?:'EXTERNAL_OBSERVED'; dispatchProof?:string;
      /** Internal mirror presentation, separate from the provider caption limit. */
      presentationText?:string; qr?:boolean; delayedMirror?:boolean; voice?:boolean; metaReceivedAt?:number },
  ): Promise<number> {
    (input.qr ? validateQrMedia : validateMedia)(file);
    if (input.voice) {
      if (input.incoming || input.qr || input.presentationText || input.delayedMirror)
        throw new MediaError('VOICE_NOTE_REQUIRES_OUTGOING_AUDIO');
      validateVoiceNote(file);
    }
    if(input.presentationText!==undefined&&!z.string().min(1).max(4096).safeParse(input.presentationText).success)
      throw new ChatwootError('CHATWOOT_MEDIA_PRESENTATION_INVALID');
    const form = new FormData();
    form.set("content", input.presentationText ?? file.caption ?? "");
    if (input.voice) form.set('is_voice_message', 'true');
    form.set("message_type", input.incoming ? "incoming" : "outgoing");
    form.set("private", "false");
    form.set(
      "content_attributes",
      JSON.stringify({ jrc_broker_message_id: input.brokerMessageId,
        ...clockAttributes(input),
        ...(input.incoming&&input.delayedMirror?{jrc_broker_historical:true}:{}),
        ...(input.dispatchProof?{jrc_broker_dispatch_proof:z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(input.dispatchProof)}:{}),
        ...(input.messageOrigin==='EXTERNAL_OBSERVED'?{jrc_broker_message_origin:input.messageOrigin}:{}) }),
    );
    form.append(
      "attachments[]",
      new Blob([new Uint8Array(file.bytes)], { type: file.mimeType }),
      safeMediaName(file.fileName),
    );
    return integer.parse(
      record(
        await this.request(
          "POST",
          this.account(accountId) +
            `/conversations/${integer.parse(conversationId)}/messages`,
          form,
        ),
      ).id,
    );
  }
  async downloadAttachment(
    accountId: number,
    inboxId: number,
    conversationId: number,
    messageId: number,
    attachmentId: number,
    humanReplyProof?:{message:string;recipient:string},
    qr = false,
  ): Promise<BinaryMedia> {
    // A group display contact has no individual telephone. Download authority
    // comes from the exact scoped conversation/message/attachment, not a phone.
    const rawConversation=await this.request('GET',this.account(accountId)+`/conversations/${integer.parse(conversationId)}`);
    const conversation = parseCatalog(z.object({id:canonicalInteger,account_id:canonicalInteger,inbox_id:canonicalInteger}),rawConversation);
    if (
      conversation.id !== conversationId || conversation.account_id !== accountId ||
      conversation.inbox_id !== inboxId
    )
      throw new MediaError("CHATWOOT_BINDING_MISMATCH");
    const approved=humanReplyProof?await this.canonicalMessage(accountId,inboxId,conversationId,messageId,true):undefined;
    if(approved&&humanReplyProof){
      let same=false;
      try{same=humanReplyMediaFingerprint(approved)===humanReplyProof.message;}catch{/* Unverifiable attachment source. */}
      if(!same)throw new MediaError('MEDIA_CONTEXT_CHANGED');
      const contactId=integer.safeParse(record(record(record(rawConversation).meta).sender).id);
      if(!contactId.success)throw new MediaError('MEDIA_CONTEXT_CHANGED');
      const contact=await this.contact(accountId,contactId.data);
      try{
        same=humanReplyRecipientFingerprint(canonicalCampaignRecipient(rawConversation,contact,{accountId,inboxId,conversationId}))===humanReplyProof.recipient;
      }catch{same=false;}
      if(!same)throw new MediaError('MEDIA_CONTEXT_CHANGED');
    }
    const data = approved?{payload:[approved]}:record(
      await this.request(
        "GET",
        this.account(accountId) +
          `/conversations/${integer.parse(conversationId)}/messages?after=${integer.max(Number.MAX_SAFE_INTEGER - 1).parse(messageId)}&before=${messageId + 1}`,
      ),
    );
    const messages = z
      .array(
        z.object({
          id: integer,
          attachments: z
            .array(
              z.object({
                id: integer,
                account_id: integer.optional(),
                message_id: integer.optional(),
                data_url: z.url(),
                file_type: z.string(),
                file_size: z.unknown().optional(),
              }),
            )
            .default([]),
        }),
      )
      .max(1000)
      .parse(data.payload);
    const asset = messages
      .find((m) => m.id === messageId)
      ?.attachments.find((a) => a.id === attachmentId);
    if (
      !asset ||
      (asset.account_id !== undefined && asset.account_id !== accountId) ||
      (asset.message_id !== undefined && asset.message_id !== messageId)
    )
      throw new MediaError("MEDIA_NOT_FOUND");
    const allowed = new Set([
      this.origin,
      ...(this.options.mediaOrigins ?? []),
    ]);
    const sourceUrl = new URL(asset.data_url);
    let url = sourceUrl;
    for (let attempt = 0; attempt < 4; attempt++) {
      // Credentials belong only on API calls. Attachment URLs are signed by Active Storage or the configured object store.
      if (
        !allowed.has(url.origin) ||
        url.username ||
        url.password ||
        url.hash ||
        (!this.options.allowLocal && url.protocol !== "https:")
      )
        throw new MediaError("MEDIA_ORIGIN_NOT_ALLOWED");
      if (
        url.origin === this.origin &&
        !url.pathname.startsWith("/rails/active_storage/")
      )
        throw new MediaError("MEDIA_PATH_NOT_ALLOWED");
      let response: Response;
      try {
        response = await this.fetch(url, {
          redirect: "manual",
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 15000),
        });
      } catch {
        throw new MediaError("MEDIA_DOWNLOAD_FAILED", true);
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new MediaError("MEDIA_DOWNLOAD_FAILED");
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new MediaError(
          "MEDIA_DOWNLOAD_FAILED",
          response.status === 429 || response.status >= 500,
        );
      }
      let mimeType = canonicalMediaMime(response.headers.get("content-type") ?? "");
      const bytes = await readMediaBytes(response, qr ? MAX_QR_MEDIA_BYTES : undefined);
      if(humanReplyProof&&typeof asset.file_size==='number'&&asset.file_size!==bytes.length)throw new MediaError('MEDIA_CONTEXT_CHANGED');
      // Active Storage identifies Ogg/Opus as audio/opus. Providers consume
      // audio/ogg; normalize only this scoped audio asset with a complete
      // mono/stereo Opus identification packet on the first Ogg BOS page.
      if (mimeType === "audio/opus") {
        const signature = Buffer.from(bytes);
        if (
          asset.file_type !== "audio" || bytes.length < 47 ||
          signature.toString("latin1", 0, 4) !== "OggS" ||
          bytes[4] !== 0 || bytes[5] !== 2 ||
          bytes[26] !== 1 || bytes[27] !== 19 ||
          signature.toString("latin1", 28, 36) !== "OpusHead" ||
          bytes[36] !== 1 || ![1, 2].includes(bytes[37]!) || bytes[46] !== 0
        ) throw new MediaError("MEDIA_TYPE_UNSUPPORTED");
        mimeType = "audio/ogg";
      }
      const kind = mediaKind(mimeType);
      if(humanReplyProof&&kind!==(asset.file_type==='file'?'document':asset.file_type))throw new MediaError('MEDIA_CONTEXT_CHANGED');
      // Active Storage carries the filename in the original URL; after a
      // redirect the object store may expose only an extensionless key.
      const sourceName = sourceUrl.pathname.split("/").pop() ?? "";
      const encodedName = sourceUrl.origin === this.origin && /\.[a-z0-9]{1,16}$/i.test(sourceName)
        ? sourceName
        : url.pathname.split("/").pop() ?? "arquivo";
      const fileName = safeMediaName(
        decodeURIComponent(encodedName),
      );
      const file = { bytes, mimeType, kind, fileName };
      (qr ? validateQrMedia : validateMedia)(file);
      return file;
    }
    throw new MediaError("MEDIA_REDIRECT_LIMIT");
  }
  async updateMessageStatus(
    accountId: number,
    conversationId: number,
    messageId: number,
    state: "sent" | "delivered" | "read" | "failed",
    error?: string,
    proof?:ChatwootDeliveryReceipt,
  ): Promise<void> {
    const parsed=proof===undefined?undefined:deliveryReceiptSchema.safeParse(proof);
    if(parsed&&(!parsed.success||parsed.data.state!==state.toUpperCase()||state!=='failed'&&parsed.data.provider_message_id===null))
      throw new ChatwootError('CHATWOOT_DELIVERY_RECEIPT_INVALID');
    await this.request(
      "PATCH",
      this.account(accountId) +
        `/conversations/${integer.parse(conversationId)}/messages/${integer.parse(messageId)}`,
      { status: state, ...(error ? { external_error: error } : {}),...(parsed?.success?{broker_delivery:parsed.data}:{}) },
    );
  }
}
