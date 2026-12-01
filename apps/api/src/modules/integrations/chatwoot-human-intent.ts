import { createHash } from 'node:crypto';
import { z } from 'zod';
import { hasBrokerMirrorMarker,railsDeleted } from './direct-source-policy.js';
import { IntegrationError } from './integration-error.js';
import { CHATWOOT_WEBHOOK_WINDOW_MS } from './secrets.js';

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const intentSchema = z.object({version:z.literal(1),state:z.literal('PENDING'),intent_id:z.uuid(),integration_id:z.uuid(),inbox_id:z.number().int().positive()});
const historical = (attributes: Record<string, unknown>) => attributes.jrc_broker_historical === true || attributes.jrc_broker_historical === 'true';

export const humanReplyResumeScopesSchema = z.array(z.strictObject({
  integrationId: z.uuid().transform(value=>value.toLowerCase()),
  activeAfter: z.iso.datetime(),
  pendingJobIds: z.array(z.uuid().transform(value=>value.toLowerCase())).max(10).default([]),
})).max(50).refine(scopes=>new Set(scopes.map(scope=>scope.integrationId)).size===scopes.length,
  'Configure only one reply resume scope per inbox integration');
export type HumanReplyResumeScopes = z.infer<typeof humanReplyResumeScopesSchema>;

export function humanReplyRecipientFingerprint(recipient:{contactId:number;sourceId:string;phone:string}):string {
  return createHash('sha256').update(JSON.stringify([recipient.contactId,recipient.sourceId,recipient.phone])).digest('hex');
}

/** Stable identity of the authorized message and its stored attachment paths. */
export function humanReplyMediaFingerprint(raw:unknown):string {
  const m=record(raw),attrs=record(m.content_attributes),additional=record(m.additional_attributes),sender=record(m.sender);
  const intent=intentSchema.safeParse(attrs.jrc_broker_outbound);
  if(!intent.success||m.source_id!==null||m.private!==false||![1,'outgoing'].includes(m.message_type as number|string)||sender.type!=='user'||
    hasBrokerMirrorMarker(attrs)||railsDeleted(attrs)||railsDeleted(additional)||historical(attrs)||historical(additional)||
    attrs.automation_rule_id!=null||additional.campaign_id!=null||intent.data.inbox_id!==m.inbox_id)
    throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
  const attachments=(Array.isArray(m.attachments)?m.attachments:[]).map(value=>{
    const a=record(value),parsed=z.url().safeParse(a.data_url);
    if(!parsed.success)throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
    const url=new URL(parsed.data);
    if(!url.pathname.startsWith('/rails/active_storage/blobs/'))throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
    return [a.id,a.file_type,url.origin,url.pathname,a.file_size];
  });
  return createHash('sha256').update(JSON.stringify([m.id,m.account_id,m.inbox_id,m.conversation_id,
    m.message_type,m.private,m.content,m.source_id,sender.id,sender.type,intent.data,attachments])).digest('hex');
}

/** A hint from an authenticated callback, never dispatch authority by itself. */
export function humanOutboundIntent(attributes: unknown, scope: {integrationId:string;inboxId:number}): string | undefined {
  const content=record(attributes),parsed=intentSchema.safeParse(content.jrc_broker_outbound);
  if(!parsed.success||content.jrc_broker_message_id!=null||historical(content)||
    parsed.data.integration_id!==scope.integrationId||parsed.data.inbox_id!==scope.inboxId)return undefined;
  return parsed.data.intent_id;
}

/** Re-read the exact persisted remote message before the local idempotent enqueue. */
export function requireCanonicalHumanIntent(raw:unknown,expected:{guardDirectSource?:boolean;allowTrailingLineEndings?:boolean;intentId:string;integrationId:string;accountId:number;inboxId:number;
  conversationId:number;messageId:number;senderId:number;admittedAt?:Date;content?:{type:'TEXT';text:string};caption?:string;
  attachments?:{id:number;kind:'image'|'audio'|'video'|'document'}[]}):string {
  const message=record(raw),attributes=record(message.content_attributes),additional=record(message.additional_attributes),sender=record(message.sender);
  const fail=()=>{throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);};
  if(expected.guardDirectSource && hasBrokerMirrorMarker(attributes))throw new IntegrationError('CHATWOOT_MIRROR_SOURCE_REVIEW',409);
  if(expected.guardDirectSource && ((typeof message.source_id==='string' && message.source_id.startsWith('WAID:')) || railsDeleted(attributes) || railsDeleted(additional)))
    throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_REVIEW',409);
  // A first delivery of an old signed webhook must not gain new-cycle authority.
  // Compare the persisted admission time so a delayed worker may still finish.
  if(expected.admittedAt && (typeof message.created_at!=='number'||
    Math.abs(expected.admittedAt.getTime()-message.created_at*1000)>CHATWOOT_WEBHOOK_WINDOW_MS))
    throw new IntegrationError('CHATWOOT_CYCLE_HISTORICAL_INTENT_REVIEW',409);
  if(message.id!==expected.messageId||message.conversation_id!==expected.conversationId||message.inbox_id!==expected.inboxId||
    message.account_id!==undefined&&message.account_id!==expected.accountId||message.private!==false||
    ![1,'outgoing'].includes(message.message_type as number|string)||sender.type!=='user'||sender.id!==expected.senderId||
    historical(additional)||additional.campaign_id!=null||attributes.automation_rule_id!=null||
    humanOutboundIntent(attributes,expected)!==expected.intentId)fail();
  const attachments=Array.isArray(message.attachments)?message.attachments:[];
  const content=message.content??(expected.content?undefined:'');
  const admitted=expected.content?.text??expected.caption??'';
  if(typeof content!=='string'||(content!==admitted&&!(expected.allowTrailingLineEndings&&content.length<=4096&&
    content.startsWith(admitted)&&/^[\r\n]{1,16}$/u.test(content.slice(admitted.length)))))
    throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
  if(expected.content){if(attachments.length)fail();return content;}
  if(!expected.attachments||attachments.length!==expected.attachments.length)fail();
  const actual=attachments.map(value=>{const attachment=record(value);return {id:attachment.id,kind:attachment.file_type==='file'?'document':attachment.file_type};});
  if(new Set(actual.map(value=>value.id)).size!==actual.length||expected.attachments!.some(want=>!actual.some(got=>got.id===want.id&&got.kind===want.kind)))fail();
  return content;
}
