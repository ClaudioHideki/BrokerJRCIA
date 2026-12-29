import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {IntegrationError} from './integration-error.js';

type Scope = {organizationId:string;channelId:string;integrationId:string;accountId:number;inboxId:number};
type Remote = {id:number;account_id:number;inbox_id:number;status:string;
  branef_resolution?:{enabled?:boolean|undefined;menu_reentry?:boolean|undefined}|null|undefined;
  meta:{sender:{id:number};assignee:unknown;team:unknown;assignee_type?:string|null|undefined}};

export function matchesPermanentReentryScope(config:string|undefined,s:Omit<Scope,'channelId'> & { channelId?:string }) {
  return Boolean(s.channelId)&&config===[s.organizationId,s.channelId,s.integrationId,s.accountId,s.inboxId].join('/');
}

export function canLookUpRoute(config:string|undefined,s:Scope,entry:{
  kind:string;payload:Record<string,unknown>;direction:string;source:string;attempted:boolean;owned:boolean
}):boolean {
  return matchesPermanentReentryScope(config,s)&&entry.owned&&!entry.attempted&&entry.kind==='MIRROR_MESSAGE'&&
    entry.direction==='INCOMING'&&entry.source==='CONTACT'&&
    !['operation','contactId','sourceId','conversationId','remoteMessageId','liveIngressProof','mirrorProtocol',
      'reviewedInboxTarget','preDispatchRecovery'].some(key=>key in entry.payload);
}

