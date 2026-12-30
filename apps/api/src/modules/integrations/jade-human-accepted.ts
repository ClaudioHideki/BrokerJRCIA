import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {MetaCloudClient} from '@jrc/providers';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {lockAttendanceChannel} from '../attendance/repository.js';
import {readJadeConfig} from '../automations/jade-native-runtime.js';
import {JadeErpProfilesSchema} from '../jade-identity/configured.js';
import {inspectTemplateComponents} from '../messaging/dispatcher.js';
import {createPostgresMessagingRepository} from '../messaging/repository.js';
import {jadeReopenDigest,jadeReopenKey} from '../messaging/jade-reopen.js';
import type {MessagingChannel} from '../messaging/types.js';
import {requireActiveOrganization} from '../tenancy/operational-limits.js';
import type {ChatwootClient} from './chatwoot-client.js';
import type {AccountRow} from './chatwoot-context.js';
import type {ChatwootOptions,ConnectionRow} from './chatwoot-service.js';
import type {createChatwootAttendanceService} from './chatwoot-attendance-service.js';
import {IntegrationError} from './integration-error.js';

const positive=z.number().int().positive();
const model=z.strictObject({
  templateId:z.string().regex(/^[0-9]{1,40}$/),name:z.string().regex(/^[a-z0-9_]{1,512}$/),
  language:z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/),
  credentialReference:z.string().regex(/^(?:meta-db:[a-f0-9-]{36}|[A-Za-z0-9_-]{1,64})$/),
  credentialRevision:positive,
});
const eventSchema=z.strictObject({
  event:z.literal('jrc_human_accepted'),version:z.literal(1),account:z.strictObject({id:positive}),
  inbox:z.strictObject({id:positive}),conversation:z.strictObject({id:positive,inbox_id:positive}),
  team_id:positive,agent_id:positive,accepted_at:z.iso.datetime(),delivery_id:z.uuid(),
});
type Event=z.infer<typeof eventSchema>;
type Resolve=(channel:MessagingChannel)=>Promise<Pick<MetaCloudClient,'findTemplateByName'>>;
export function readJadeReopen(env:NodeJS.ProcessEnv,resolve?:Resolve){
  if(!env.JADE_REOPEN_TEMPLATE_JSON||!resolve)return;
  const cfg=readJadeConfig(env);
  if(!cfg?.teams||new Set(Object.values(cfg.teams)).size!==3)return;
  const profiles=JadeErpProfilesSchema.safeParse(cfg.profiles);
  if(!profiles.success)return;
  if('driver' in profiles.data){
    const {btv,ksys}=profiles.data;
    if(btv.organizationId!==cfg.organizationId||ksys.organizationId!==cfg.organizationId||!btv.documentField)return;
    // Only a read-only CORE deployment can omit the document service.
    if(!cfg.documentOrigin&&(btv.mode!=='READ_ONLY'||ksys.writeEnabled))return;
    if(btv.mode==='EXECUTE'&&(!btv.billingField||btv.documentOrigin!==cfg.documentOrigin))return;
  }else if(!cfg.documentOrigin)return;
  try{
    const template=model.parse(JSON.parse(env.JADE_REOPEN_TEMPLATE_JSON));
    const {organizationId,channelId,integrationId,accountId,inboxId,destinationRevision,automationId,version}=cfg;
    return {scope:{organizationId,channelId,integrationId,accountId,inboxId,destinationRevision},
      automationId,version,template,teams:Object.values(cfg.teams),resolve};
  }catch{return}
}
export type JadeReopen=NonNullable<ReturnType<typeof readJadeReopen>>;
interface Snapshot {
  sessionId:string;conversationId:string;contactId:string;sender:string;
  ready:boolean;permitted:boolean;alreadyQueued:boolean;latest:string|null;
}
interface Delivery {account:AccountRow;connection:ConnectionRow;payload:unknown}
interface Dependencies {
  transact:ChatwootOptions['transact'];
  client(account:AccountRow):Pick<ChatwootClient,'attendanceConversation'>;
  validateTarget:ReturnType<typeof createChatwootAttendanceService>['validateTarget'];
}
const changed=()=>new IntegrationError('JADE_ACCEPTANCE_CONTEXT_CHANGED',409);

