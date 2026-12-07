import type {TenantTransaction} from '../../db/tenant-transaction.js';
import type {EnqueueOutgoingInput} from '../messaging/repository.js';

// Shared aliases are internal SQL, never supplied by a caller. A native survey
// retains its old map and must not be interpreted as a new human response.
export const nativeCsatProofJoinsSql=`
 JOIN chatwoot_attendance_observations observation ON observation.organization_id=job.organization_id
  AND observation.id::text=job.payload->>'attendanceObservationId'
 JOIN chatwoot_conversations mapping ON mapping.organization_id=job.organization_id AND mapping.integration_id=job.integration_id
  AND mapping.remote_conversation_id::text=job.payload->>'conversationId'
 JOIN messaging_conversations conversation ON conversation.organization_id=mapping.organization_id AND conversation.id=mapping.conversation_id
 JOIN chatwoot_connections connection ON connection.organization_id=mapping.organization_id AND connection.id=mapping.integration_id
  AND connection.channel_id=conversation.channel_id AND connection.status='READY'
 JOIN chatwoot_accounts account ON account.organization_id=connection.organization_id AND account.status='READY'
 JOIN chatwoot_destinations destination ON destination.organization_id=account.organization_id AND destination.base_url=account.base_url
  AND destination.approval_status='APPROVED'`;
export const nativeCsatProofPredicateSql=`
 job.kind='CHATWOOT_REPLY' AND job.payload->>'attendanceKind'='NATIVE_CSAT'
 AND observation.integration_id=job.integration_id AND observation.channel_id=conversation.channel_id
 AND observation.conversation_id=conversation.id AND observation.remote_conversation_id=mapping.remote_conversation_id
 AND observation.account_id=account.account_id AND observation.inbox_id=connection.inbox_id
 AND observation.destination_revision=destination.revision AND observation.credential_revision=account.credential_version
 AND observation.disposition='APPLIED'
 AND observation.event @> '{"kind":"NATIVE_CSAT","mayForwardReply":true,"interruptsBot":false}'::jsonb
 AND NOT observation.event ? 'senderId' AND NOT observation.event ? 'campaignIntentId'
 AND observation.event->>'remoteMessageId'=job.payload->>'messageId'
 AND observation.remote_conversation_id::text=job.payload->>'conversationId'
 AND job.payload->>'destinationRevision'=observation.destination_revision::text
 AND observation.event->>'nativeCsatContentSha256'=encode(sha256(convert_to(job.payload->'content'->>'text','UTF8')),'hex')
 AND job.payload->'content'->>'type'='TEXT' AND NOT job.payload ? 'attachments'
 AND NOT job.payload ? 'campaignIntentId' AND NOT job.payload ? 'outboundIntentId'
 AND EXISTS(SELECT 1 FROM attendance_owners owner
  JOIN messaging_channels channel ON channel.organization_id=owner.organization_id AND channel.id=owner.channel_id
  JOIN organizations tenant ON tenant.id=owner.organization_id AND tenant.status='ACTIVE'
  JOIN flow_features feature ON feature.organization_id=owner.organization_id AND feature.enabled
  JOIN automation_bindings binding ON binding.organization_id=owner.organization_id AND binding.channel_id=owner.channel_id
   AND binding.automation_id=owner.automation_id AND binding.version=owner.version AND binding.status='ACTIVE'
  JOIN automation_versions version ON version.organization_id=binding.organization_id AND version.automation_id=binding.automation_id AND version.version=binding.version
  WHERE owner.organization_id=conversation.organization_id AND owner.channel_id=conversation.channel_id
   AND owner.executor='BROKER' AND owner.remote_binding_id IS NULL
   AND channel.bot_public_id=owner.automation_id::text AND channel.bot_origin_reference='jrc-automation-v2' AND channel.deleting_at IS NULL
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(version.graph->'nodes') node WHERE node->>'type'='start'
    AND node->'data'->>'nativeCsatAfterResolutionVersion'='1'))`;

export async function mayForwardSupersededNativeCsat(tx:TenantTransaction,input:EnqueueOutgoingInput):Promise<boolean>{
 if(input.source!=='OPERATOR'||input.content.type!=='TEXT'||!input.chatwootReplyProof)return false;
 return Boolean((await tx.query(`SELECT 1 FROM integration_jobs job ${nativeCsatProofJoinsSql}
  WHERE job.organization_id=$1 AND job.id=$2 AND job.lease_token=$3 AND job.status='RUNNING'
   AND job.lease_expires_at>clock_timestamp() AND conversation.id=$4 AND conversation.channel_id=$5
   AND job.payload->'content'=$6::jsonb AND ${nativeCsatProofPredicateSql}`,
  [input.organizationId,input.chatwootReplyProof.jobId,input.chatwootReplyProof.leaseToken,input.conversationId,input.channelId,JSON.stringify(input.content)])).rowCount);
}