// A tuple is a lookup hint only. rotate() still locks and verifies the previous
// resolution, credential revision and absence of uncertain sends in the transaction.
export async function previousRoute(tx:TenantTransaction,s:Scope & {destinationRevision:number},next:string) {
  const rows=await tx.query<{contact_id:string;source_id:string;remote_conversation_id:string;proven:boolean}>(`
    WITH candidates AS (
    SELECT cm.contact_id::text,cm.source_id,cm.remote_conversation_id::text,m.id,m.contact_id AS person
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
    ), latest AS (
      SELECT msg.id,msg.conversation_id,msg.channel_id,msg.sequence_number FROM messaging_conversations p
      JOIN messaging_messages msg ON msg.organization_id=p.organization_id AND msg.conversation_id=p.id AND msg.channel_id=p.channel_id
      WHERE p.organization_id=$1 AND p.channel_id=$3 AND p.id<>$2 AND p.contact_id=(SELECT person FROM candidates LIMIT 1)
        AND msg.direction='INCOMING' AND msg.source='CONTACT' AND NOT msg.is_historical
      ORDER BY msg.sequence_number DESC LIMIT 1
    ), evidence AS (
      SELECT r.organization_id,r.integration_id,r.channel_id,r.account_id,r.inbox_id,r.destination_revision,
        r.remote_conversation_id::text AS remote,r.conversation_id,false AS imported
      FROM latest l JOIN chatwoot_mirror_attempts r ON r.organization_id=$1 AND r.channel_id=$3 AND r.integration_id=$4
        AND r.account_id=$5 AND r.inbox_id=$6 AND r.destination_revision=$7 AND r.message_id=l.id
        AND r.conversation_id=l.conversation_id AND r.state='CONFIRMED' AND r.remote_message_id IS NOT NULL
      UNION ALL
      -- A history receipt is not a live delivery attempt. Require the exact import audit and mapping.
      SELECT j.organization_id,j.integration_id,l.channel_id,$5,$6,$7,j.payload->>'conversationId',l.conversation_id,true
      FROM latest l JOIN integration_jobs j ON j.organization_id=$1 AND j.integration_id=$4 AND j.message_id=l.id
        AND j.kind='MIRROR_MESSAGE' AND j.status='SUCCEEDED' AND j.payload->>'operation'='IMPORT_HISTORY'
        AND j.payload->>'reconciliation'='jrc-history-import/1' AND j.payload->'historical'='true'::jsonb
      JOIN chatwoot_messages cm ON cm.organization_id=j.organization_id AND cm.integration_id=j.integration_id AND cm.message_id=j.message_id
        AND cm.remote_message_id::text=j.payload->>'remoteMessageId'
      JOIN integration_audit h ON h.organization_id=j.organization_id AND h.resource_id=j.id
        AND h.action='BRANEF_HISTORY_RECEIPT_CONFIRMED' AND h.actor_id IS NULL
        AND h.reason IN (format('{"before":"PENDING","operation":null,"sequence":%s,"target":%s,"remoteMessageId":%s,"protocol":"jrc-history-import/1"}',l.sequence_number,j.payload->>'conversationId',cm.remote_message_id),
          format('{"before":"UNKNOWN","operation":"CREATE_CONVERSATION","sequence":%s,"target":%s,"remoteMessageId":%s,"protocol":"jrc-history-import/1"}',l.sequence_number,j.payload->>'conversationId',cm.remote_message_id))
      WHERE NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts other WHERE other.organization_id=j.organization_id
        AND other.integration_id=j.integration_id AND other.message_id=j.message_id)
    )
    SELECT c.contact_id,c.source_id,c.remote_conversation_id,
      CASE WHEN count(*) OVER ()>1 THEN EXISTS(
        SELECT 1 FROM evidence r
        JOIN integration_audit a ON a.organization_id=r.organization_id AND a.actor_id IS NULL
          AND (a.action='BRANEF_MANUAL_HISTORY_LINK' OR (NOT r.imported AND a.action='PERMANENT_REENTRY'))
          AND a.reason=format('{"next":"%s","integration":"%s","remote":%s}',c.id,r.integration_id,r.remote)
        JOIN messaging_conversations prev ON prev.organization_id=a.organization_id AND prev.id=a.resource_id
          AND prev.id<>c.id AND prev.channel_id=r.channel_id AND prev.contact_id=c.person AND prev.mode='HUMAN'
          AND prev.recipient_kind='INDIVIDUAL'
          AND prev.remote_conversation_key='chatwoot-cycle:'||r.integration_id::text||':'||c.remote_conversation_id||':'||prev.id::text
        JOIN chatwoot_attendance_controls pc ON pc.organization_id=prev.organization_id AND pc.channel_id=prev.channel_id
          AND pc.conversation_id=prev.id AND pc.integration_id=r.integration_id AND pc.remote_conversation_id IS NULL
          AND pc.account_id=r.account_id AND pc.inbox_id=r.inbox_id AND pc.destination_revision=r.destination_revision
        WHERE r.conversation_id=c.id AND r.remote=c.remote_conversation_id
      ) ELSE false END AS proven FROM candidates c`,
    [s.organizationId,next,s.channelId,s.integrationId,s.accountId,s.inboxId,s.destinationRevision]);
  const candidates=rows.rows;
  const eligible=candidates.length>1?candidates.filter(row=>row.proven):candidates;
  const route=eligible[0];
  if(!candidates.length)return undefined;
  if(!route||eligible.length!==1||candidates.some(row=>
    row.contact_id!==route.contact_id||row.source_id!==route.source_id))throw new Error('PERMANENT_REENTRY_AMBIGUOUS');
  return {contact_id:route.contact_id,source_id:route.source_id,remote_conversation_id:route.remote_conversation_id};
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
  return matchesPermanentReentryScope(config,s) &&
    r.id === id && r.account_id === s.accountId && r.inbox_id === s.inboxId && r.meta.sender.id === contact &&
    (retainedClosure(r) || (r.status === 'pending' || r.status === 'resolved' || (r.status==='open' && !!next && reviewed===next+'/'+id)) &&
      r.meta.team === null && r.meta.assignee === null && r.meta.assignee_type==null);
}