async function snapshot(tx:TenantTransaction,cfg:JadeReopen,delivery:Delivery,event:Event,lock:boolean){
  const s=cfg.scope;
  if(lock)await lockAttendanceChannel(tx,s.organizationId,s.channelId);
  await requireActiveOrganization(tx,s.organizationId);
  // The signed event cannot supply a recipient. Bind the current remote contact, assigned team,
  // local ownership, handoff and physical conversation under the same organization.
  const rows=await tx.query<Snapshot>(`SELECT s.id AS "sessionId", s.conversation_id AS "conversationId",
    cm.contact_id AS "contactId",p.external_id AS sender,
    EXISTS(SELECT 1 FROM messaging_messages q WHERE q.organization_id=s.organization_id
      AND q.channel_id=s.channel_id AND q.idempotency_key='jade-reopen:v1:'||s.id::text) AS "alreadyQueued",
    (s.state='HUMAN_ACTIVE' AND c.state='HUMAN' AND m.mode='HUMAN' AND EXISTS(
      SELECT 1 FROM chatwoot_attendance_observations o WHERE o.organization_id=s.organization_id
        AND o.id=c.last_observation_id AND o.integration_id=s.integration_id AND o.channel_id=s.channel_id
        AND o.conversation_id=s.conversation_id AND o.cycle=s.cycle AND o.disposition='APPLIED'
        AND o.remote_conversation_id=s.remote_conversation_id AND o.destination_revision=s.destination_revision
        AND o.account_id=s.account_id AND o.inbox_id=s.inbox_id AND o.credential_revision=a.credential_version
        AND o.event->>'kind'='CONVERSATION_CONTROL' AND o.event->>'status'='open'
        AND o.event#>>'{assignee,kind}'='HUMAN' AND o.event#>>'{assignee,id}'=$10::text
        AND o.event->>'teamId'=$11::text)) AS ready,
    last_in.id AS latest,
    (p.consent_status='OPTED_IN' AND p.suppressed_at IS NULL AND last_in.id IS NOT NULL
      AND last_in.created_at<=LEAST(clock_timestamp(),$12::timestamptz)-interval '24 hours') AS permitted
    FROM attendance_sessions s
    JOIN attendance_owners ow ON ow.organization_id=s.organization_id AND ow.channel_id=s.channel_id
      AND ow.executor='BROKER' AND ow.integration_id=s.integration_id AND ow.revision=s.owner_revision
      AND ow.automation_id=s.automation_id AND ow.version=s.version
    JOIN attendance_handoff_operations h ON h.organization_id=s.organization_id AND h.execution_id=s.execution_id
      AND h.integration_id=s.integration_id AND h.conversation_id=s.conversation_id AND h.state='APPLIED'
      AND h.snapshot->>'sessionId'=s.id::text AND h.snapshot#>>'{target,teamId}'=$11::text
    JOIN messaging_conversations m ON m.organization_id=s.organization_id AND m.channel_id=s.channel_id
      AND m.id=s.conversation_id AND m.recipient_kind='INDIVIDUAL'
    JOIN messaging_contacts p ON p.organization_id=m.organization_id AND p.id=m.contact_id
    LEFT JOIN LATERAL (SELECT i.id,i.created_at FROM messaging_messages i
      WHERE i.organization_id=m.organization_id AND i.channel_id=m.channel_id AND i.conversation_id=m.id
        AND i.direction='INCOMING' AND NOT i.is_historical ORDER BY i.created_at DESC,i.id DESC LIMIT 1) last_in ON true
    JOIN chatwoot_attendance_controls c ON c.organization_id=s.organization_id AND c.conversation_id=s.conversation_id
      AND c.cycle=s.cycle AND c.integration_id=s.integration_id AND c.destination_revision=s.destination_revision
      AND c.account_id=s.account_id AND c.inbox_id=s.inbox_id AND c.remote_conversation_id=s.remote_conversation_id
    JOIN chatwoot_conversations cm ON cm.organization_id=s.organization_id AND cm.integration_id=s.integration_id
      AND cm.conversation_id=s.conversation_id AND cm.remote_conversation_id=s.remote_conversation_id
    JOIN chatwoot_connections co ON co.organization_id=s.organization_id AND co.id=s.integration_id
      AND co.status='READY' AND co.inbox_id=s.inbox_id AND co.channel_id=s.channel_id AND co.encrypted_webhook_secret=$13
    JOIN chatwoot_accounts a ON a.organization_id=s.organization_id AND a.account_id=s.account_id AND a.status='READY'
      AND a.credential_version=$14 AND a.base_url=$15 AND a.encrypted_token=$16
    JOIN chatwoot_destinations d ON d.organization_id=s.organization_id AND d.base_url=a.base_url
      AND d.revision=s.destination_revision AND d.approval_status='APPROVED'
    WHERE s.organization_id=$1 AND s.channel_id=$2 AND s.integration_id=$3 AND s.destination_revision=$4
      AND s.account_id=$5 AND s.inbox_id=$6 AND s.remote_conversation_id=$7 AND s.automation_id=$8
      AND s.version=$9 AND s.state<>'RESOLVED' AND s.created_at<=($12::timestamptz+interval '1 second')
      AND $12::timestamptz<=clock_timestamp()+interval '30 seconds'
    ${lock?'FOR UPDATE OF s,c,m,p,cm,ow,co,a,d':''}`,
    [s.organizationId,s.channelId,s.integrationId,s.destinationRevision,s.accountId,s.inboxId,
      event.conversation.id,cfg.automationId,cfg.version,event.agent_id,event.team_id,event.accepted_at,
      delivery.connection.encrypted_webhook_secret,cfg.template.credentialRevision,delivery.account.base_url,delivery.account.encrypted_token]);
  const row=rows.rows[0];
  if(rows.rowCount!==1||!row)throw changed();
  if(row.alreadyQueued||!row.permitted)return null;
  if(!row.ready)throw changed(); // The self-assignment job can precede conversation_updated.
  const channel=await createPostgresMessagingRepository().findChannel(tx,s.organizationId,s.channelId);
  if(!channel||channel.provider!=='META'||channel.credentialReference!==cfg.template.credentialReference
    ||!channel.phoneNumberId||!channel.wabaId)throw changed();
  return {row,channel};
}

