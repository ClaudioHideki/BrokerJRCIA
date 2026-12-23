import type {TenantTransaction} from '../../db/tenant-transaction.js';

type Scope = {organizationId:string;channelId:string;integrationId:string;accountId:number;inboxId:number};
type Remote = {id:number;account_id:number;inbox_id:number;status:string;
  branef_resolution?:{enabled?:boolean|undefined;menu_reentry?:boolean|undefined}|null|undefined;
  meta:{sender:{id:number};assignee:unknown;team:unknown;assignee_type?:string|null|undefined}};

function configured(config:string|undefined,s:Scope) {
  return config===[s.organizationId,s.channelId,s.integrationId,s.accountId,s.inboxId].join('/');
}

export function canLookUpRoute(config:string|undefined,s:Scope,entry:{
  kind:string;payload:Record<string,unknown>;direction:string;source:string;attempted:boolean;owned:boolean
}):boolean {
  return configured(config,s)&&entry.owned&&!entry.attempted&&entry.kind==='MIRROR_MESSAGE'&&
    entry.direction==='INCOMING'&&entry.source==='CONTACT'&&
    !['operation','contactId','sourceId','conversationId','remoteMessageId','liveIngressProof','mirrorProtocol',
      'reviewedInboxTarget','preDispatchRecovery'].some(key=>key in entry.payload);
}

// A tuple is a lookup hint only. rotate() still locks and verifies the previous
// resolution, credential revision and absence of uncertain sends in the transaction.
export async function previousRoute(tx:TenantTransaction,s:Scope & {destinationRevision:number},next:string) {
  const rows=await tx.query<{contact_id:string;source_id:string;remote_conversation_id:string}>(`
    SELECT cm.contact_id::text,cm.source_id,cm.remote_conversation_id::text
    FROM messaging_conversations n JOIN messaging_conversations m ON m.organization_id=n.organization_id
      AND m.channel_id=n.channel_id AND m.contact_id=n.contact_id
    JOIN chatwoot_conversations cm ON cm.organization_id=m.organization_id AND cm.conversation_id=m.id
    JOIN chatwoot_attendance_controls co ON co.organization_id=m.organization_id AND co.conversation_id=m.id
      AND co.channel_id=m.channel_id AND co.integration_id=cm.integration_id AND co.remote_conversation_id=cm.remote_conversation_id
    WHERE n.organization_id=$1 AND n.id=$2 AND n.channel_id=$3 AND cm.integration_id=$4
      AND co.account_id=$5 AND co.inbox_id=$6 AND co.destination_revision=$7
      AND n.mode='BOT' AND n.remote_conversation_key IS NULL AND m.mode='HUMAN'
      AND n.recipient_kind='INDIVIDUAL' AND m.recipient_kind='INDIVIDUAL'
      AND m.remote_conversation_key='chatwoot-cycle:'||cm.integration_id::text||':'||cm.remote_conversation_id::text
    LIMIT 2`,[s.organizationId,next,s.channelId,s.integrationId,s.accountId,s.inboxId,s.destinationRevision]);
  if(rows.rows.length>1)throw new Error('PERMANENT_REENTRY_AMBIGUOUS');
  return rows.rows[0];
}

export function canResumeVerifiedRoute(config:string|undefined,s:Scope,r:Remote,id:number,contact:number) {
  return r.status==='resolved' && r.branef_resolution?.enabled===true && r.branef_resolution.menu_reentry===true &&
    canReuse(config,s,r,id,contact);
}

// This is a hint from the authenticated conversation read, never from a webhook.
// Only the central may release a retained assignment on the next live message.
export function retainedClosure(r:Remote):boolean {
  if(r.status!=='resolved'||r.branef_resolution?.enabled!==true||r.branef_resolution.menu_reentry!==true||
     r.meta.assignee_type==='AgentBot'||(r.meta.assignee===null&&r.meta.team===null))return false;
  const agent=r.meta.assignee;
  return agent===null||typeof agent==='object'&&('type' in agent?agent.type==='user':r.meta.assignee_type==='User');
}
export function canReuse(config:string|undefined,s:Scope,r:Remote,id:number,contact:number,reviewed?:string,next?:string):boolean {
  return configured(config,s) &&
    r.id === id && r.account_id === s.accountId && r.inbox_id === s.inboxId && r.meta.sender.id === contact &&
    (retainedClosure(r) || (r.status === 'pending' || r.status === 'resolved' || (r.status==='open' && !!next && reviewed===next+'/'+id)) &&
      r.meta.team === null && r.meta.assignee === null && r.meta.assignee_type==null);
}

