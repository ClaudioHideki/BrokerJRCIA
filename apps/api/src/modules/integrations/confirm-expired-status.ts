import {isDeepStrictEqual} from 'node:util';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {isOrganizationActive} from '../tenancy/operational-limits.js';
import type {AccountRow} from './chatwoot-context.js';
import type {ChatwootClient} from './chatwoot-client.js';
import {hasBrokerMirrorMarker,railsDeleted} from './direct-source-policy.js';
import {IntegrationError} from './integration-error.js';
import {assertChatwootMirrorContext} from './chatwoot-mirror-context.js';
import {integrationAudit,readChatwootAccount,readChatwootConnection,type ChatwootOptions} from './chatwoot-service.js';

const rank={SENT:1,DELIVERED:2,READ:3} as const;
type State=keyof typeof rank;
interface Target {
  job:string; integration:string; original:string; provider:string; state:State; intent:string;
  sender:string; account:string; inbox:string; conversation:string; message:string;
  channel:string; instance:string|null; origin:string; revision:number; credential:number;
}

async function readTarget(tx:TenantTransaction,org:string,job?:string){
  // Only a one-part human reply whose signed admission, map and current destination agree.
  // A generic message creation, group, or another part of a multi-part message cannot enter here.
  return (await tx.query<Target>(`SELECT j.id AS job,c.id AS integration,m.id AS original,m.upstream_message_id AS provider,
    m.state,r.payload->>'outboundIntentId' AS intent,o.event->>'senderId' AS sender,a.account_id::text AS account,
    c.inbox_id::text AS inbox,cm.remote_conversation_id::text AS conversation,mm.remote_message_id::text AS message,
    c.channel_id AS channel,ch.instance_id AS instance,a.base_url AS origin,d.revision,a.credential_version AS credential
    FROM integration_jobs j JOIN chatwoot_connections c ON (c.organization_id,c.id)=(j.organization_id,j.integration_id)
    JOIN chatwoot_accounts a ON a.organization_id=j.organization_id
    JOIN chatwoot_destinations d ON d.organization_id=j.organization_id AND d.base_url=a.base_url
    JOIN messaging_channels ch ON (ch.organization_id,ch.id)=(c.organization_id,c.channel_id)
    JOIN messaging_messages m ON (m.organization_id,m.channel_id,m.id)=(j.organization_id,c.channel_id,j.message_id)
    JOIN messaging_conversations cv ON (cv.organization_id,cv.channel_id,cv.id)=(m.organization_id,m.channel_id,m.conversation_id)
    JOIN chatwoot_conversations cm ON (cm.organization_id,cm.integration_id,cm.conversation_id)=(j.organization_id,c.id,cv.id)
    JOIN chatwoot_messages mm ON (mm.organization_id,mm.integration_id,mm.message_id)=(j.organization_id,c.id,m.id)
    JOIN integration_jobs r ON (r.organization_id,r.integration_id,r.message_id)=(j.organization_id,c.id,m.id)
      AND r.kind='CHATWOOT_REPLY' AND r.status='SUCCEEDED' AND r.payload->>'attendanceKind'='HUMAN_PUBLIC'
      AND r.payload->>'messageId'=mm.remote_message_id::text AND r.payload->>'conversationId'=cm.remote_conversation_id::text
      AND r.payload->>'destinationRevision'=d.revision::text
    JOIN chatwoot_attendance_observations o ON (o.organization_id,o.integration_id,o.channel_id,o.conversation_id)=
      (j.organization_id,c.id,c.channel_id,cv.id) AND o.id::text=r.payload->>'attendanceObservationId' AND o.disposition='APPLIED'
      AND (o.account_id,o.inbox_id,o.remote_conversation_id,o.destination_revision,o.credential_revision)=
        (a.account_id,c.inbox_id,cm.remote_conversation_id,d.revision,a.credential_version)
      AND o.event->>'kind'='HUMAN_PUBLIC' AND o.event->>'mayForwardReply'='true'
      AND o.event->>'remoteMessageId'=mm.remote_message_id::text AND o.event->>'outboundIntentId'=r.payload->>'outboundIntentId'
    WHERE j.organization_id=$1 AND j.kind='MIRROR_MESSAGE' AND j.status='UNKNOWN' AND j.last_error='WORKER_LEASE_EXPIRED'
      AND j.payload->>'operation'='UPDATE_STATUS' AND NOT (j.payload ?| ARRAY['liveIngressProof','mirrorProtocol','historical','preDispatchRecovery'])
      AND j.dedupe_key IN ('message:'||m.id::text||':SENT','message:'||m.id::text||':DELIVERED','message:'||m.id::text||':READ')
      AND c.status='READY' AND a.status='READY' AND d.approval_status='APPROVED' AND chatwoot_channel_identity_ready(c.organization_id,c.channel_id)
      AND cv.recipient_kind='INDIVIDUAL' AND m.direction='OUTGOING' AND m.source='OPERATOR' AND NOT m.is_historical
      AND m.state IN ('SENT','DELIVERED','READ') AND m.upstream_message_id IS NOT NULL
      AND NOT EXISTS(SELECT FROM chatwoot_messages sibling WHERE (sibling.organization_id,sibling.integration_id,sibling.remote_message_id)=
        (mm.organization_id,mm.integration_id,mm.remote_message_id) AND sibling.message_id<>m.id)
      AND ${job?'j.id=$2':'j.available_at<=now()'}
    ORDER BY j.available_at,j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED
    ${job?'FOR SHARE OF m,mm,cm,r,o,cv SKIP LOCKED':''}`,job?[org,job]:[org])).rows[0];
}