async function assertClosureRepliesSettled(tx:TenantTransaction,s:Scope & {destinationRevision:number;credentialRevision:number},remote:number) {
  // A reply may be queued from an observation before it has a local message ID.
  const reply=(await tx.query<{uncertain:boolean}>(`
    SELECT bool_or(j.status='UNKNOWN') AS uncertain
    FROM integration_jobs j
    JOIN chatwoot_attendance_observations o ON o.organization_id=j.organization_id
      AND o.integration_id=j.integration_id AND o.id::text=j.payload->>'attendanceObservationId'
    WHERE j.organization_id=$1 AND j.integration_id=$2 AND j.kind='CHATWOOT_REPLY'
      AND j.status IN ('PENDING','RUNNING','UNKNOWN') AND o.channel_id=$3 AND o.remote_conversation_id=$4
      AND o.account_id=$5 AND o.inbox_id=$6 AND o.destination_revision=$7 AND o.credential_revision=$8
    HAVING count(*)>0`,
  [s.organizationId,s.integrationId,s.channelId,remote,s.accountId,s.inboxId,s.destinationRevision,s.credentialRevision])).rows[0];
  if (reply) throw new IntegrationError(reply.uncertain?'CHATWOOT_REENTRY_REPLY_UNCERTAIN':'CHATWOOT_REENTRY_REPLY_PENDING',409);
}

// Only inside the worker transaction under the existing channel lock.
// The prior physical cycle remains fenced and its authenticated observation and receipts stay intact.
export async function rotate(tx:TenantTransaction,s:Scope & {destinationRevision:number;credentialRevision:number},
  next:string,remote:number,contact:number,source:string,reviewedOpen=false,verifiedClosureObservationId?:string) {
  if (verifiedClosureObservationId) await assertClosureRepliesSettled(tx,s,remote);
  const args=[s.organizationId,s.integrationId,s.channelId,s.accountId,s.inboxId,s.destinationRevision,s.credentialRevision,
    next,remote,contact,source,reviewedOpen,verifiedClosureObservationId??null];
  const prior=await tx.query<{id:string}>(`SELECT m.id FROM messaging_conversations m
    JOIN messaging_conversations n ON n.organization_id=m.organization_id AND n.channel_id=m.channel_id AND n.contact_id=m.contact_id
    JOIN chatwoot_conversations cm ON cm.organization_id=m.organization_id AND cm.conversation_id=m.id
    JOIN chatwoot_attendance_controls co ON co.organization_id=m.organization_id AND co.conversation_id=m.id
      AND co.channel_id=m.channel_id AND co.integration_id=cm.integration_id AND co.remote_conversation_id=cm.remote_conversation_id
    JOIN chatwoot_attendance_observations o ON o.organization_id=m.organization_id
      AND o.conversation_id=m.id AND o.channel_id=m.channel_id AND o.integration_id=co.integration_id
      AND o.remote_conversation_id=co.remote_conversation_id AND o.account_id=co.account_id AND o.inbox_id=co.inbox_id
      AND o.destination_revision=co.destination_revision AND o.credential_revision=$7 AND o.disposition='APPLIED'
      AND o.event->>'kind'='CONVERSATION_CONTROL' AND o.event->>'status'='resolved'
      AND ((o.event->>'remoteUpdatedAt')::double precision=co.observed_remote_updated_at OR ($12::boolean AND o.event->>'remoteUpdatedAt' IS NOT NULL))
      AND (o.id=co.last_observation_id OR $12::boolean OR EXISTS (
        SELECT 1 FROM chatwoot_attendance_observations followup
        WHERE followup.organization_id=o.organization_id AND followup.id=co.last_observation_id
          AND followup.conversation_id=o.conversation_id AND followup.channel_id=o.channel_id
          AND followup.integration_id=o.integration_id AND followup.remote_conversation_id=o.remote_conversation_id
          AND followup.account_id=o.account_id AND followup.inbox_id=o.inbox_id
          AND followup.destination_revision=o.destination_revision AND followup.credential_revision=o.credential_revision
          AND followup.cycle=o.cycle AND followup.disposition='APPLIED' AND followup.event->>'kind'='HUMAN_PUBLIC'
          AND followup.created_at>=o.created_at AND followup.id::text=$13
      ))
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