// Only inside the worker transaction under the existing channel lock.
// The prior physical cycle remains fenced and its authenticated observation and receipts stay intact.
export async function rotate(tx:TenantTransaction,s:Scope & {destinationRevision:number;credentialRevision:number},
  next:string,remote:number,contact:number,source:string,reviewedOpen=false) {
  const args=[s.organizationId,s.integrationId,s.channelId,s.accountId,s.inboxId,s.destinationRevision,s.credentialRevision,next,remote,contact,source,reviewedOpen];
  const prior=await tx.query<{id:string}>(`SELECT m.id FROM messaging_conversations m
    JOIN messaging_conversations n ON n.organization_id=m.organization_id AND n.channel_id=m.channel_id AND n.contact_id=m.contact_id
    JOIN chatwoot_conversations cm ON cm.organization_id=m.organization_id AND cm.conversation_id=m.id
    JOIN chatwoot_attendance_controls co ON co.organization_id=m.organization_id AND co.conversation_id=m.id
      AND co.channel_id=m.channel_id AND co.integration_id=cm.integration_id AND co.remote_conversation_id=cm.remote_conversation_id
    JOIN chatwoot_attendance_observations o ON o.organization_id=m.organization_id AND (o.id=co.last_observation_id OR $12::boolean)
      AND o.conversation_id=m.id AND o.channel_id=m.channel_id AND o.integration_id=co.integration_id
      AND o.remote_conversation_id=co.remote_conversation_id AND o.account_id=co.account_id AND o.inbox_id=co.inbox_id
      AND o.destination_revision=co.destination_revision AND o.credential_revision=$7 AND o.disposition='APPLIED'
      AND o.event->>'kind'='CONVERSATION_CONTROL' AND o.event->>'status'='resolved'
      AND ((o.event->>'remoteUpdatedAt')::double precision=co.observed_remote_updated_at OR ($12::boolean AND o.event->>'remoteUpdatedAt' IS NOT NULL))
    WHERE m.organization_id=$1 AND cm.integration_id=$2 AND m.channel_id=$3 AND co.account_id=$4 AND co.inbox_id=$5
      AND co.destination_revision=$6 AND n.id=$8 AND cm.remote_conversation_id=$9 AND cm.contact_id=$10 AND cm.source_id=$11
      AND m.remote_conversation_key='chatwoot-cycle:'||cm.integration_id::text||':'||cm.remote_conversation_id::text
      AND m.mode='HUMAN' AND n.mode='BOT' AND n.remote_conversation_key IS NULL
      AND n.recipient_kind='INDIVIDUAL' AND m.recipient_kind='INDIVIDUAL'
      AND NOT EXISTS(SELECT 1 FROM chatwoot_conversations existing WHERE existing.organization_id=m.organization_id
        AND existing.integration_id=cm.integration_id AND existing.conversation_id=n.id)
      AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=m.organization_id
        AND a.conversation_id=m.id AND a.state IN ('DISPATCHED','UNKNOWN'))
      AND NOT EXISTS(SELECT 1 FROM messaging_messages msg LEFT JOIN integration_jobs j ON j.organization_id=msg.organization_id
        AND j.message_id=msg.id AND j.integration_id=cm.integration_id WHERE msg.organization_id=m.organization_id
        AND msg.conversation_id=m.id AND (j.status IN ('PENDING','RUNNING','UNKNOWN')
          OR (msg.direction='OUTGOING' AND msg.state IN ('ACCEPTED','SENDING','UNKNOWN'))))
    FOR UPDATE OF m,n,cm,co,o`,args);
  const old=prior.rows[0]?.id;
  if(!old)return false;
  const key=[s.organizationId,old];
  await tx.query(`UPDATE messaging_conversations SET remote_conversation_key=remote_conversation_key||':'||id::text
    WHERE organization_id=$1 AND id=$2`,key);
  await tx.query(`UPDATE chatwoot_attendance_controls SET remote_conversation_id=NULL
    WHERE organization_id=$1 AND conversation_id=$2`,key);
  const moved=await tx.query(`UPDATE chatwoot_conversations SET conversation_id=$3
    WHERE organization_id=$1 AND conversation_id=$2 AND integration_id=$4 AND remote_conversation_id=$5 RETURNING conversation_id`,
    [...key,next,s.integrationId,remote]);
  if(moved.rows.length!==1)throw new Error('PERMANENT_REENTRY_CONFLICT');
  await tx.query(`INSERT INTO integration_audit(organization_id,resource_id,action,reason)
    VALUES($1,$2,'PERMANENT_REENTRY',$3)`,[...key,JSON.stringify({next,integration:s.integrationId,remote})]);
  return true;
}

export function previousClosure(rotated:boolean,status:string,assignee:unknown,team:unknown) {
  return rotated && status==='resolved' && assignee===null && team===null;
}