export async function confirmExpiredStatus(options:ChatwootOptions,org:string,makeClient:(account:AccountRow)=>ChatwootClient){
  const candidate=await options.transact(org,async tx=>{
    if(!await isOrganizationActive(tx,org))return;
    const target=await readTarget(tx,org);
    if(!target)return;
    const account=await readChatwootAccount(tx,org),connection=await readChatwootConnection(tx,org,target.integration);
    if(!account||!connection||account.base_url!==target.origin||account.credential_version!==target.credential)return;
    await tx.query("UPDATE integration_jobs SET available_at=now()+interval '5 minutes' WHERE organization_id=$1 AND id=$2",[org,target.job]);
    return {target,account,connection};
  });
  if(!candidate)return;
  const {target,account,connection}=candidate;
  let message;
  try{message=await makeClient(account).withRequestTimeout(3000).canonicalMessage(Number(target.account),Number(target.inbox),Number(target.conversation),Number(target.message),true);}
  catch{return;} // A missing or unavailable receipt leaves the original uncertain.
  const receipt=message.content_attributes.jrc_broker_outbound;
  if(!receipt||typeof receipt!=='object'||Array.isArray(receipt))return;
  const proof=receipt as Record<string,unknown>,state=proof.state as State;
  if(!Object.hasOwn(rank,state)||rank[state]<rank[target.state]||message.status!==state.toLowerCase()||
    message.private||message.message_type!=='outgoing'||message.sender?.type!=='user'||String(message.sender.id)!==target.sender||
    hasBrokerMirrorMarker(message.content_attributes)||railsDeleted(message.content_attributes)||railsDeleted(message.additional_attributes)||
    (typeof message.source_id==='string'&&message.source_id.startsWith('WAID:'))||
    proof.version!==1||proof.intent_id!==target.intent||proof.integration_id!==target.integration||String(proof.inbox_id)!==target.inbox||
    proof.canonical_message_id!==target.original||proof.provider_message_id!==target.provider)return;
  try{
    await options.transact(org,async tx=>{
      await assertChatwootMirrorContext(tx,account,connection,target.instance);
      const current=await readTarget(tx,org,target.job);
      if(!isDeepStrictEqual(current,target))return;
      await tx.query("UPDATE integration_jobs SET status='SUCCEEDED',last_error=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2",[org,target.job]);
      await integrationAudit(tx,org,'STATUS_PATCH_CONFIRMED_BY_RECEIPT',target.job,'EXACT_REMOTE_RECEIPT');
    });
  }catch(error){
    if(!(error instanceof IntegrationError && error.code==='CHATWOOT_CONTEXT_CHANGED'))throw error;
  }
}