export async function consumeJadeHumanAccepted(cfg:JadeReopen,delivery:Delivery,deps:Dependencies){
  const {account,connection}=delivery;
  const {scope,template}=cfg;
  const parsed=eventSchema.safeParse(delivery.payload);
  if(!parsed.success)throw new IntegrationError('INVALID_JADE_ACCEPTANCE',400);
  const event=parsed.data,org=scope.organizationId;
  if(connection.organization_id!==org||connection.id!==scope.integrationId||connection.channel_id!==scope.channelId
    ||connection.status!=='READY'||Number(connection.inbox_id)!==scope.inboxId||account.organization_id!==org
    ||Number(account.account_id)!==scope.accountId||account.credential_version!==template.credentialRevision
    ||account.destination?.revision!==scope.destinationRevision||event.account.id!==scope.accountId
    ||event.inbox.id!==scope.inboxId||event.conversation.inbox_id!==scope.inboxId||!cfg.teams.includes(event.team_id))throw changed();
  const first=await deps.transact(org,t=>snapshot(t,cfg,delivery,event,false));
  if(!first)return;
  // Never hold DB locks during Meta or JRC requests. Read the conversation last.
  const approved=await (await cfg.resolve(first.channel)).findTemplateByName(template.name,template.language);
  if(!approved||approved.status!=='APPROVED'||approved.category!=='UTILITY'||approved.id!==template.templateId
    ||approved.name!==template.name||approved.language!==template.language||inspectTemplateComponents(approved)!==0)
    throw new IntegrationError('JADE_REOPEN_TEMPLATE_NOT_APPROVED',409);
  const checked=await deps.validateTarget(scope,{teamId:event.team_id,agentId:event.agent_id});
  if(checked.credentialRevision!==template.credentialRevision)throw changed();
  const remote=await deps.client(account).attendanceConversation(scope.accountId,event.conversation.id);
  const {assignee,assignee_type,team,sender}=remote.meta;
  if(remote.status!=='open'||remote.account_id!==scope.accountId||remote.inbox_id!==scope.inboxId||remote.id!==event.conversation.id
    ||sender.id!==Number(first.row.contactId)||assignee?.id!==event.agent_id||team?.id!==event.team_id
    ||(assignee_type!=='User'&&assignee.type!=='user')||(assignee_type!=null&&assignee_type!=='User')
    ||(assignee.type!==undefined&&assignee.type!=='user'))throw changed();
  await deps.transact(org,async tx=>{
    const current=await snapshot(tx,cfg,delivery,event,true);
    if(!current)return;
    const {row,channel}=current;
    if(row.sessionId!==first.row.sessionId||row.conversationId!==first.row.conversationId||row.latest!==first.row.latest||
      row.contactId!==first.row.contactId||row.sender!==first.row.sender||channel.wabaId!==first.channel.wabaId
      ||channel.phoneNumberId!==first.channel.phoneNumberId||channel.providerAccountId!==first.channel.providerAccountId)throw changed();
    const content={type:'TEMPLATE' as const,name:template.name,language:template.language,variables:[]};
    await createPostgresMessagingRepository().enqueueOutgoing(tx,{id:randomUUID(),organizationId:org,channelId:scope.channelId,
      conversationId:row.conversationId,source:'OPERATOR',content,policy:{requireOptIn:true},idempotencyKey:jadeReopenKey(row.sessionId),
      bodyHash:jadeReopenDigest(row.conversationId,approved)});
  });
}
