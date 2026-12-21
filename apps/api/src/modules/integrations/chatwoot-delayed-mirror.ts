import type {TenantTransaction} from '../../db/tenant-transaction.js';
import type {ChatwootObservationScope} from './chatwoot-attendance-store.js';

// A late generic mirror still belongs in the transcript. It must not open a
// new ticket if BOTH the input and its queue entry predate the first closure.
// Repeated resolved webhooks must never move this boundary forward.
export async function isDelayedContactMirror(
 tx:TenantTransaction,scope:ChatwootObservationScope,conversation:string,remote:number,sent:Date,queued:Date,
):Promise<boolean>{
 const {organizationId:org,channelId:channel,integrationId:integration,accountId:account,inboxId:inbox}=scope;
 if(process.env.BRANEF_PERMANENT_REENTRY_SCOPE!==[org,channel,integration,account,inbox].join('/'))return false;
 const result=await tx.query<{cutoff:string|null}>(`SELECT min(CASE WHEN jsonb_typeof(o.event->'remoteUpdatedAt')='number'
    THEN least((o.event->>'remoteUpdatedAt')::numeric,extract(epoch from o.created_at)) END) AS cutoff
   FROM chatwoot_attendance_controls ctl
   JOIN chatwoot_attendance_observations o ON o.organization_id=ctl.organization_id AND o.conversation_id=ctl.conversation_id
    AND o.cycle=ctl.cycle AND o.integration_id=ctl.integration_id AND o.remote_conversation_id=ctl.remote_conversation_id
    AND o.account_id=ctl.account_id AND o.inbox_id=ctl.inbox_id AND o.channel_id=ctl.channel_id
    AND o.destination_revision=ctl.destination_revision
   WHERE ctl.organization_id=$1 AND ctl.channel_id=$2 AND ctl.integration_id=$3 AND ctl.account_id=$4 AND ctl.inbox_id=$5
    AND ctl.conversation_id=$6 AND ctl.remote_conversation_id=$7 AND ctl.destination_revision=$8 AND o.credential_revision=$9
    AND o.disposition='APPLIED' AND o.event @> '{"kind":"CONVERSATION_CONTROL","status":"resolved"}'::jsonb`,
   [org,channel,integration,account,inbox,conversation,remote,scope.destinationRevision,scope.credentialRevision]);
 const cutoff=Number(result.rows[0]?.cutoff)*1000;
 return Number.isFinite(cutoff)&&cutoff>0&&sent.getTime()<cutoff&&queued.getTime()<cutoff;
}
