import {canLookUpRoute,canResumeVerifiedRoute,canReuse,previousRoute,rotate} from './permanent-reentry.js';
import {branefN3Scope,branefN3Text,readBranefN3Notice} from './branef-n3-notice.js';
import {configureNativeCsatPlan,independentNativeCsatSql} from './chatwoot-native-csat-proof.js';
import {isDelayedContactMirror} from './chatwoot-delayed-mirror.js';
import {metaInboxClock} from './meta-api-inbox-clock.js';
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseError } from 'pg';
import {inboundNoticesEnabled,readTerminalInboundMedia,unavailableMediaText} from '../messaging/inbound-notices.js';
import {createChatwootGroupWorker} from './chatwoot-group-worker.js';
import { z } from "zod";
import { nativeGreetingEnabled, nativeGreetingText } from './chatwoot-native-greeting.js';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import { createPostgresMessagingRepository } from "../messaging/repository.js";
import { isOrganizationActive } from "../tenancy/operational-limits.js";
import { ChatwootError } from "./chatwoot-client.js";
import {createJobFailureDiagnostic} from './job-failure-diagnostics.js';
import {confirmExpiredStatus} from './confirm-expired-status.js';
import {reviewedMessageHashSql,verifyReviewedContact} from './review-pending-mirror.js';
import { requireApprovedDestination } from './chatwoot-context.js';
import {
  chatwootEnvironment,
  IntegrationError,
  readChatwootAccount,
  readChatwootConnection,
  createChatwootService,
  integrationAudit,
  type ChatwootOptions,
} from "./chatwoot-service.js";
import { MediaError, type BinaryMedia } from "@jrc/providers";
import { registerPendingMedia } from "../messaging/media-store.js";
import type { MessageContent } from "../messaging/types.js";
import { MessagingRepositoryError } from "../messaging/repository.js";
import { lockAttendanceChannel } from '../attendance/repository.js';
import {AttendanceError} from '../attendance/types.js';
import { beginChatwootMirrorAttempt,confirmChatwootMirrorAttempt,failChatwootMirrorAttempt,initializeChatwootAttendanceMap,mayForwardChatwootAttendanceReply,
  type ChatwootObservationScope } from './chatwoot-attendance-store.js';
import type { ChatwootAttendanceEvent } from './chatwoot-attendance-events.js';
import {mayStartIndependentHumanCycle,preparePhysicalConversationCycle} from './chatwoot-conversation-cycle.js';
import {canonicalCampaignRecipient,requireCampaignIntent,verifyCanonicalCampaignMessage} from './chatwoot-campaign-authority.js';
import {guardDirectSource,hasBrokerMirrorMarker,railsDeleted} from './direct-source-policy.js';
import {humanReplyMediaFingerprint,humanReplyRecipientFingerprint,humanReplyResumeScopesSchema,requireCanonicalHumanIntent} from './chatwoot-human-intent.js';
import {lockChatwootDestination} from './chatwoot-destination.js';
import {assertChatwootMirrorContext} from './chatwoot-mirror-context.js';
import {LIVE_INGRESS_PROTOCOL,liveIngressLookup,liveIngressProofSchema,type LiveIngressProof} from './chatwoot-live-ingress.js';
import {selectLiveMirrorProtocol,dispatchNativeLiveMirror,assertRejectedNativeRetry} from './chatwoot-live-dispatch.js';

export const liveMirrorTargetSchema=z.strictObject({
  organizationId:z.uuid(),integrationId:z.uuid(),channelId:z.uuid(),instanceId:z.uuid(),
  origin:z.url().refine(value=>new URL(value).origin===value),accountId:z.number().int().positive(),
  inboxId:z.number().int().positive(),destinationRevision:z.number().int().positive(),credentialRevision:z.number().int().positive(),
});
export type LiveMirrorTarget=z.infer<typeof liveMirrorTargetSchema>;
// This pilot release committed the operation, attempt and POST guard before sending.
// An operator must separately verify that it owned the historical claim being reviewed.
export const preDispatchReviewSchema=z.strictObject({
  jobId:z.uuid(),messageId:z.uuid(),conversationId:z.number().int().positive(),
  writerSha:z.literal('c2d042e9a464713a744de536b55496c4ec338800'),
});
type ScopedMirrorTarget = LiveMirrorTarget & { individualOnly?: true };
export const individualMirrorTargetsSchema = z.array(liveMirrorTargetSchema).min(1).max(32).refine(targets =>
  targets.every(target => target.organizationId === targets[0]?.organizationId) &&
  new Set(targets.map(target => target.integrationId)).size === targets.length &&
  new Set(targets.map(target => target.channelId)).size === targets.length &&
  new Set(targets.map(target => target.inboxId)).size === targets.length, 'Independent inboxes of one organization required');
function pilotBinding(parameter:string, individualOnly=false){
  const p=`${parameter}::jsonb`;
  return `SELECT 1 FROM chatwoot_connections pc JOIN chatwoot_accounts pa ON pa.organization_id=pc.organization_id
    JOIN chatwoot_destinations pd ON pd.organization_id=pa.organization_id AND pd.base_url=pa.base_url
    JOIN messaging_channels ch ON ch.organization_id=pc.organization_id AND ch.id=pc.channel_id
    WHERE pc.organization_id=(${p}->>'organizationId')::uuid AND pc.id=(${p}->>'integrationId')::uuid
      AND pc.channel_id=(${p}->>'channelId')::uuid AND ch.instance_id=(${p}->>'instanceId')::uuid
      AND pa.base_url=${p}->>'origin' AND pa.account_id=(${p}->>'accountId')::bigint AND pc.inbox_id=(${p}->>'inboxId')::bigint
      AND pd.revision=(${p}->>'destinationRevision')::int AND pa.credential_version=(${p}->>'credentialRevision')::int
      AND pc.status='READY' AND pa.status='READY' AND pd.approval_status='APPROVED'
      ${individualOnly?`AND EXISTS(SELECT 1 FROM instances i JOIN chatwoot_connection_health h ON h.organization_id=i.organization_id
        WHERE i.organization_id=pc.organization_id AND i.id=ch.instance_id AND i.status='CONNECTED' AND i.archived_at IS NULL
          AND h.integration_id=pc.id AND h.channel_id=pc.channel_id AND h.identity_enforced AND h.observed_connected
          AND h.approved_fingerprint IS NOT NULL AND h.observed_fingerprint=h.approved_fingerprint AND h.identity_error IS NULL)`:''}`;
}
async function assertPilotBinding(t:TenantTransaction,target:ScopedMirrorTarget){
  // Match assertChatwootMirrorContext, including the final channel lock mode.
  // Receipt reconciliation may enter that guard again in the same transaction.
  await lockChatwootDestination(t,target.organizationId);
  try{await lockAttendanceChannel(t,target.organizationId,target.channelId);}
  catch(error){
    if(error instanceof AttendanceError && error.code==='CHANNEL_NOT_FOUND')throw new IntegrationError('CHATWOOT_LIVE_PILOT_SCOPE_CHANGED',409);
    throw error;
  }
  await verifyPilotConnection(t,target);
}
async function verifyPilotConnection(t:TenantTransaction,target:ScopedMirrorTarget){
  // The destination, instance and channel are already locked in canonical order.
  const result=await t.query(pilotBinding('$1',target.individualOnly)+' FOR SHARE OF pc,pa,pd',[JSON.stringify(target)]);
  if(!result.rowCount)throw new IntegrationError('CHATWOOT_LIVE_PILOT_SCOPE_CHANGED',409);
}
async function tryLockPilotBinding(t:TenantTransaction,target:ScopedMirrorTarget){
  // The inbound producer holds the channel before inserting the message and its
  // mirror job. Yield before taking the connection when that producer is active.
  const channel=await t.query(`SELECT 1 FROM messaging_channels WHERE organization_id=$1
    AND id=$2 AND instance_id=$3 FOR SHARE SKIP LOCKED`,[target.organizationId,target.channelId,target.instanceId]);
  if(!channel.rowCount)return false;
  // Claims only update non-key columns. KEY SHARE taken by the mirror job FK
  // remains compatible, and other claimants still skip this connection.
  const binding=await t.query(pilotBinding('$1',target.individualOnly)+' FOR NO KEY UPDATE OF pc SKIP LOCKED FOR SHARE OF pa,pd SKIP LOCKED',[JSON.stringify(target)]);
  return Boolean(binding.rowCount);
}
interface Job {
  mirrorLane?: ScopedMirrorTarget;
  id: string;
  organization_id: string;
  integration_id: string;
  kind: "CHATWOOT_REPLY" | "MIRROR_MESSAGE";
  message_id: string | null;
  created_at: Date;
  attempts: number;
  lease_token: string;
  payload: Record<string, unknown>;
}
interface ConversationMap {
  contact_id: string;
  source_id: string;
  remote_conversation_id: string;
}
const replySchema = z
  .object({
    attendanceObservationId:z.string().uuid().optional(),
    campaignIntentId:z.uuid().optional(),
    outboundIntentId:z.uuid().optional(),
    newCycleAdmission:z.literal(1).optional(),
    nativeGreeting:z.literal(true).optional(),
    n3Return:z.literal(true).optional(),
    attendanceKind:z.enum(['HUMAN_PUBLIC','EXTERNAL_BOT','AUTOMATED_REPLY','NATIVE_CSAT']).optional(),
    destinationRevision:z.number().int().positive().optional(),
    messageId: z.number().int().positive(),
    conversationId: z.number().int().positive(),
    content: z
      .object({ type: z.literal("TEXT"), text: z.string().min(1).max(4096) })
      .optional(),
    caption: z.string().max(4096).optional(),
    attachments: z
      .array(
        z.object({
          id: z.number().int().positive(),
          kind: z.enum(["image", "audio", "video", "document"]),
        }),
      )
      .min(1)
      .max(10)
      .optional(),
  })
  .refine((x) => Boolean(x.content) !== Boolean(x.attachments));

export function createChatwootWorker(options: ChatwootOptions) {
  const env = chatwootEnvironment(options),
    repo = createPostgresMessagingRepository(),
    tx = options.transact;
  const replyResumeScopes=humanReplyResumeScopesSchema.parse(options.humanReplyResumeScopes??[]);
  // Only parsed UUIDs and timestamps enter this SQL expression.
  const scopedReplyResume=replyResumeScopes.map(scope=>`(j.integration_id='${scope.integrationId}'::uuid AND
    (j.created_at>=to_timestamp(${Date.parse(scope.activeAfter)/1000}) OR
      j.id IN (${scope.pendingJobIds.map(id=>`'${id}'::uuid`).join(',')||'NULL'})))`).join(' OR ')||'false';
  // An uncertain mirror must fence its contact, including later physical cycles,
  // without stopping inbound mirrors for unrelated contacts. Only a separately
  // authenticated campaign or canonical durable human intent with an exact
  // current map can pass a proven unrelated mirror. An incoming mirror in that
  // exact human-controlled conversation can remain uncertain while a separately
  // proven human intent is dispatched once; the mirror itself is never retried.
  // Legacy replies and ambiguous context stay stopped; the uncertain operation
  // itself is never replayed.
  // Both claim queries use the same predicate so a blocked connection cannot
  // starve another connection that has eligible work.
  const independentCampaignReply = `j.kind='CHATWOOT_REPLY' AND j.payload->>'attendanceKind'='AUTOMATED_REPLY' AND EXISTS(
    SELECT 1 FROM chatwoot_campaign_intents intent
    JOIN chatwoot_conversations campaign_map ON campaign_map.organization_id=intent.organization_id
      AND campaign_map.integration_id=intent.integration_id AND campaign_map.remote_conversation_id=intent.remote_conversation_id
      AND campaign_map.contact_id=intent.remote_contact_id AND campaign_map.source_id=intent.recipient_source_id
    JOIN messaging_conversations campaign_conversation ON campaign_conversation.organization_id=campaign_map.organization_id
      AND campaign_conversation.id=campaign_map.conversation_id AND campaign_conversation.channel_id=intent.channel_id
      AND campaign_conversation.remote_conversation_key IS NULL
    JOIN messaging_contacts recipient ON recipient.organization_id=campaign_conversation.organization_id
      AND recipient.id=campaign_conversation.contact_id AND recipient.external_id=substring(intent.recipient_phone from 2)
    JOIN chatwoot_attendance_observations observation ON observation.organization_id=intent.organization_id
      AND observation.integration_id=intent.integration_id AND observation.channel_id=intent.channel_id
      AND observation.account_id=intent.account_id AND observation.inbox_id=intent.inbox_id
      AND observation.destination_revision=intent.destination_revision AND observation.credential_revision=intent.credential_version
      AND observation.remote_conversation_id=intent.remote_conversation_id AND observation.id::text=j.payload->>'attendanceObservationId'
      AND observation.disposition IN ('APPLIED','WAITING_MAP') AND observation.event->>'kind'='AUTOMATED_REPLY'
      AND observation.event->>'campaignIntentId'=intent.id::text AND observation.event->>'senderId'=intent.actor_id
      AND observation.event->>'remoteMessageId'=intent.remote_message_id::text
      AND observation.event->>'remoteConversationId'=intent.remote_conversation_id::text
    WHERE intent.organization_id=j.organization_id AND intent.integration_id=j.integration_id AND intent.channel_id=c.channel_id
      AND intent.inbox_id=c.inbox_id AND intent.id::text=j.payload->>'campaignIntentId'
      AND intent.remote_message_id::text=j.payload->>'messageId' AND intent.remote_conversation_id::text=j.payload->>'conversationId'
      AND intent.destination_revision::text=j.payload->>'destinationRevision'
      AND (intent.local_conversation_id IS NULL OR intent.local_conversation_id=campaign_conversation.id)
      AND campaign_intent_authorized(intent.organization_id,intent.id,false)
      AND NOT EXISTS(SELECT 1 FROM integration_jobs blocked
        LEFT JOIN messaging_messages blocked_message ON blocked_message.organization_id=blocked.organization_id
          AND blocked_message.id=blocked.message_id AND blocked_message.channel_id=c.channel_id
        LEFT JOIN messaging_conversations blocked_conversation ON blocked_conversation.organization_id=blocked_message.organization_id
          AND blocked_conversation.id=blocked_message.conversation_id AND blocked_conversation.channel_id=blocked_message.channel_id
        WHERE blocked.organization_id=j.organization_id AND blocked.integration_id=j.integration_id AND blocked.status='UNKNOWN'
          AND (blocked.kind<>'MIRROR_MESSAGE' OR blocked.payload->>'operation' IS DISTINCT FROM 'SEND_MESSAGE'
            OR blocked_conversation.contact_id IS NULL OR blocked_conversation.contact_id=campaign_conversation.contact_id
            OR NOT EXISTS(SELECT 1 FROM chatwoot_conversations blocked_map
              WHERE blocked_map.organization_id=blocked.organization_id AND blocked_map.integration_id=blocked.integration_id
                AND blocked_map.conversation_id=blocked_conversation.id
                AND blocked_map.remote_conversation_id::text=blocked.payload->>'conversationId'))))`;
  // Only the new durable human-intent protocol can isolate an uncertain mirror.
  // Legacy replies have no such proof and retain the integration-wide fence.
  const unrelatedPreOperationMirror = `(${scopedReplyResume}) AND blocked.kind='MIRROR_MESSAGE' AND blocked.attempts=1
    AND blocked.last_error='INTEGRATION_PROCESSING_FAILED' AND NOT (blocked.payload ?| ARRAY['operation','preDispatchRecovery','liveIngressProof','reviewedInboxTarget'])
    AND blocked_message.direction='INCOMING' AND blocked_message.source='CONTACT' AND NOT blocked_message.is_historical
    AND COALESCE(blocked_message.upstream_message_id,'')<>'' AND blocked_conversation.recipient_kind='INDIVIDUAL'
    AND blocked_conversation.contact_id<>human_conversation.contact_id
    AND EXISTS(SELECT 1 FROM chatwoot_conversations saved
      JOIN messaging_channels ch ON ch.organization_id=saved.organization_id AND ch.id=c.channel_id
      WHERE saved.organization_id=blocked.organization_id AND saved.integration_id=blocked.integration_id
        AND saved.conversation_id=blocked_conversation.id AND saved.remote_conversation_id<>human_map.remote_conversation_id
        AND saved.contact_id<>human_map.contact_id AND ch.instance_id IS NOT NULL
        AND blocked.payload->'admittedInboxTarget' @> jsonb_build_object(
          'revision',human_destination.revision,'account',human_account.account_id::text,'inbox',c.inbox_id::text,'instance',ch.instance_id,
          'conversation',saved.remote_conversation_id::text,'contact',saved.contact_id::text,
          'sourceHash',encode(sha256(convert_to(saved.source_id,'UTF8')),'hex')))
    AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=blocked.organization_id
      AND a.integration_id=blocked.integration_id AND a.message_id=blocked.message_id)
    AND NOT EXISTS(SELECT 1 FROM chatwoot_messages m WHERE m.organization_id=blocked.organization_id
      AND m.integration_id=blocked.integration_id AND m.message_id=blocked.message_id)`;
  // Compare typed keys first so PostgreSQL can probe the observation and conversation
  // indexes. Keep the canonical text checks: a legacy or malformed value must neither
  // acquire a new meaning nor abort reservations for the remaining jobs.
  const independentHumanReply = `j.kind='CHATWOOT_REPLY' AND j.payload->>'attendanceKind'='HUMAN_PUBLIC' AND EXISTS(
    SELECT 1 FROM chatwoot_conversations human_map
    JOIN messaging_conversations human_conversation ON human_conversation.organization_id=human_map.organization_id
      AND human_conversation.id=human_map.conversation_id AND human_conversation.channel_id=c.channel_id
      AND human_conversation.remote_conversation_key IS NULL AND human_conversation.recipient_kind='INDIVIDUAL'
    JOIN chatwoot_accounts human_account ON human_account.organization_id=human_map.organization_id AND human_account.status='READY'
    JOIN chatwoot_destinations human_destination ON human_destination.organization_id=human_account.organization_id
      AND human_destination.base_url=human_account.base_url AND human_destination.approval_status='APPROVED'
    JOIN chatwoot_attendance_observations human_observation ON human_observation.organization_id=human_map.organization_id
      AND human_observation.integration_id=human_map.integration_id AND human_observation.channel_id=c.channel_id
      AND human_observation.conversation_id=human_conversation.id AND human_observation.remote_conversation_id=human_map.remote_conversation_id
      AND human_observation.account_id=human_account.account_id AND human_observation.inbox_id=c.inbox_id
      AND human_observation.destination_revision=human_destination.revision AND human_observation.credential_revision=human_account.credential_version
      AND human_observation.id=CASE WHEN pg_input_is_valid(j.payload->>'attendanceObservationId','uuid')
        THEN (j.payload->>'attendanceObservationId')::uuid END
      AND human_observation.id::text=j.payload->>'attendanceObservationId' AND human_observation.disposition='APPLIED'
      AND human_observation.event->>'kind'='HUMAN_PUBLIC' AND human_observation.event->>'mayForwardReply'='true'
      AND human_observation.event->>'outboundIntentId'=j.payload->>'outboundIntentId'
      AND human_observation.event->>'remoteMessageId'=j.payload->>'messageId'
      AND human_observation.event->>'remoteConversationId'=j.payload->>'conversationId'
    WHERE human_map.organization_id=j.organization_id AND human_map.integration_id=j.integration_id
      AND human_map.remote_conversation_id=CASE WHEN pg_input_is_valid(j.payload->>'conversationId','bigint')
        THEN (j.payload->>'conversationId')::bigint END
      AND human_map.remote_conversation_id::text=j.payload->>'conversationId'
      AND human_destination.revision::text=j.payload->>'destinationRevision'
      AND j.payload->>'outboundIntentId' IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM integration_jobs blocked
        LEFT JOIN messaging_messages blocked_message ON blocked_message.organization_id=blocked.organization_id
          AND blocked_message.id=blocked.message_id AND blocked_message.channel_id=c.channel_id
        LEFT JOIN messaging_conversations blocked_conversation ON blocked_conversation.organization_id=blocked_message.organization_id
          AND blocked_conversation.id=blocked_message.conversation_id AND blocked_conversation.channel_id=blocked_message.channel_id
        WHERE blocked.organization_id=j.organization_id AND blocked.integration_id=j.integration_id AND blocked.status='UNKNOWN'
          AND (${unrelatedPreOperationMirror}) IS NOT TRUE
          AND (blocked.kind<>'MIRROR_MESSAGE' OR blocked.payload->>'operation' IS DISTINCT FROM 'SEND_MESSAGE'
            OR blocked_conversation.contact_id IS NULL
            OR (blocked_conversation.contact_id=human_conversation.contact_id AND NOT EXISTS(
              SELECT 1 FROM chatwoot_mirror_attempts incoming_attempt
              JOIN chatwoot_attendance_controls human_control ON human_control.organization_id=incoming_attempt.organization_id
                AND human_control.channel_id=incoming_attempt.channel_id AND human_control.integration_id=incoming_attempt.integration_id
                AND human_control.destination_revision=incoming_attempt.destination_revision
                AND human_control.account_id=incoming_attempt.account_id AND human_control.inbox_id=incoming_attempt.inbox_id
                AND human_control.conversation_id=incoming_attempt.conversation_id
                AND human_control.remote_conversation_id=incoming_attempt.remote_conversation_id
                AND human_control.cycle=incoming_attempt.cycle AND human_control.state='HUMAN'
              WHERE incoming_attempt.organization_id=blocked.organization_id AND incoming_attempt.job_id=blocked.id
                AND incoming_attempt.integration_id=j.integration_id AND incoming_attempt.channel_id=c.channel_id
                AND incoming_attempt.destination_revision=human_destination.revision
                AND incoming_attempt.account_id=human_account.account_id AND incoming_attempt.inbox_id=c.inbox_id
                AND incoming_attempt.message_id=blocked.message_id AND incoming_attempt.state='UNKNOWN'
                AND incoming_attempt.remote_message_id IS NULL AND incoming_attempt.cycle=human_observation.cycle
                AND incoming_attempt.conversation_id=human_conversation.id
                AND incoming_attempt.remote_conversation_id=human_map.remote_conversation_id
                AND incoming_attempt.remote_conversation_id::text=blocked.payload->>'conversationId'
                AND blocked_conversation.id=human_conversation.id
                AND blocked_message.direction='INCOMING' AND blocked_message.source='CONTACT'))
            OR NOT EXISTS(SELECT 1 FROM chatwoot_conversations blocked_map
              WHERE blocked_map.organization_id=blocked.organization_id AND blocked_map.integration_id=blocked.integration_id
                AND blocked_map.conversation_id=blocked_conversation.id
                AND blocked_map.remote_conversation_id::text=blocked.payload->>'conversationId'))))`;
  // Returning a provider receipt to the exact central message is an idempotent
  // PATCH, not another message POST. Require the successful durable human reply
  // and its current map so an uncertain inbound copy cannot hide delivery state.
  // CASE keeps the expensive receipt joins out of the inbound-contact path even
  // when the optimizer reorders predicates. Authorization still uses the full proof.
  const provenHumanStatus = `j.kind='MIRROR_MESSAGE' AND
    (j.payload->>'operation' IS NULL OR j.payload->>'operation'='UPDATE_STATUS') AND CASE WHEN EXISTS(
      SELECT 1 FROM messaging_messages candidate WHERE candidate.organization_id=j.organization_id
        AND candidate.id=j.message_id AND candidate.channel_id=c.channel_id
        AND candidate.direction='OUTGOING' AND candidate.source='OPERATOR' AND NOT candidate.is_historical
    ) THEN EXISTS(
      SELECT 1 FROM messaging_messages status_message
      JOIN chatwoot_messages status_map ON status_map.organization_id=status_message.organization_id
        AND status_map.message_id=status_message.id AND status_map.integration_id=j.integration_id
      JOIN chatwoot_conversations status_conversation ON status_conversation.organization_id=status_message.organization_id
        AND status_conversation.conversation_id=status_message.conversation_id AND status_conversation.integration_id=j.integration_id
      JOIN integration_jobs human_reply ON human_reply.organization_id=j.organization_id AND human_reply.integration_id=j.integration_id
        AND human_reply.kind='CHATWOOT_REPLY' AND human_reply.status='SUCCEEDED'
        AND human_reply.payload->>'attendanceKind'='HUMAN_PUBLIC' AND human_reply.payload->>'outboundIntentId' IS NOT NULL
        AND human_reply.payload->>'messageId'=status_map.remote_message_id::text
        AND human_reply.payload->>'conversationId'=status_conversation.remote_conversation_id::text
      JOIN chatwoot_messages first_status_map ON first_status_map.organization_id=human_reply.organization_id
        AND first_status_map.integration_id=human_reply.integration_id AND first_status_map.message_id=human_reply.message_id
        AND first_status_map.remote_message_id=status_map.remote_message_id
      JOIN messaging_messages first_status_message ON first_status_message.organization_id=human_reply.organization_id
        AND first_status_message.id=human_reply.message_id AND first_status_message.channel_id=c.channel_id
        AND first_status_message.conversation_id=status_message.conversation_id
        AND first_status_message.direction='OUTGOING' AND first_status_message.source='OPERATOR' AND first_status_message.is_historical=false
      JOIN chatwoot_accounts status_account ON status_account.organization_id=j.organization_id AND status_account.status='READY'
      JOIN chatwoot_destinations status_destination ON status_destination.organization_id=status_account.organization_id
        AND status_destination.base_url=status_account.base_url AND status_destination.approval_status='APPROVED'
        AND status_destination.revision::text=human_reply.payload->>'destinationRevision'
      WHERE status_message.organization_id=j.organization_id AND status_message.id=j.message_id
        AND status_message.channel_id=c.channel_id AND status_message.direction='OUTGOING' AND status_message.source='OPERATOR'
        AND status_message.is_historical=false AND (status_message.state='FAILED'
          OR status_message.state IN ('SENT','DELIVERED','READ') AND status_message.upstream_message_id IS NOT NULL)) ELSE false END`;
  // This permits canonical reads for a newly admitted human intent. No
  // physical enqueue is possible without proving the contact under lock.
  const waitingHumanCycle = `j.kind='CHATWOOT_REPLY' AND j.payload->>'newCycleAdmission'='1'
    AND j.payload->>'attendanceKind'='HUMAN_PUBLIC' AND EXISTS(
      SELECT 1 FROM chatwoot_attendance_observations o
      JOIN chatwoot_accounts a ON a.organization_id=o.organization_id AND a.status='READY' AND a.account_id=o.account_id
        AND a.credential_version=o.credential_revision
      JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
        AND d.approval_status='APPROVED' AND d.revision=o.destination_revision
      WHERE o.organization_id=j.organization_id AND o.integration_id=j.integration_id AND o.channel_id=c.channel_id
        AND o.inbox_id=c.inbox_id AND o.event_key='message:'||(j.payload->>'messageId')
        AND o.id::text=j.payload->>'attendanceObservationId' AND o.remote_conversation_id::text=j.payload->>'conversationId'
        AND o.destination_revision::text=j.payload->>'destinationRevision' AND o.event->>'newCycleAdmission'='1'
        AND o.event->>'kind'='HUMAN_PUBLIC' AND o.event->>'mayForwardReply'='true'
        AND o.event->>'outboundIntentId'=j.payload->>'outboundIntentId'
        AND o.disposition='WAITING_MAP' AND o.conversation_id IS NULL AND o.cycle IS NULL)`;
  const inboxTarget = "COALESCE(j.payload->'admittedInboxTarget',j.payload->'reviewedInboxTarget')";
  const dueJob = `j.status IN ('PENDING','HISTORY_PENDING') AND j.available_at<=now()
    AND j.payload->>'historySyncVersion' IS DISTINCT FROM '2'
    AND (NOT (j.payload ? 'reviewedStatusLeader') OR EXISTS (
      SELECT 1 FROM integration_jobs leader
      JOIN chatwoot_mirror_attempts receipt ON receipt.organization_id=leader.organization_id
        AND receipt.integration_id=leader.integration_id AND receipt.job_id=leader.id AND receipt.message_id=leader.message_id
      JOIN chatwoot_messages mapped ON mapped.organization_id=receipt.organization_id AND mapped.integration_id=receipt.integration_id
        AND mapped.message_id=receipt.message_id AND mapped.remote_message_id=receipt.remote_message_id
      WHERE leader.organization_id=j.organization_id AND leader.integration_id=j.integration_id AND leader.message_id=j.message_id
        AND leader.dedupe_key IN ('message:'||j.message_id::text||':SENT','message:'||j.message_id::text||':DELIVERED','message:'||j.message_id::text||':READ')
        AND leader.id::text=j.payload->>'reviewedStatusLeader' AND leader.status='SUCCEEDED'
        AND (leader.payload->'reviewedInboxTarget'=j.payload->'reviewedInboxTarget'
          OR (leader.payload->'admittedInboxTarget'=j.payload->'admittedInboxTarget'
            AND leader.payload->'qrObservationId'=j.payload->'qrObservationId'))
        AND leader.payload->>'mirrorProtocol'='jrc-live-ingress/1' AND leader.payload->'liveIngressProof'->>'attempt_id'=receipt.id::text
        AND receipt.state='CONFIRMED' AND receipt.channel_id=c.channel_id))`;
  const noUnknown = (org: string) => `NOT EXISTS(SELECT 1 FROM integration_jobs blocked WHERE blocked.organization_id=j.organization_id
      AND blocked.integration_id=j.integration_id AND blocked.status='UNKNOWN' AND ${outsidePausedGroups(org,'blocked')})`;
  const firstQrObservation = `EXISTS(SELECT 1 FROM qr_outbound_observations observation
    JOIN messaging_messages fact ON fact.organization_id=observation.organization_id AND fact.id=observation.message_id
      AND fact.channel_id=observation.channel_id AND fact.conversation_id=observation.conversation_id
    JOIN messaging_conversations cv ON cv.organization_id=fact.organization_id AND cv.id=fact.conversation_id
    JOIN messaging_contacts ct ON ct.organization_id=cv.organization_id AND ct.id=cv.contact_id
    WHERE observation.organization_id=j.organization_id AND observation.id=CASE
      WHEN j.payload->>'qrObservationId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN (j.payload->>'qrObservationId')::uuid END
      AND fact.id=j.message_id AND fact.channel_id=c.channel_id AND fact.provider_scope='' AND observation.provider_scope=''
      AND fact.upstream_message_id=observation.provider_message_id AND fact.direction='OUTGOING' AND fact.source='EXTERNAL_OBSERVED'
      AND fact.state IN ('SENT','DELIVERED','READ') AND NOT fact.is_historical AND cv.recipient_kind='INDIVIDUAL'
      AND observation.disposition='EXTERNAL_OBSERVED' AND NOT observation.blocking AND observation.content=fact.content
      AND chatwoot_channel_identity_ready(j.organization_id,c.channel_id)
      AND encode(sha256(convert_to(observation.provider_message_id,'UTF8')),'hex')=j.payload->'admittedInboxTarget'->>'providerHash'
      AND encode(sha256(convert_to(ct.external_id,'UTF8')),'hex')=j.payload->'admittedInboxTarget'->>'phoneHash')`;
  const independentMirror = `j.kind='MIRROR_MESSAGE' AND EXISTS(
      SELECT 1 FROM messaging_messages candidate_message
      JOIN messaging_conversations candidate_conversation ON candidate_conversation.organization_id=candidate_message.organization_id
        AND candidate_conversation.channel_id=candidate_message.channel_id AND candidate_conversation.id=candidate_message.conversation_id
      WHERE candidate_message.organization_id=j.organization_id AND candidate_message.id=j.message_id AND candidate_message.channel_id=c.channel_id
        AND NOT EXISTS(SELECT 1 FROM integration_jobs blocked
          LEFT JOIN messaging_messages blocked_message ON blocked_message.organization_id=blocked.organization_id
            AND blocked_message.id=blocked.message_id AND blocked_message.channel_id=c.channel_id
          LEFT JOIN messaging_conversations blocked_conversation ON blocked_conversation.organization_id=blocked_message.organization_id
            AND blocked_conversation.channel_id=blocked_message.channel_id AND blocked_conversation.id=blocked_message.conversation_id
          WHERE blocked.organization_id=j.organization_id AND blocked.integration_id=j.integration_id AND blocked.status='UNKNOWN'
             AND (blocked_conversation.contact_id IS NULL OR blocked_conversation.contact_id=candidate_conversation.contact_id)
             AND NOT EXISTS (
               SELECT 1 FROM chatwoot_mirror_attempts attempt
               JOIN chatwoot_conversations map ON map.organization_id=attempt.organization_id AND map.integration_id=attempt.integration_id
                 AND map.conversation_id=attempt.conversation_id AND map.remote_conversation_id=attempt.remote_conversation_id
               WHERE ${inboxTarget} IS NOT NULL AND candidate_conversation.recipient_kind='INDIVIDUAL'
                 AND ((candidate_message.direction='INCOMING' AND candidate_message.source='CONTACT')
                   OR (candidate_message.direction='OUTGOING' AND candidate_message.source='EXTERNAL_OBSERVED'
                     AND (j.payload ? 'reviewedInboxTarget' OR (j.payload ? 'qrObservationId' AND ${firstQrObservation}
                       AND blocked_message.upstream_message_id<>'' AND blocked_message.upstream_message_id !~ '[[:space:][:cntrl:]]'
                       AND blocked_message.upstream_message_id<>candidate_message.upstream_message_id)))) AND NOT candidate_message.is_historical
                 AND candidate_message.upstream_message_id IS NOT NULL AND blocked.message_id<>j.message_id
                 AND blocked.kind='MIRROR_MESSAGE' AND blocked.payload->>'operation'='SEND_MESSAGE'
                 AND NOT blocked_message.is_historical AND (
                   (blocked_message.direction='INCOMING' AND blocked_message.source='CONTACT')
                   OR (blocked_message.direction='OUTGOING' AND blocked_message.source='EXTERNAL_OBSERVED'
                     AND blocked_message.state IN ('SENT','DELIVERED','READ')
                     AND attempt.state='UNKNOWN' AND attempt.transport='BROKER_TRANSPORT'
                     AND attempt.remote_conversation_id::text=blocked.payload->>'conversationId'
                     AND length(blocked_message.upstream_message_id)>0 AND blocked_message.upstream_message_id !~ '[[:space:][:cntrl:]]'
                     AND length(candidate_message.upstream_message_id)>0 AND candidate_message.upstream_message_id !~ '[[:space:][:cntrl:]]'
                     AND blocked_message.upstream_message_id<>candidate_message.upstream_message_id
                     AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts conflicting WHERE conflicting.organization_id=attempt.organization_id
                       AND conflicting.integration_id=attempt.integration_id AND conflicting.job_id=attempt.job_id
                       AND conflicting.id<>attempt.id AND conflicting.state IN ('UNKNOWN','DISPATCHED','CONFIRMED'))))
                 AND blocked_conversation.id=candidate_conversation.id
                 AND attempt.organization_id=j.organization_id AND attempt.integration_id=j.integration_id
                 AND attempt.job_id=blocked.id AND attempt.message_id=blocked.message_id AND attempt.channel_id=c.channel_id
                 AND attempt.conversation_id=candidate_conversation.id AND attempt.state IN ('DISPATCHED','UNKNOWN')
                 AND attempt.remote_message_id IS NULL
                 AND attempt.remote_conversation_id::text=${inboxTarget}->>'conversation'
                 AND attempt.account_id::text=${inboxTarget}->>'account'
                 AND attempt.inbox_id::text=${inboxTarget}->>'inbox'
                 AND attempt.destination_revision::text=${inboxTarget}->>'revision')))`;
  const heldIntegrations = [...(options.directTransportReviewIntegrations ?? [])];
  const guardedIntegrations = [...new Set([...heldIntegrations,...(options.directSourceGuardIntegrations ?? [])])];
  // The ordinary reply key contains the destination revision. A later callback for
  // the same Rails row can have a new key while its original is still under review.
  const outsideFrozenCohort = (guarded: string) => `(j.kind<>'CHATWOOT_REPLY' OR NOT(j.integration_id=ANY(${guarded}::uuid[])) OR NOT EXISTS (
    SELECT 1 FROM chatwoot_accounts target JOIN chatwoot_destinations d ON d.organization_id=target.organization_id AND d.base_url=target.base_url
    CROSS JOIN LATERAL generate_series(1,d.revision) rev(n)
    JOIN integration_jobs original ON original.organization_id=target.organization_id AND original.integration_id=j.integration_id
      AND original.dedupe_key=concat_ws(':','reply',rev.n,target.account_id,c.inbox_id,j.payload->>'messageId')
    WHERE target.organization_id=j.organization_id
      AND original.kind='CHATWOOT_REPLY' AND original.status='PENDING' AND original.available_at='infinity'
      AND original.payload->>'messageId'=j.payload->>'messageId'
      AND original.payload->'frozenReply' @> jsonb_build_object('version',1,'origin',target.base_url,'accountId',target.account_id,'inboxId',c.inbox_id)))`;
  // The three queue scans bind j.organization_id to $1. Build the blocked
  // integration set once per statement instead of probing the same UNKNOWN
  // rows for every due job. Dispatch still uses the locked per-job check.
  const queueClear = (org:string) => `j.integration_id NOT IN (
    SELECT blocked.integration_id FROM integration_jobs blocked
    WHERE blocked.organization_id=$1 AND blocked.status='UNKNOWN'
      AND blocked.integration_id IS NOT NULL AND ${outsidePausedGroups(org,'blocked')})`;
  const surveyScope = (org:string) => {
    const scope=process.env.BRANEF_PERMANENT_REENTRY_SCOPE;
    return scope?.startsWith(org+'/')?[scope]:[];
  };
  const eligibleJob = (org:string,parameter:'$4'|'$5'|'$7') => `${dueJob} AND (${queueClear(org)} OR (${independentMirror})
    OR (${independentCampaignReply}) OR (${independentHumanReply}) OR (${waitingHumanCycle}) OR (${provenHumanStatus})
    ${surveyScope(org).length?`OR (${independentNativeCsatSql(parameter)})`:''})`;
  const claimPriority = `CASE WHEN j.payload->>'historical'='true' THEN 2
          WHEN (j.payload ? 'reviewedInboxTarget')=(c.live_claims_since_review>=3) THEN 0 ELSE 1 END`;
  const claimOrder=`${claimPriority},j.created_at,j.id`;
  // Start with mapped individual text. Bootstrap, historical reviews, group
  // policy, media and replies keep their normal worker and dependency gates.
  const mappedIndividualText = (source:string) => `j.kind='MIRROR_MESSAGE' AND j.payload ? 'admittedInboxTarget' AND j.payload->>'historical' IS DISTINCT FROM 'true'
    AND NOT (j.payload ? 'reviewedInboxTarget') AND j.last_error IS DISTINCT FROM 'CHATWOOT_NATIVE_RECEIPT_REQUIRED'
    AND EXISTS(SELECT 1 FROM messaging_messages m JOIN messaging_conversations cv
      ON cv.organization_id=m.organization_id AND cv.id=m.conversation_id AND cv.channel_id=m.channel_id
      JOIN chatwoot_conversations map ON map.organization_id=m.organization_id AND map.conversation_id=cv.id AND map.integration_id=j.integration_id
      JOIN messaging_channels ch ON ch.organization_id=m.organization_id AND ch.id=m.channel_id
      JOIN chatwoot_accounts account ON account.organization_id=m.organization_id
      JOIN chatwoot_destinations dest ON dest.organization_id=account.organization_id AND dest.base_url=account.base_url
      WHERE m.organization_id=j.organization_id AND m.id=j.message_id AND m.channel_id=c.channel_id
        AND (${source}) AND NOT m.is_historical AND cv.recipient_kind='INDIVIDUAL'
        AND m.content->>'type'='TEXT' AND j.payload->'admittedInboxTarget' @> jsonb_build_object(
          'revision',dest.revision,'account',account.account_id::text,'inbox',c.inbox_id::text,'instance',ch.instance_id,
          'conversation',map.remote_conversation_id::text,'contact',map.contact_id::text,
          'sourceHash',encode(sha256(convert_to(map.source_id,'UTF8')),'hex')))`;
  const contactText = "m.direction='INCOMING' AND m.source='CONTACT'";
  const liveText = mappedIndividualText(contactText);
  const admittedIndividual = mappedIndividualText(`(${contactText}) OR (j.payload ? 'qrObservationId' AND ${firstQrObservation})`);
  function outsidePausedGroups(org: string, job: 'j' | 'busy' | 'blocked') {
    if (!options.groupPausedOrganizations?.has(org)) return 'true';
    return `NOT EXISTS (
      SELECT 1 FROM messaging_messages gm
      JOIN messaging_conversations gc ON gc.organization_id=gm.organization_id AND gc.id=gm.conversation_id
      WHERE gm.organization_id=${job}.organization_id AND gm.id=${job}.message_id AND gc.recipient_kind='GROUP'
    ) AND NOT EXISTS (
      SELECT 1 FROM chatwoot_conversations map
      JOIN messaging_conversations gc ON gc.organization_id=map.organization_id AND gc.id=map.conversation_id
      WHERE ${job}.kind='CHATWOOT_REPLY' AND map.organization_id=${job}.organization_id
        AND map.integration_id=${job}.integration_id AND gc.recipient_kind='GROUP'
        AND map.remote_conversation_id=CASE WHEN ${job}.payload->>'conversationId' ~ '^[0-9]{1,16}$'
          THEN (${job}.payload->>'conversationId')::bigint END
    )`;
  }

  async function reserveQueueWork<T>(
    org: string,
    stage: 'claim' | 'native-receipt',
    work: (t: TenantTransaction) => Promise<T>,
  ): Promise<T | undefined> {
    let contention: DatabaseError | undefined;
    const started = performance.now();
    try {
      return await tx(org, async (t) => {
        // These short-lived queue statements have many alternative proofs.
        // Compiling every branch per reservation can consume the entire lease
        // budget before any row is claimed. Keep settings transaction-local.
        await t.query("SELECT set_config('lock_timeout','1s',true),set_config('statement_timeout','5s',true),set_config('jit','off',true)");
        try {
          return await work(t);
        } catch (error) {
          if (error instanceof DatabaseError &&
              (error.code === '55P03' || error.code === '40P01' ||
                (error.code === '57014' && error.message === 'canceling statement due to statement timeout'))) {
            contention = error;
          }
          throw error;
        }
      });
    } catch (error) {
      // Only defer failures inside the reservation body after a successful rollback.
      if (contention === undefined || error !== contention) throw error;
      if (contention.code !== '55P03' || contention.message === 'canceling statement due to lock timeout') {
        console.warn('CHATWOOT_QUEUE_RESERVATION_DEFERRED', {
          stage,
          sqlstate: contention.code,
          durationMs: Math.round(performance.now() - started),
        });
      }
      return undefined;
    }
  }

  async function claim(org: string, target?:ScopedMirrorTarget, liveIntegration?:string): Promise<Job | undefined> {
    const laneText=target?.individualOnly?admittedIndividual:liveText;
    const mirrorIntegration=target?.integrationId,mirrorsOnly=target!==undefined;
    const pinned=mirrorIntegration??(liveIntegration?z.uuid().parse(liveIntegration):undefined);
    return reserveQueueWork(org, 'claim', async (t) => {
      const liveFilter=liveIntegration?" AND j.status='PENDING' AND j.payload->>'historical' IS DISTINCT FROM 'true' ":"";
      // Empty individual inboxes should not lock the channel/account needed
      // by ingress. Keep expired leases in the normal recovery path below.
      if(target&&!(await t.query(`SELECT 1 FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2
        AND ((status IN ('PENDING','HISTORY_PENDING') AND available_at<=now() AND payload->>'historySyncVersion' IS DISTINCT FROM '2')
          OR (status='RUNNING' AND lease_expires_at<now())) LIMIT 1`,[org,pinned])).rowCount)return;
      const pilotActive=target?await isOrganizationActive(t,org):undefined;
      if(target&&!await tryLockPilotBinding(t,target))return;
      // An expired POST might have succeeded remotely. Replies are local, idempotent transactions.
      if(!liveIntegration) await t.query(
        `UPDATE integration_jobs j SET status=CASE WHEN payload->>'historical'='true' AND payload->>'operation'='IMPORT_HISTORY' THEN 'HISTORY_PENDING' WHEN kind='CHATWOOT_REPLY' THEN 'PENDING' ELSE 'UNKNOWN' END,
        lease_token=NULL,lease_expires_at=NULL,last_error='WORKER_LEASE_EXPIRED',updated_at=now()
        WHERE organization_id=$1 AND status='RUNNING' AND lease_expires_at<now()
          AND ${outsidePausedGroups(org,'j')}
          ${mirrorsOnly?`AND j.integration_id=$2 AND EXISTS(SELECT 1 FROM chatwoot_connections c WHERE c.organization_id=j.organization_id
            AND c.id=j.integration_id AND ${laneText})`:''}`,
        mirrorsOnly?[org,mirrorIntegration]:[org],
      );
      // This is only a negative hint. Keep the locked eligibility and ordering
      // checks below, including after recovery of expired leases. Use the
      // existing (organization_id,status,available_at,created_at) index.
      if (pilotActive === false) return;
      const scoped=!mirrorsOnly&&surveyScope(org).length>0;
      const noReplies=`NOT EXISTS(SELECT 1 FROM integration_jobs r WHERE r.organization_id=$1
        AND r.status IN ('PENDING','HISTORY_PENDING') AND r.available_at<=now() AND r.kind<>'MIRROR_MESSAGE'
        AND r.payload->>'historySyncVersion' IS DISTINCT FROM '2')`;
      const ready = await t.query<{ready:boolean;only_mirrors:boolean}>(
        `SELECT ${mirrorsOnly?'':'tenant_is_active($1::uuid) AND '}EXISTS(
          SELECT 1 FROM integration_jobs j WHERE organization_id=$1 ${pinned?'AND integration_id=$2':''}
          AND status IN ('PENDING','HISTORY_PENDING') AND available_at<=now() ${liveFilter}
          AND payload->>'historySyncVersion' IS DISTINCT FROM '2'
        ) AS ready,${scoped?noReplies:'false'} AS only_mirrors`, pinned?[org,pinned]:[org],
      );
      if (!ready.rows[0]?.ready) return;
      await configureNativeCsatPlan(t,org);
      // Avoid planning all the reply proof joins on every delivery receipt.
      // A reply arriving between reads invalidates the shortcut. Keep both
      // mirror proofs, including the separate human status proof, under lock.
      const justMirrors=ready.rows[0].only_mirrors;
      const eligibility=(parameter:'$4'|'$5')=>justMirrors
        ? `${noReplies} AND j.kind='MIRROR_MESSAGE' AND ${dueJob} AND (${queueClear(org)} OR (${independentMirror}) OR (${provenHumanStatus}))`
        : eligibleJob(org,parameter);
      const scopeParams=justMirrors?[]:surveyScope(org);
      const began=mirrorsOnly?performance.now():0;
      // A pinned turn has no other connection to choose. Do the full proof
      // once, on the ordered job below, while holding the connection lock.
      // The general worker still chooses among all eligible connections.
      const connectionFilter=pinned?'c.id=$2':`EXISTS(SELECT 1 FROM integration_jobs j
            WHERE j.organization_id=c.organization_id AND j.integration_id=c.id AND ${eligibility('$4')} AND ${outsidePausedGroups(org,'j')}
            AND (j.kind<>'CHATWOOT_REPLY' OR NOT (j.integration_id=ANY($2::uuid[]))) AND ${outsideFrozenCohort('$3')})`;
      const connection = (
        await t.query<{ id: string }>(
          `SELECT c.id FROM chatwoot_connections c
        JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
        JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
        WHERE c.organization_id=$1 AND c.status='READY' AND a.status='READY'
          AND d.approval_status='APPROVED'
          AND chatwoot_channel_identity_ready(c.organization_id,c.channel_id)
          AND ${connectionFilter}
          AND NOT EXISTS(SELECT 1 FROM integration_jobs j WHERE j.organization_id=c.organization_id AND j.integration_id=c.id AND j.status='RUNNING' AND (j.lease_expires_at>now() OR ${outsidePausedGroups(org,'j')}))
        ORDER BY c.updated_at,c.id FOR NO KEY UPDATE OF c SKIP LOCKED LIMIT 1`,
          pinned?[org,pinned]:[org,heldIntegrations,guardedIntegrations,...scopeParams],
        )
      ).rows[0];
      if (!connection) return;
      const selectedConnection=mirrorsOnly?performance.now():0;
      const job = (
        await t.query<{ id: string; held_history: boolean; receipt_only: boolean; reviewed: boolean; live_text:boolean; eligible_at:string }>(
          `SELECT j.id,${mirrorsOnly?'clock_timestamp()::text':'NULL'} AS eligible_at,
            ${mirrorsOnly?laneText:'false'} AS live_text, j.payload ? 'reviewedInboxTarget' AS reviewed, j.kind='MIRROR_MESSAGE' AND EXISTS (
            SELECT 1 FROM integration_jobs held
            WHERE held.organization_id=j.organization_id AND held.integration_id=j.integration_id
              AND held.message_id=j.message_id AND held.kind='MIRROR_MESSAGE'
              AND held.status='HISTORY_PENDING' AND held.available_at='infinity'
              AND held.last_error='PRE_ACTIVATION_HISTORY_HELD'
          ) AS held_history, ${inboxTarget} IS NOT NULL AND EXISTS (
            SELECT 1 FROM integration_jobs blocked JOIN messaging_messages previous ON previous.organization_id=blocked.organization_id AND previous.id=blocked.message_id
            JOIN messaging_messages candidate ON candidate.organization_id=j.organization_id AND candidate.id=j.message_id AND candidate.conversation_id=previous.conversation_id
            WHERE blocked.organization_id=j.organization_id AND blocked.integration_id=j.integration_id AND blocked.status='UNKNOWN'
          ) AS receipt_only FROM integration_jobs j JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
        WHERE j.organization_id=$1 AND j.integration_id=$2 ${liveFilter} AND ${eligibility('$5')} AND ${outsidePausedGroups(org,'j')} AND (j.kind<>'CHATWOOT_REPLY' OR NOT (j.integration_id=ANY($3::uuid[])))
          AND ${outsideFrozenCohort('$4')}
          AND NOT EXISTS(SELECT 1 FROM integration_jobs busy WHERE busy.organization_id=j.organization_id
            AND busy.integration_id=j.integration_id AND busy.status='RUNNING' AND (busy.lease_expires_at>now() OR ${outsidePausedGroups(org,'busy')}))
        ORDER BY ${claimOrder} FOR UPDATE OF j ${mirrorsOnly?'NOWAIT':'SKIP LOCKED'} LIMIT 1`,
          [org, connection.id, heldIntegrations, guardedIntegrations,...scopeParams],
        )
      ).rows[0];
      if (!job || (mirrorsOnly && !job.live_text)) return;
      const selectedJob=mirrorsOnly?performance.now():0;
      if (job.held_history) {
        // A later read or delivery receipt can create a fresh job for a message
        // that predates activation. Keep that message in its original lane.
        await t.query(
          `UPDATE integration_jobs SET status='HISTORY_PENDING',available_at='infinity',
            last_error='PRE_ACTIVATION_HISTORY_HELD',updated_at=now()
            WHERE organization_id=$1 AND id=$2`,
          [org, job.id],
        );
        return;
      }
      await t.query(
        `UPDATE chatwoot_connections SET updated_at=now(),
          live_claims_since_review=CASE WHEN $3 THEN 0 ELSE LEAST(3,live_claims_since_review+1) END
          WHERE organization_id=$1 AND id=$2`,
        [org, connection.id,job.reviewed],
      );
      return (
        await t.query<Job>(
          `UPDATE integration_jobs SET status='RUNNING',attempts=attempts+1,lease_token=$3,lease_expires_at=now()+interval '3 minutes',updated_at=now(),
             payload=(CASE WHEN $4 THEN payload||'{"requiresNativeReceipt":true}'::jsonb ELSE payload END)
             ${mirrorsOnly?`|| CASE WHEN payload ? 'liveMirrorClaim' THEN '{}'::jsonb ELSE
               jsonb_build_object('liveMirrorClaim',jsonb_build_object('dueAt',available_at,'eligibleObservedAt',$5::timestamptz,
               'claimedAt',clock_timestamp(),'connectionSelectMs',$6::float8,'jobSelectMs',$7::float8)) END`:''}
        WHERE organization_id=$1 AND id=$2 RETURNING *`,
          [org,job.id,randomUUID(),job.receipt_only,...(mirrorsOnly?[job.eligible_at,selectedConnection-began,selectedJob-selectedConnection]:[])],
        )
      ).rows[0];
    });
  }
  async function progress(
    job: Job,
    patch: Record<string, unknown>,
    current?:TenantTransaction,
  ): Promise<void> {
    const write=async (t:TenantTransaction) => {
      const result = await t.query(
        `UPDATE integration_jobs SET payload=payload || $4::jsonb,updated_at=now()
        WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' AND lease_expires_at>now() RETURNING id`,
        [job.organization_id, job.id, job.lease_token, JSON.stringify(patch)],
      );
      if (!result.rowCount)
        throw new IntegrationError("INTEGRATION_LEASE_LOST", 409);
      Object.assign(job.payload, patch);
    };
    if(current)await write(current);
    else await tx(job.organization_id,write);
  }
  async function beforeExternal(job: Job, operation: string) {
    const channelId=job.mirrorLane?.channelId ?? (await tx(job.organization_id, t => readChatwootConnection(t,job.organization_id,job.integration_id)))?.channel_id;
    if(channelId)await options.assertIdentity?.(job.organization_id,channelId);
    await tx(job.organization_id, async (t) => {
      if(job.mirrorLane)await assertPilotBinding(t,job.mirrorLane);
      if (!(await isOrganizationActive(t, job.organization_id)))
        throw new IntegrationError("INTEGRATION_PAUSED", 409);
      const result = await t.query(
        `UPDATE integration_jobs j SET payload=CASE WHEN $4::text='RECOVER_PRE_DISPATCH'
          THEN jsonb_set(payload-'operation','{preDispatchRecovery,operation}',to_jsonb($4::text))
          ELSE payload||jsonb_build_object('operation',$4::text) END,updated_at=now()
       WHERE j.organization_id=$1 AND j.id=$2 AND j.lease_token=$3 AND j.status='RUNNING' AND j.lease_expires_at>now()+interval '20 seconds'
       AND EXISTS(SELECT 1 FROM chatwoot_connections c JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
        JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
        WHERE c.organization_id=j.organization_id AND c.id=j.integration_id AND c.status='READY' AND a.status='READY'
          AND d.approval_status='APPROVED' AND chatwoot_channel_identity_ready(c.organization_id,c.channel_id)) RETURNING j.id`,
        [job.organization_id, job.id, job.lease_token, operation],
      );
      if (!result.rowCount)
        throw new IntegrationError("INTEGRATION_PAUSED", 409);
      if(operation==='RECOVER_PRE_DISPATCH'){
        delete job.payload.operation;
        Object.assign(job.payload.preDispatchRecovery as Record<string,unknown>,{operation});
      }else job.payload.operation = operation;
    });
  }
  async function finish(job: Job): Promise<void> {
    await tx(job.organization_id, async (t) => {
      if(job.payload.preDispatchRecovery){
        const confirmed=await t.query(`SELECT 1 FROM integration_jobs j
          JOIN chatwoot_mirror_attempts a ON a.organization_id=j.organization_id AND a.integration_id=j.integration_id
            AND a.job_id=j.id AND a.message_id=j.message_id AND a.id::text=j.payload->'liveIngressProof'->>'attempt_id'
          JOIN chatwoot_messages mapped ON mapped.organization_id=j.organization_id AND mapped.integration_id=j.integration_id
            AND mapped.message_id=j.message_id AND mapped.remote_message_id=a.remote_message_id
          WHERE j.organization_id=$1 AND j.id=$2 AND j.lease_token=$3 AND j.status='RUNNING'
            AND a.state='CONFIRMED' AND j.payload->>'mirrorProtocol'=$4
            AND j.payload->'liveIngressProof'->>'receipt_id' IS NOT NULL
            AND j.payload->>'remoteMessageId'=a.remote_message_id::text FOR SHARE OF a,mapped`,
          [job.organization_id,job.id,job.lease_token,LIVE_INGRESS_PROTOCOL]);
        if(!confirmed.rowCount)throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_REQUIRED',409);
      }
      const result = await t.query(
        `UPDATE integration_jobs SET status='SUCCEEDED',lease_token=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=now()
        WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' RETURNING id`,
        [job.organization_id, job.id, job.lease_token],
      );
      if (!result.rowCount)
        throw new IntegrationError("INTEGRATION_LEASE_LOST", 409);
    });
  }
  async function receiveReply(job: Job): Promise<void> {
    // Ingress can use a new dedupe key after destination rotation. Consult the
    // indexed earlier keys in this lineage before entering either sending path.
    const closed=await tx(job.organization_id,t=>t.query(`SELECT 1
      FROM chatwoot_connections c JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
      JOIN chatwoot_destinations d ON d.organization_id=c.organization_id AND d.base_url=a.base_url
      CROSS JOIN LATERAL generate_series(1,d.revision) revision(n)
      JOIN integration_jobs old ON old.organization_id=c.organization_id AND old.integration_id=c.id AND
        old.dedupe_key=concat_ws(':','reply',revision.n,a.account_id,c.inbox_id,$3::text)
      WHERE c.organization_id=$1 AND c.id=$2 AND old.status='SUCCEEDED' AND old.kind='CHATWOOT_REPLY'
        AND old.payload->'directEvolutionReceipt'->>'protocol'='DIRECT_EVOLUTION_RECEIPT_V1'
        AND old.payload->'directEvolutionReceipt'->>'origin'=a.base_url LIMIT 1`,
      [job.organization_id,job.integration_id,String(job.payload.messageId)]));
    if(closed.rowCount)throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_REVIEW',409);
    const configured=job.payload.attendanceKind==='HUMAN_PUBLIC'&&typeof job.payload.outboundIntentId==='string'
      ? replyResumeScopes.find(scope=>scope.integrationId===job.integration_id&&(
        job.created_at.getTime()>=Date.parse(scope.activeAfter)||scope.pendingJobIds.includes(job.id)))
      : undefined;
    const resumeScope=configured&&await tx(job.organization_id,async t=>(await t.query(`SELECT 1
      FROM chatwoot_conversations map JOIN messaging_conversations v ON (v.organization_id,v.id)=(map.organization_id,map.conversation_id)
      WHERE map.organization_id=$1 AND map.integration_id=$2 AND map.remote_conversation_id=$3 AND v.recipient_kind='INDIVIDUAL'`,
      [job.organization_id,job.integration_id,job.payload.conversationId])).rowCount)?configured:undefined;
    const approvedPending=resumeScope?.pendingJobIds.includes(job.id);
    let verifyDirectSourceScope: ((t:TenantTransaction)=>Promise<void>) | undefined;
    let guardedCanonical: Awaited<ReturnType<ReturnType<typeof env.client>['canonicalMessage']>> | undefined;
    if(resumeScope||guardDirectSource(options,job.integration_id)){
      const scoped=await tx(job.organization_id,async t=>({
        account:await readChatwootAccount(t,job.organization_id),
        connection:await readChatwootConnection(t,job.organization_id,job.integration_id)
      }));
      if(!scoped.account || !scoped.connection?.inbox_id || typeof job.payload.conversationId!=='number' || typeof job.payload.messageId!=='number')
        throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_UNAVAILABLE',409);
      guardedCanonical=await env.client(scoped.account).canonicalMessage(Number(scoped.account.account_id),Number(scoped.connection.inbox_id),job.payload.conversationId,job.payload.messageId,true);
      if(hasBrokerMirrorMarker(guardedCanonical.content_attributes))throw new IntegrationError('CHATWOOT_MIRROR_SOURCE_REVIEW',409);
      if(guardedCanonical.source_id===undefined)throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_UNAVAILABLE',409);
      if(guardedCanonical.source_id!==null || railsDeleted(guardedCanonical.content_attributes) || railsDeleted(guardedCanonical.additional_attributes))throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_REVIEW',409);
      const account=scoped.account,connection=scoped.connection;
      if(job.payload.destinationRevision!==account.destination?.revision)throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_CONTEXT_CHANGED',409);
      verifyDirectSourceScope=async t=>{
        await lockChatwootDestination(t,job.organization_id);
        await lockAttendanceChannel(t,job.organization_id,connection.channel_id);
        const same=await t.query(`SELECT 1 FROM chatwoot_connections c JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
          JOIN chatwoot_destinations d ON d.organization_id=c.organization_id AND d.base_url=a.base_url
          WHERE c.organization_id=$1 AND c.id=$2 AND c.channel_id=$3 AND c.inbox_id=$4 AND a.account_id=$5 AND a.base_url=$6
            AND a.credential_version=$7 AND d.revision=$8 AND d.approval_status='APPROVED' FOR SHARE OF c,a,d`,
          [job.organization_id,job.integration_id,connection.channel_id,connection.inbox_id,account.account_id,account.base_url,account.credential_version,account.destination?.revision]);
        if(!same.rowCount)throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_CONTEXT_CHANGED',409);
        const marked=await t.query(`SELECT 1 FROM chatwoot_attendance_observations WHERE organization_id=$1 AND integration_id=$2
          AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND event_key=$6 AND channel_id=$7
          AND remote_conversation_id=$8 AND event->>'brokerMirrorMarkerObserved'='true'`,
          [job.organization_id,job.integration_id,account.destination?.revision,account.account_id,connection.inbox_id,
           'message:'+job.payload.messageId,connection.channel_id,job.payload.conversationId]);
        if(marked.rowCount)throw new IntegrationError('CHATWOOT_MIRROR_SOURCE_REVIEW',409);
      };
    }
    if(await groups.receiveReply(job,verifyDirectSourceScope))return;
    const data = replySchema.parse(job.payload);
    const nativeCsat=data.attendanceKind==='NATIVE_CSAT';
    const n3Return=data.n3Return===true;
    if(nativeCsat&&(!data.attendanceObservationId||!data.destinationRevision||data.campaignIntentId||!data.content||data.attachments))
      throw new IntegrationError('CHATWOOT_CSAT_PROOF_REQUIRED',409);
    const binding = await tx(job.organization_id, async (t) => ({
      account: await readChatwootAccount(t, job.organization_id),
      connection: await readChatwootConnection(
        t,
        job.organization_id,
        job.integration_id,
      ),
      mapped: (
        await t.query(
          "SELECT 1 FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2 AND remote_conversation_id=$3",
          [job.organization_id, job.integration_id, data.conversationId],
        )
      ).rowCount,
    }));
    if((nativeCsat||n3Return||data.nativeGreeting)&&!binding.mapped)throw new IntegrationError('CHATWOOT_CONVERSATION_NOT_BOUND',409);
    const n3Canonical=n3Return&&binding.account&&binding.connection?.inbox_id
      ? await env.client(binding.account).canonicalMessage(Number(binding.account.account_id),Number(binding.connection.inbox_id),data.conversationId,data.messageId,true)
      : undefined;
    const n3Notice=n3Canonical&&readBranefN3Notice(n3Canonical.additional_attributes??{});
    if(n3Return&&(data.attendanceKind!=='AUTOMATED_REPLY'||!n3Canonical||!n3Notice||n3Canonical.private||n3Canonical.message_type!=='outgoing'||
      n3Canonical.sender?.type!=='user'||n3Canonical.attachments?.length||n3Canonical.source_id!==null||
      !!n3Canonical.content_attributes.jrc_broker_message_id||data.campaignIntentId||data.outboundIntentId||data.attachments||
      data.nativeGreeting||!data.attendanceObservationId||!data.destinationRevision||!data.content||
      !n3Notice.protocol.startsWith(`JRC-${data.conversationId}-`)||
      branefN3Text(n3Notice)!==data.content.text||data.content.text!==n3Canonical.content))
      throw new IntegrationError('CHATWOOT_N3_NOTICE_UNVERIFIED',409);
    if(data.nativeGreeting){
      const accountId=Number(binding.account?.account_id);
      const inboxId=Number(binding.connection?.inbox_id);
      if(!nativeGreetingEnabled(job.integration_id)||!binding.account||!inboxId||
        data.attendanceKind!=='AUTOMATED_REPLY'||!data.attendanceObservationId||!data.destinationRevision||
        !data.content||data.attachments||data.campaignIntentId||data.outboundIntentId||data.newCycleAdmission)
        throw new IntegrationError('CHATWOOT_GREETING_PROOF_REQUIRED',409);
      const client=env.client(binding.account);
      const [configured, canonicalGreeting]=await Promise.all([
        client.nativeGreeting(accountId,inboxId),
        client.canonicalMessage(accountId,inboxId,data.conversationId,data.messageId),
      ]);
      if(configured!==data.content.text||nativeGreetingText(canonicalGreeting)!==data.content.text)
        throw new IntegrationError('CHATWOOT_GREETING_PROOF_REQUIRED',409);
    }
    let campaignCanonical:unknown;
    if(data.campaignIntentId){
      if(!binding.account||!binding.connection?.inbox_id)throw new IntegrationError('INTEGRATION_PAUSED',409);
      await tx(job.organization_id,t=>requireCampaignIntent(t,job.organization_id,data.campaignIntentId!,job.integration_id,data.conversationId,data.messageId));
      campaignCanonical=guardedCanonical??await env.client(binding.account).canonicalMessage(Number(binding.account.account_id),Number(binding.connection.inbox_id),data.conversationId,data.messageId);
    }
    let humanCanonical:unknown;
    if(data.outboundIntentId){
      if(data.attendanceKind!=='HUMAN_PUBLIC'||!data.attendanceObservationId||!binding.account||!binding.connection?.inbox_id)
        throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
      humanCanonical=guardedCanonical??await env.client(binding.account).canonicalMessage(Number(binding.account.account_id),Number(binding.connection.inbox_id),data.conversationId,data.messageId);
    }
    function verifyHumanIntent(accountId:number,inboxId:number,senderId:number,admittedAt?:Date){
      if(!data.outboundIntentId)throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
      const content=requireCanonicalHumanIntent(humanCanonical,{guardDirectSource:Boolean(resumeScope)||guardDirectSource(options,job.integration_id),
        allowTrailingLineEndings:Boolean(resumeScope),intentId:data.outboundIntentId,integrationId:job.integration_id,accountId,inboxId,
        conversationId:data.conversationId,messageId:data.messageId,senderId,...(admittedAt?{admittedAt}:{}),
        ...(data.content?{content:data.content}:{}),...(data.caption!==undefined?{caption:data.caption}:{}),
        ...(data.attachments?{attachments:data.attachments}:{})});
      if(data.content&&content!==data.content.text)data.content={type:'TEXT',text:content};
      if(data.attachments&&content!==(data.caption??''))data.caption=content;
    }
    let remote:
      | Awaited<ReturnType<ReturnType<typeof env.client>["conversation"]>>
      | undefined;
    let remoteSource: string | undefined;
    let canonical:Awaited<ReturnType<ReturnType<typeof env.client>['attendanceConversation']>>|undefined;
    if (!binding.mapped||data.campaignIntentId||n3Return||resumeScope) {
      if (
        !binding.account ||
        !binding.connection?.inbox_id ||
        binding.connection.status !== "READY"
      )
        throw new IntegrationError("INTEGRATION_PAUSED", 409);
      const client = env.client(binding.account);
      remote = await client.conversation(
        Number(binding.account.account_id),
        data.conversationId,
      );
      if (
        remote.account_id !== Number(binding.account.account_id) ||
        remote.inbox_id !== Number(binding.connection.inbox_id) ||
        !/^\+[1-9]\d{7,14}$/u.test(remote.meta.sender.phone_number ?? "")
      )
        throw new IntegrationError("CHATWOOT_BINDING_MISMATCH");
      const contact = await client.contact(
        Number(binding.account.account_id),
        remote.meta.sender.id,
      );
      if (
        contact.id !== remote.meta.sender.id ||
        contact.phone_number !== remote.meta.sender.phone_number
      )
        throw new IntegrationError("CHATWOOT_BINDING_MISMATCH");
      remoteSource = data.campaignIntentId||n3Return||data.newCycleAdmission||resumeScope
        ? canonicalCampaignRecipient(remote,contact,{accountId:Number(binding.account.account_id),inboxId:Number(binding.connection.inbox_id),conversationId:data.conversationId},data.campaignIntentId?'CAMPAIGN_RECIPIENT_CHANGED':'CHATWOOT_BINDING_MISMATCH').sourceId
        : contact.contact_inboxes.find((i) => i.inbox.id === remote!.inbox_id)?.source_id;
      if (!remoteSource)
        throw new IntegrationError("CHATWOOT_CONVERSATION_NOT_BOUND");
      if(!binding.mapped&&data.attendanceObservationId&&!data.campaignIntentId)canonical=await client.attendanceConversation(Number(binding.account.account_id),data.conversationId);
    }
    await tx(job.organization_id, async (t) => {
      if(verifyDirectSourceScope)await verifyDirectSourceScope(t);
      if(!binding.connection)throw new IntegrationError('INTEGRATION_PAUSED',409);
      // Serialize with destination/credential rotation before taking the channel
      // lock, then retain the current scope through the outbox COMMIT.
      if(data.outboundIntentId)await lockChatwootDestination(t,job.organization_id);
      await lockAttendanceChannel(t,job.organization_id,binding.connection.channel_id);
      if(data.outboundIntentId)await t.query(`SELECT c.id FROM chatwoot_connections c
        JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
        JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
        WHERE c.organization_id=$1 AND c.id=$2 FOR SHARE OF c,a,d`,[job.organization_id,job.integration_id]);
      const lease = await t.query(
        "SELECT id FROM integration_jobs WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' AND lease_expires_at>now() FOR UPDATE",
        [job.organization_id, job.id, job.lease_token],
      );
      if (!lease.rowCount)
        throw new IntegrationError("INTEGRATION_LEASE_LOST", 409);
      const currentAccount = await readChatwootAccount(t, job.organization_id);
      requireApprovedDestination(currentAccount?.destination, job.organization_id, env.origin);
      const connection = await readChatwootConnection(
        t,
        job.organization_id,
        job.integration_id,
      );
      if (
        !connection ||
        connection.status !== "READY" ||
        !(await isOrganizationActive(t, job.organization_id))
      )
        throw new IntegrationError("INTEGRATION_PAUSED", 409);
      if((remote||data.outboundIntentId)&&(!binding.account||!binding.connection||currentAccount?.base_url!==binding.account.base_url||
        currentAccount.account_id!==binding.account.account_id||currentAccount.credential_version!==binding.account.credential_version||
        currentAccount.destination?.revision!==binding.account.destination?.revision||connection.inbox_id!==binding.connection.inbox_id||connection.channel_id!==binding.connection.channel_id))
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
      if (!(await t.query<{ ready: boolean }>('SELECT chatwoot_channel_identity_ready($1,$2) AS ready', [job.organization_id, connection.channel_id])).rows[0]?.ready)
        throw new IntegrationError('INTEGRATION_PAUSED', 409);
      let map = (
        await t.query<{ conversation_id: string }>(
          "SELECT conversation_id FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2 AND remote_conversation_id=$3",
          [job.organization_id, job.integration_id, data.conversationId],
        )
      ).rows[0];
      if(!map&&resumeScope)throw new IntegrationError('CHATWOOT_BINDING_MISMATCH',409);
      if(!map&&n3Return)throw new IntegrationError('CHATWOOT_CONVERSATION_NOT_BOUND',409);
      if (!map && remote && remoteSource) {
        if(data.newCycleAdmission){
          const observed=await t.query<{sender_id:string;created_at:Date}>(`SELECT o.event->>'senderId' AS sender_id,o.created_at FROM integration_jobs j
            JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
            JOIN chatwoot_attendance_observations o ON o.organization_id=j.organization_id AND o.id=$3 AND o.integration_id=c.id
            WHERE j.organization_id=$1 AND j.id=$2 AND (${waitingHumanCycle})`,[job.organization_id,job.id,data.attendanceObservationId]);
          if(!observed.rows[0]?.sender_id||!currentAccount)throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
          verifyHumanIntent(Number(currentAccount.account_id),Number(connection.inbox_id),Number(observed.rows[0].sender_id),observed.rows[0].created_at);
          if(!await mayStartIndependentHumanCycle(t,{organizationId:job.organization_id,integrationId:job.integration_id,
            allowFirstContact:options.firstContactIntegrations?.has(job.integration_id)===true,
            channelId:connection.channel_id,remoteContactId:remote.meta.sender.id,sourceId:remoteSource,phone:remote.meta.sender.phone_number!})){
            await t.query(`UPDATE integration_jobs SET status='PENDING',attempts=greatest(0,attempts-1),
              last_error='CHATWOOT_CYCLE_WAITING_PREVIOUS_MIRROR',available_at=now()+interval '5 minutes',
              lease_token=NULL,lease_expires_at=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
              [job.organization_id,job.id,job.lease_token]);
            return;
          }
        }
        await repo.findChannel(t, job.organization_id, connection.channel_id, { lock: true });
        const contact = await repo.upsertContact(t, {
          id: randomUUID(),
          organizationId: job.organization_id,
          externalId: remote.meta.sender.phone_number!.slice(1),
          displayName: remote.meta.sender.name ?? null,
          consentStatus: "UNKNOWN",
          consentUpdatedAt: null,
        });
        let conversation = await repo.getOrCreateConversation(t, {
          id: randomUUID(),
          organizationId: job.organization_id,
          channelId: connection.channel_id,
          contactId: contact.id,
        });
        const cycle=await preparePhysicalConversationCycle(t,{organizationId:job.organization_id,channelId:connection.channel_id,integrationId:job.integration_id,
          conversationId:conversation.id,remoteConversationId:data.conversationId,remoteContactId:remote.meta.sender.id,sourceId:remoteSource,humanPublicReply:data.attendanceKind==='HUMAN_PUBLIC'});
        if(cycle.waiting){
          await t.query(`UPDATE integration_jobs SET status='PENDING',attempts=greatest(0,attempts-1),last_error=$4,
            available_at=now()+interval '30 seconds',lease_token=NULL,lease_expires_at=NULL,updated_at=now()
            WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,[job.organization_id,job.id,job.lease_token,cycle.waiting]);
          return;
        }
        if(cycle.conversationId!==conversation.id)conversation=(await repo.findConversation(t,job.organization_id,cycle.conversationId))!;
        const inserted = await t.query(
          `INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING conversation_id`,
          [
            job.organization_id,
            job.integration_id,
            conversation.id,
            remote.meta.sender.id,
            remoteSource,
            data.conversationId,
          ],
        );
        if (!inserted.rowCount)
          throw new IntegrationError("CHATWOOT_CONVERSATION_ALREADY_BOUND");
        map = { conversation_id: conversation.id };
      }
      if (!map)
        throw new IntegrationError("CHATWOOT_CONVERSATION_NOT_BOUND", 409);
      if(resumeScope){
        const recipient=await t.query(`SELECT 1 FROM chatwoot_conversations m
          JOIN messaging_conversations v ON (v.organization_id,v.id)=(m.organization_id,m.conversation_id)
          JOIN messaging_contacts ct ON (ct.organization_id,ct.id)=(v.organization_id,v.contact_id)
          WHERE m.organization_id=$1 AND m.integration_id=$2 AND m.conversation_id=$3 AND m.remote_conversation_id=$4
            AND m.contact_id=$5 AND m.source_id=$6 AND v.channel_id=$7 AND v.recipient_kind='INDIVIDUAL' AND ct.external_id=$8`,
          [job.organization_id,job.integration_id,map.conversation_id,data.conversationId,remote?.meta.sender.id,remoteSource,
            connection.channel_id,remote?.meta.sender.phone_number?.slice(1)]);
        if(!recipient.rowCount)throw new IntegrationError('CHATWOOT_BINDING_MISMATCH',409);
      }
      if(data.campaignIntentId){
        const intent=await requireCampaignIntent(t,job.organization_id,data.campaignIntentId,job.integration_id,data.conversationId,data.messageId);
        if(!remote||Number(intent.remote_contact_id)!==remote.meta.sender.id||intent.recipient_phone!==remote.meta.sender.phone_number||intent.recipient_source_id!==remoteSource)
          throw new IntegrationError('CAMPAIGN_RECIPIENT_CHANGED',409);
        const physical=await t.query(`SELECT 1 FROM messaging_conversations cv JOIN messaging_contacts contact ON contact.organization_id=cv.organization_id AND contact.id=cv.contact_id
          JOIN chatwoot_conversations cm ON cm.organization_id=cv.organization_id AND cm.conversation_id=cv.id AND cm.integration_id=$3
          WHERE cv.organization_id=$1 AND cv.id=$2 AND cm.remote_conversation_id=$4 AND cm.contact_id=$5 AND cm.source_id=$6 AND contact.external_id=$7`,
          [job.organization_id,map.conversation_id,job.integration_id,data.conversationId,intent.remote_contact_id,intent.recipient_source_id,intent.recipient_phone.slice(1)]);
        if(!physical.rowCount)throw new IntegrationError('CAMPAIGN_RECIPIENT_CHANGED',409);
        const proof=verifyCanonicalCampaignMessage(intent,campaignCanonical,{conversationId:data.conversationId,messageId:data.messageId,inboxId:Number(connection.inbox_id)});
        if(intent.text!==(data.content?.text??data.caption??'')||
          (intent.kind==='text'?Boolean(data.attachments):!data.attachments||data.attachments.length!==1||data.attachments[0]!.kind!==intent.kind||data.attachments[0]!.id!==proof.attachmentIds[0]))
          throw new IntegrationError('CAMPAIGN_MESSAGE_NOT_PROVEN',409);
        const bound=await t.query(`UPDATE chatwoot_campaign_intents SET local_conversation_id=$3 WHERE organization_id=$1 AND id=$2
          AND (local_conversation_id IS NULL OR local_conversation_id=$3) RETURNING id`,[job.organization_id,data.campaignIntentId,map.conversation_id]);
        if(!bound.rowCount)throw new IntegrationError('CAMPAIGN_CONTEXT_CHANGED',409);
      } else if(data.attendanceObservationId){
        if(!currentAccount?.destination||data.destinationRevision!==currentAccount.destination.revision)throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
        const scope:ChatwootObservationScope={organizationId:job.organization_id,channelId:connection.channel_id,integrationId:job.integration_id,
          destinationRevision:currentAccount.destination.revision,credentialRevision:currentAccount.credential_version,accountId:Number(currentAccount.account_id),inboxId:Number(connection.inbox_id)};
        if(canonical)await initializeChatwootAttendanceMap(t,scope,{conversationId:map.conversation_id,remoteConversationId:data.conversationId,canonical});
        const observation=(await t.query<{disposition:string;event:ChatwootAttendanceEvent;credential_revision:number;channel_id:string;created_at:Date}>(`SELECT disposition,event,credential_revision,channel_id,created_at FROM chatwoot_attendance_observations
          WHERE organization_id=$1 AND id=$2 AND integration_id=$3 AND destination_revision=$4 AND remote_conversation_id=$5 AND conversation_id=$6
            AND account_id=$7 AND inbox_id=$8`,
          [job.organization_id,data.attendanceObservationId,job.integration_id,scope.destinationRevision,data.conversationId,map.conversation_id,scope.accountId,scope.inboxId])).rows[0];
        if(!observation||observation.disposition!=='APPLIED'||observation.event.kind!==data.attendanceKind||!await mayForwardChatwootAttendanceReply(t,scope,observation.event))
          throw new IntegrationError('ATTENDANCE_CONTROL_RECONCILIATION_REQUIRED',409);
        if(n3Return){
          const event=observation.event;
          if(event.kind!=='AUTOMATED_REPLY'||!n3Notice||!remote||!remoteSource||!branefN3Scope(scope)||
            event.remoteMessageId!==data.messageId||event.remoteConversationId!==data.conversationId||
            event.senderId!==n3Canonical?.sender?.id||!isDeepStrictEqual(event.n3Notice,n3Notice)||
            observation.credential_revision!==scope.credentialRevision||observation.channel_id!==scope.channelId||
            remote.meta.sender.id!==n3Notice.contact_id)
            throw new IntegrationError('CHATWOOT_N3_NOTICE_UNVERIFIED',409);
          const route=await t.query(`SELECT 1 FROM chatwoot_conversations cm
            JOIN messaging_conversations conv ON conv.organization_id=cm.organization_id AND conv.id=cm.conversation_id
            JOIN messaging_contacts contact ON contact.organization_id=conv.organization_id AND contact.id=conv.contact_id
            JOIN messaging_channels ch ON ch.organization_id=conv.organization_id AND ch.id=conv.channel_id
            WHERE cm.organization_id=$1 AND cm.integration_id=$2 AND conv.id=$3 AND cm.remote_conversation_id=$4
              AND cm.contact_id=$5 AND cm.source_id=$6 AND contact.external_id=$7 AND ch.id=$8
              AND ch.transport='BROKER_TRANSPORT' AND ch.provider='BAILEYS' AND conv.recipient_kind='INDIVIDUAL'`,
          [scope.organizationId,scope.integrationId,map.conversation_id,data.conversationId,n3Notice.contact_id,remoteSource,
            remote.meta.sender.phone_number!.slice(1),scope.channelId]);
          if(!route.rowCount)throw new IntegrationError('CHATWOOT_N3_NOTICE_RECIPIENT_CHANGED',409);
        }else if('n3Notice' in observation.event&&observation.event.n3Notice){
          throw new IntegrationError('CHATWOOT_N3_NOTICE_UNVERIFIED',409);
        }
        if(data.outboundIntentId){
          const event=observation.event;
          if(event.kind!=='HUMAN_PUBLIC'||event.outboundIntentId!==data.outboundIntentId||event.senderId===undefined||
            event.remoteMessageId!==data.messageId||event.remoteConversationId!==data.conversationId||
            observation.credential_revision!==scope.credentialRevision||observation.channel_id!==scope.channelId)
            throw new IntegrationError('CHATWOOT_HUMAN_INTENT_NOT_PROVEN',409);
          verifyHumanIntent(scope.accountId,scope.inboxId,event.senderId,
            data.newCycleAdmission||(resumeScope&&!approvedPending)?observation.created_at:undefined);
          // A canonical GET happens outside this transaction. Re-check the
          // uncertain-mirror proof under the channel lock before any enqueue.
          const isolated=await t.query(`SELECT 1 FROM integration_jobs j
            JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
            WHERE j.organization_id=$1 AND j.id=$2 AND
              (${noUnknown(job.organization_id)} OR (${independentHumanReply}))`,
            [job.organization_id,job.id]);
          if(!isolated.rowCount)throw new IntegrationError('ATTENDANCE_CONTROL_RECONCILIATION_REQUIRED',409);
          if(resumeScope){
            const prior=await t.query(`SELECT 1 FROM chatwoot_messages m WHERE m.organization_id=$1 AND m.integration_id=$2
              AND m.remote_message_id=$3 LIMIT 1`,[job.organization_id,job.integration_id,data.messageId]);
            if(prior.rowCount)throw new IntegrationError('CHATWOOT_DIRECT_SOURCE_REVIEW',409);
          }
        }
        const observedGreeting=observation.event.kind==='AUTOMATED_REPLY'&&observation.event.nativeGreeting===true;
        if(observedGreeting!==(data.nativeGreeting===true)||observedGreeting&&(
          observation.credential_revision!==scope.credentialRevision||observation.channel_id!==scope.channelId||
          observation.event.remoteConversationId!==data.conversationId||
          !('remoteMessageId' in observation.event)||observation.event.remoteMessageId!==data.messageId))
          throw new IntegrationError('CHATWOOT_GREETING_PROOF_REQUIRED',409);
        if(nativeCsat&&(observation.credential_revision!==scope.credentialRevision||observation.channel_id!==scope.channelId||
          !('remoteMessageId' in observation.event)||observation.event.remoteMessageId!==data.messageId||observation.event.remoteConversationId!==data.conversationId))
          throw new IntegrationError('CHATWOOT_CSAT_PROOF_REQUIRED',409);
        if(nativeCsat){
          await configureNativeCsatPlan(t,job.organization_id);
          const isolated=await t.query(`SELECT 1 FROM integration_jobs j
            JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
            WHERE j.organization_id=$1 AND j.id=$2
             AND (${noUnknown(job.organization_id)} OR (${independentNativeCsatSql('$3')}))`,
          [job.organization_id,job.id,process.env.BRANEF_PERMANENT_REENTRY_SCOPE??null]);
          if(!isolated.rowCount)throw new IntegrationError('ATTENDANCE_CONTROL_RECONCILIATION_REQUIRED',409);
          // A late mirror can give the same closed attendance two JRC protocols.
          // Under the channel lock reuse the original invitation and its rating
          // mapping, including invitations queued before this worker was updated.
          if('nativeChatCsat' in observation.event&&process.env.BRANEF_PERMANENT_REENTRY_SCOPE===
            [scope.organizationId,scope.channelId,scope.integrationId,scope.accountId,scope.inboxId].join('/')){
            const prior=await t.query<{id:string}>(`SELECT m.id FROM chatwoot_attendance_observations current_obs
              JOIN chatwoot_attendance_observations prev ON prev.organization_id=current_obs.organization_id
                AND prev.conversation_id=current_obs.conversation_id AND prev.cycle=current_obs.cycle
                AND prev.integration_id=current_obs.integration_id AND prev.channel_id=current_obs.channel_id
                AND prev.remote_conversation_id=current_obs.remote_conversation_id AND prev.account_id=current_obs.account_id
                AND prev.inbox_id=current_obs.inbox_id AND prev.destination_revision=current_obs.destination_revision
                AND prev.credential_revision=current_obs.credential_revision AND prev.disposition='APPLIED'
                AND prev.event->>'kind'='NATIVE_CSAT' AND prev.event ? 'nativeChatCsat'
              JOIN chatwoot_messages sent ON sent.organization_id=prev.organization_id AND sent.integration_id=prev.integration_id
                AND sent.remote_message_id::text=prev.event->>'remoteMessageId'
              JOIN messaging_messages m ON m.organization_id=sent.organization_id AND m.id=sent.message_id
                AND m.channel_id=prev.channel_id AND m.conversation_id=prev.conversation_id
                AND m.direction='OUTGOING' AND m.source='OPERATOR' AND m.state<>'FAILED'
              WHERE current_obs.organization_id=$1 AND current_obs.id=$2 ORDER BY m.created_at,m.id LIMIT 1`,
            [job.organization_id,data.attendanceObservationId]);
            if(prior.rows[0]){
              await t.query("UPDATE integration_jobs SET status='SUCCEEDED',message_id=$4,lease_token=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2 AND lease_token=$3",
                [job.organization_id,job.id,job.lease_token,prior.rows[0].id]);
              return;
            }
          }
        }
      } else {
        // Backward-compatible jobs admitted before attendance observations existed.
        await repo.setConversationMode(t,{organizationId:job.organization_id,conversationId:map.conversation_id,mode:'HUMAN'});
      }
      const contents: MessageContent[] = [];
      if (data.content) contents.push(data.content);
      if (data.attachments) {
        const mediaProof=resumeScope?humanReplyMediaFingerprint(humanCanonical):undefined;
        const recipientProof=resumeScope?humanReplyRecipientFingerprint({contactId:remote!.meta.sender.id,
          sourceId:remoteSource!,phone:remote!.meta.sender.phone_number!}):undefined;
        if (data.caption && data.caption.length > 1024)
          contents.push({ type: "TEXT", text: data.caption });
        for (const [index, attachment] of data.attachments.entries()) {
          const mediaId = await registerPendingMedia(
            t,
            job.organization_id,
            connection.channel_id,
            {
              source: "CHATWOOT",
              sourceKey: `${job.integration_id}:${data.messageId}:${attachment.id}${mediaProof?`:${currentAccount!.destination!.revision}:${currentAccount!.credential_version}:${mediaProof}`:''}`,
              kind: attachment.kind,
              fileName: attachment.kind,
              descriptor: {
                integrationId: job.integration_id,
                conversationId: data.conversationId,
                messageId: data.messageId,
                attachmentId: attachment.id,
                ...(mediaProof?{humanReplyProof:mediaProof,recipientProof,accountId:Number(currentAccount!.account_id),inboxId:Number(connection.inbox_id),
                  destinationRevision:currentAccount!.destination!.revision,credentialRevision:currentAccount!.credential_version}:{}),
              },
            },
          );
          contents.push({
            type: "MEDIA",
            mediaId,
            kind: attachment.kind,
            fileName: attachment.kind,
            ...(index === 0 && data.caption && data.caption.length <= 1024
              ? { caption: data.caption }
              : {}),
          });
        }
      }
      let firstId: string | undefined;
      // A repeated webhook dedupes by message ID at admission. Distinct native
      // greetings created for the same conversation share the physical send key.
      const greetingKey=data.nativeGreeting
        ? `chatwoot:greeting:${job.integration_id}:${data.destinationRevision}:${data.conversationId}`
        : undefined;
      const n3Key=n3Notice?`chatwoot:n3:${job.integration_id}:${n3Notice.contact_id}:${n3Notice.ticket_id}:${n3Notice.solution_id}`:undefined;
      const replyKey=n3Key??greetingKey??(data.attendanceObservationId
        ? `chatwoot:${job.integration_id}:${data.destinationRevision}:${data.messageId}`
        : `chatwoot:${data.messageId}`);
      for (const [index, content] of contents.entries()) {
        const result = await repo.enqueueOutgoing(t, {
          id: randomUUID(),
          organizationId: job.organization_id,
          channelId: connection.channel_id,
          conversationId: map.conversation_id,
          source: "OPERATOR",
          chatwootReplyProof:{jobId:job.id,leaseToken:job.lease_token},
          ...(data.campaignIntentId?{campaignIntentId:data.campaignIntentId}:{}),
          content,
          idempotencyKey: data.content ? replyKey : `${replyKey}:${index}`,
          bodyHash: createHash("sha256")
            .update(JSON.stringify(n3Key ? { n3Key, content } : greetingKey ? { greetingKey, content } : { data, index }))
            .digest("hex"),
          policy: { requireOptIn: false },
        });
        firstId ??= result.message.id;
        await t.query(
          `INSERT INTO chatwoot_messages(organization_id,integration_id,message_id,remote_message_id) VALUES($1,$2,$3,$4)
          ON CONFLICT(organization_id,integration_id,message_id) DO NOTHING`,
          [
            job.organization_id,
            job.integration_id,
            result.message.id,
            data.messageId,
          ],
        );
      }
      await t.query(
        "UPDATE integration_jobs SET status='SUCCEEDED',message_id=$4,lease_token=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2 AND lease_token=$3",
        [job.organization_id, job.id, job.lease_token, firstId],
      );
    });
  }
  async function mirror(job: Job): Promise<void> {
    if(!job.payload.preDispatchRecovery && await groups.mirror(job))return;
    const org = job.organization_id,originalMirrorOperation=job.payload.operation;
    const context = await tx(org, async (t) => {
      if(job.mirrorLane)await assertPilotBinding(t,job.mirrorLane);
      const a = await readChatwootAccount(t, org),
        c = await readChatwootConnection(t, org, job.integration_id);
      if (!a || !c?.inbox_id || c.status !== "READY")
        throw new IntegrationError("INTEGRATION_PAUSED", 409);
      const message = (
        await t.query<{
          id: string;
          conversation_id: string;
          direction: string;
          source: string;
          content: MessageContent;
          state: string;
          canonical_error_code: string | null;
          is_historical:boolean;
          created_at:Date;
          instance_id:string|null;
          channel_provider:string;
          has_mirror_attempt:boolean;
          reviewed_hash:string|null;
        }>(
          `SELECT id,conversation_id,direction,source,content,state,canonical_error_code,is_historical,created_at,
            (SELECT instance_id FROM messaging_channels WHERE organization_id=$1 AND id=$3) AS instance_id,
            (SELECT provider FROM messaging_channels WHERE organization_id=$1 AND id=$3) AS channel_provider,
            EXISTS(SELECT 1 FROM chatwoot_mirror_attempts WHERE organization_id=$1 AND job_id=$4) AS has_mirror_attempt,
            CASE WHEN $5::boolean THEN ${reviewedMessageHashSql} END AS reviewed_hash
            FROM messaging_messages m WHERE organization_id=$1 AND id=$2 AND channel_id=$3`,
          [org, job.message_id, c.channel_id,job.id,job.payload.reviewedInboxTarget!==undefined||job.payload.preDispatchRecovery!==undefined],
        )
      ).rows[0];
      if (!message)
        throw new IntegrationError("INTEGRATION_MESSAGE_NOT_FOUND", 404);
      const contact = (
        await t.query<{
          id: string;
          external_id: string;
          display_name: string | null;
        }>(
          `SELECT contact.id,contact.external_id,contact.display_name FROM messaging_contacts contact
        JOIN messaging_conversations conversation ON conversation.organization_id=contact.organization_id AND conversation.contact_id=contact.id WHERE conversation.organization_id=$1 AND conversation.id=$2`,
          [org, message.conversation_id],
        )
      ).rows[0];
      if (!contact)
        throw new IntegrationError("INTEGRATION_CONTACT_NOT_FOUND", 404);
      const map = (
        await t.query<ConversationMap>(
          "SELECT contact_id,source_id,remote_conversation_id FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2 AND conversation_id=$3",
          [org, c.id, message.conversation_id],
        )
      ).rows[0];
      const mappedMessage = (
        await t.query<{ remote_message_id: string }>(
          "SELECT remote_message_id FROM chatwoot_messages WHERE organization_id=$1 AND integration_id=$2 AND message_id=$3",
          [org, c.id, message.id],
        )
      ).rows[0];
      const owner=(await t.query<{executor:string;automation_id:string|null;remote_binding_id:string|null;revision:number}>(
        'SELECT executor,automation_id,remote_binding_id,revision FROM attendance_owners WHERE organization_id=$1 AND channel_id=$2',[org,c.channel_id])).rows[0];
      if(job.payload.preDispatchRecovery){
        const recovery=z.object({messageHash:z.string()}).parse(job.payload.preDispatchRecovery);
        if(message.reviewed_hash!==recovery.messageHash || message.is_historical || message.content.type!=='TEXT'
          || message.direction!=='INCOMING' || message.source!=='CONTACT' || !map)
          throw new IntegrationError('CHATWOOT_RECOVERY_REVIEW_CHANGED',409);
      }
      return { a, c, message, contact, map, mappedMessage,owner };
    });
    const { a, c, message, contact } = context;
    const externalObserved=message.source==='EXTERNAL_OBSERVED';
    const originLabel='[Saída observada no WhatsApp]';
    if (
      message.direction === "OUTGOING" &&
      ["ACCEPTED", "SENDING", "UNKNOWN"].includes(message.state)
    ) {
      await finish(job);
      return;
    }
    const client = env.client(a),
      accountId = Number(a.account_id),
      inboxId = Number(c.inbox_id);
    if(!a.destination)throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
    if (job.payload.requiresNativeReceipt === true || job.mirrorLane) {
      const reviewed=job.payload.reviewedInboxTarget!==undefined;
      const newObserved=job.payload.qrObservationId!==undefined&&z.uuid().safeParse(job.payload.qrObservationId).success;
      const target = z.object({ revision:z.number().int(), account:z.string(), inbox:z.string(),credentialRevision:z.number().int().optional(),phoneHash:z.string().optional(),messageHash:z.string().optional(),
        instance:z.uuid(), conversation:z.string(), contact:z.string(), sourceHash:z.string() }).safeParse(job.payload.admittedInboxTarget??job.payload.reviewedInboxTarget);
      const individualMirror=(message.direction==='INCOMING'&&message.source==='CONTACT')||
        ((reviewed||newObserved)&&message.direction==='OUTGOING'&&message.source==='EXTERNAL_OBSERVED');
      if (!target.success || !individualMirror || message.is_historical || ((reviewed||newObserved)&&(target.data.credentialRevision!==a.credential_version
        ||target.data.phoneHash!==createHash('sha256').update(contact.external_id).digest('hex')))
        || (reviewed&&target.data.messageHash!==message.reviewed_hash)
        || !context.map || String(context.map.remote_conversation_id)!==target.data.conversation
        || String(context.map.contact_id)!==target.data.contact || createHash('sha256').update(context.map.source_id).digest('hex')!==target.data.sourceHash
        || String(a.account_id)!==target.data.account || String(c.inbox_id)!==target.data.inbox
        || a.destination.revision!==target.data.revision || message.instance_id!==target.data.instance)
        throw new IntegrationError('CHATWOOT_LIVE_CONTEXT_CHANGED',409);
      if(reviewed||newObserved)await verifyReviewedContact(client,accountId,inboxId,Number(context.map.remote_conversation_id),{
        contact_id:String(context.map.contact_id),source_id:context.map.source_id,phone:contact.external_id});
    }
    // A sibling may only acknowledge or patch the already confirmed remote message.
    // Recheck after claim, even if another process removed or replaced the mapping.
    if (job.payload.reviewedStatusLeader !== undefined) {
      const mappedMessage=context.mappedMessage,conversation=context.map,revision=a.destination.revision;
      if(!mappedMessage || !conversation || !z.uuid().safeParse(job.payload.reviewedStatusLeader).success)
        throw new IntegrationError('CHATWOOT_REVIEW_RECEIPT_CHANGED',409);
      const receipt=await tx(org,t=>t.query(`SELECT 1 FROM chatwoot_mirror_attempts WHERE organization_id=$1 AND integration_id=$2
        AND job_id=$3 AND message_id=$4 AND channel_id=$5 AND account_id=$6 AND inbox_id=$7 AND conversation_id=$8
        AND remote_conversation_id=$9 AND remote_message_id=$10 AND state='CONFIRMED' AND destination_revision=$11`,
        [org,c.id,job.payload.reviewedStatusLeader,message.id,c.channel_id,accountId,inboxId,message.conversation_id,
          conversation.remote_conversation_id,mappedMessage.remote_message_id,revision]));
      if(!receipt.rowCount)throw new IntegrationError('CHATWOOT_REVIEW_RECEIPT_CHANGED',409);
    }
    const attendanceScope:ChatwootObservationScope={organizationId:org,channelId:c.channel_id,integrationId:c.id,
      destinationRevision:a.destination.revision,credentialRevision:a.credential_version,accountId,inboxId};
    const priorNative=job.payload.liveIngressProof===undefined?undefined:liveIngressProofSchema.safeParse(job.payload.liveIngressProof);
    if(!context.mappedMessage&&typeof job.payload.remoteMessageId!=='number'&&priorNative!==undefined){
      if(job.payload.mirrorProtocol!==LIVE_INGRESS_PROTOCOL||!priorNative.success||!context.map
        ||priorNative.data.organization_id!==org||priorNative.data.integration_id!==c.id
        ||priorNative.data.instance_id!==message.instance_id||priorNative.data.destination_revision!==attendanceScope.destinationRevision
        ||priorNative.data.credential_revision!==a.credential_version||priorNative.data.base_url!==a.base_url
        ||priorNative.data.account_id!==accountId||priorNative.data.inbox_id!==inboxId
        ||priorNative.data.broker_message_id!==message.id||priorNative.data.conversation_id!==Number(context.map.remote_conversation_id))
        throw new IntegrationError('CHATWOOT_LIVE_REQUEST_CONFLICT',409);
    }
    const historical=message.is_historical;
    if(job.payload.metaStandby!==undefined){
      const target=z.object({channel:z.uuid(),account:z.string(),inbox:z.string(),revision:z.string()}).safeParse(job.payload.metaStandby);
      const validCopy=(message.direction==='INCOMING'&&message.source==='CONTACT')||
        (message.direction==='OUTGOING'&&externalObserved&&['SENT','DELIVERED','READ'].includes(message.state));
      if(!target.success||!historical||job.payload.historical!==true||!validCopy
        ||message.content.type!=='TEXT'||message.channel_provider!=='META'
        ||target.data.channel!==c.channel_id||target.data.account!==String(a.account_id)
        ||target.data.inbox!==String(c.inbox_id)||target.data.revision!==String(a.destination.revision))
        throw new IntegrationError('CHATWOOT_HISTORY_RECEIPT_CONFLICT',409);
    }
    if(historical){
      const capability=await client.historyImportCapability(accountId,{organizationId:org,integrationId:c.id,inboxId});
      if(!context.map&&capability.supports_silent_bootstrap!==true)throw new IntegrationError('CHATWOOT_HISTORY_UNSUPPORTED');
    }
    const brokerOwnsConversation=!historical&&context.owner?.executor==='BROKER'&&context.owner.remote_binding_id===null;
    let media: BinaryMedia | undefined;
    let arrivalText:string|undefined;
    if (
      !context.mappedMessage &&
      typeof job.payload.remoteMessageId !== "number" &&
      message.content.type === "MEDIA"
    ) {
      const mediaId=message.content.mediaId;
      if(job.payload.inboundMediaNotice && !inboundNoticesEnabled(org,c.channel_id))
        throw new IntegrationError('CHATWOOT_INBOUND_NOTICE_PAUSED',409);
      if(!historical && message.direction==='INCOMING' && message.source==='CONTACT' && inboundNoticesEnabled(org,c.channel_id)){
        arrivalText=unavailableMediaText(job.payload.inboundMediaNotice);
        if(!arrivalText && !message.has_mirror_attempt && !priorNative && !originalMirrorOperation){
          arrivalText=await tx(org,async t=>{
            const proof=await readTerminalInboundMedia(t,org,job.id);
            if(!proof || proof.possible_effect)return;
            await progress(job,{inboundMediaNotice:proof.reason},t);
            return unavailableMediaText(proof.reason);
          });
        }
      }
      if(!arrivalText){
        if (!options.media) throw new MediaError("MEDIA_NOT_CONFIGURED");
        media = {
          ...(await options.media.read(org, mediaId)),
          ...(message.content.caption ? { caption: message.content.caption } : {}),
        };
      }
    }
    let map = context.map;
    if(!map&&historical){
      await beforeExternal(job,'IMPORT_HISTORY');
      const receipt=await client.bootstrapHistoryConversation(accountId,{organizationId:org,integrationId:c.id,inboxId,
        brokerContactId:contact.id,brokerConversationId:message.conversation_id,phone:contact.external_id,
        name:(contact.display_name??(contact.external_id.startsWith('bsuid_')?'WhatsApp · '+contact.external_id.slice(-8):'+'+contact.external_id)).slice(0,160),
        ...(job.payload.metaStandby?{observed:true}:{}),occurredAt:Math.floor(message.created_at.getTime()/1000)});
      map=await tx(org,async t=>{
        await lockAttendanceChannel(t,org,c.channel_id);
        await t.query(`INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,integration_id,conversation_id) DO NOTHING`,
          [org,c.id,message.conversation_id,receipt.contact_id,receipt.source_id,receipt.conversation_id]);
        const canonical=(await t.query<ConversationMap>(`SELECT contact_id,source_id,remote_conversation_id FROM chatwoot_conversations
          WHERE organization_id=$1 AND integration_id=$2 AND conversation_id=$3`,[org,c.id,message.conversation_id])).rows[0];
        if(!canonical||String(canonical.contact_id)!==String(receipt.contact_id)||canonical.source_id!==receipt.source_id)
          throw new IntegrationError('CHATWOOT_HISTORY_RECEIPT_CONFLICT');
        return canonical;
      });
    }
    if (!map && !context.mappedMessage && canLookUpRoute(process.env.BRANEF_PERMANENT_REENTRY_SCOPE,attendanceScope,{
      kind:job.kind,payload:job.payload,direction:message.direction,source:message.source,
      attempted:message.has_mirror_attempt,owned:brokerOwnsConversation,
    })) {
      const prior=await tx(org,t=>previousRoute(t,attendanceScope,message.conversation_id));
      if(prior){
        // This is still pre-dispatch. Do not link a contact or create a second
        // remote conversation when a permanent route exists for this contact.
        const remote=Number(prior.remote_conversation_id),person=Number(prior.contact_id);
        await options.assertIdentity?.(org,c.channel_id);
        await validateBrokerInbox();
        await verifyReviewedContact(client,accountId,inboxId,remote,{...prior,phone:contact.external_id});
        // Recheck the observed event under the channel lock after reading the current JRC state.
        const observed=await tx(org,async t=>(await t.query<{last_observation_id:string|null}>(`
          SELECT last_observation_id FROM chatwoot_attendance_controls
          WHERE organization_id=$1 AND channel_id=$2 AND integration_id=$3 AND remote_conversation_id=$4
            AND account_id=$5 AND inbox_id=$6 AND destination_revision=$7`,
          [org,c.channel_id,c.id,remote,accountId,inboxId,attendanceScope.destinationRevision])).rows[0]);
        const canonical=await client.attendanceConversation(accountId,remote);
        if(!canResumeVerifiedRoute(process.env.BRANEF_PERMANENT_REENTRY_SCOPE,attendanceScope,canonical,remote,person))
          throw new IntegrationError('CHATWOOT_CONTROL_INVALID',409);
        await tx(org,async t=>{
          await lockAttendanceChannel(t,org,c.channel_id);
          if(!await isOrganizationActive(t,org))throw new IntegrationError('INTEGRATION_PAUSED',409);
          const valid=await t.query(`SELECT 1 FROM attendance_owners o JOIN chatwoot_connections c
            ON c.organization_id=o.organization_id AND c.channel_id=o.channel_id
            WHERE o.organization_id=$1 AND o.channel_id=$2 AND c.id=$3 AND o.revision=$4
              AND o.executor='BROKER' AND o.remote_binding_id IS NULL AND c.status='READY'
              AND chatwoot_channel_identity_ready(o.organization_id,o.channel_id) FOR SHARE OF o,c`,
            [org,c.channel_id,c.id,context.owner?.revision]);
          const checked=await previousRoute(t,attendanceScope,message.conversation_id);
          if(!valid.rowCount || checked?.remote_conversation_id!==prior.remote_conversation_id ||
            checked.contact_id!==prior.contact_id || checked.source_id!==prior.source_id ||
            !await rotate(t,attendanceScope,message.conversation_id,remote,person,prior.source_id,false,observed?.last_observation_id??undefined))
            throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
          await initializeChatwootAttendanceMap(t,attendanceScope,{conversationId:message.conversation_id,
            remoteConversationId:remote,canonical,rotated:true});
          await progress(job,{contactId:person,sourceId:prior.source_id,conversationId:remote},t);
        });
        map=prior;
      }
    }
    async function validateBrokerInbox(){
      const policy=await client.attendanceInbox(accountId,inboxId);
      if(policy.id!==inboxId||policy.channel_type!=='Channel::Api')throw new IntegrationError('CHATWOOT_BINDING_MISMATCH',409);
      if(policy.greeting_enabled!==false||policy.enable_auto_assignment!==false)throw new IntegrationError('CHATWOOT_ATTENDANCE_POLICY_REQUIRES_CONFIGURATION',409);
      if(await client.inboxFlowBot(accountId,inboxId))throw new IntegrationError('ATTENDANCE_REMOTE_EXECUTOR_CONFLICT',409);
    }
    if (!map) {
      let contactId =
        typeof job.payload.contactId === "number"
          ? job.payload.contactId
          : await client.findContact(accountId, contact.external_id);
      if (!contactId) {
        await beforeExternal(job, "CREATE_CONTACT");
        contactId = await client.createContact(accountId, {
          inboxId,
          phone: contact.external_id,
          name: contact.display_name ?? "+" + contact.external_id,
          identifier: `jrc-${org}-${contact.id}`,
        });
      }
      await progress(job, { contactId });
      if (typeof job.payload.sourceId !== "string")
        await beforeExternal(job, "LINK_CONTACT");
      const sourceId =
        typeof job.payload.sourceId === "string"
          ? job.payload.sourceId
          : await client.linkContactInbox(
              accountId,
              contactId,
              inboxId,
              `jrc-${contact.id}`,
            );
      await progress(job, { sourceId });
      if (typeof job.payload.conversationId !== "number")
        await beforeExternal(job, "CREATE_CONVERSATION");
      const flowOwnsInbox = await tx(org, async t => Boolean((await t.query(`select 1 from flow_chatwoot_bindings b
        join flow_features f on f.organization_id=b.organization_id and f.enabled and f.revision=b.feature_revision
        join chatwoot_accounts a on a.organization_id=b.organization_id and a.status='READY' and a.account_id=b.account_id and a.credential_version=b.credential_version
        join chatwoot_destinations d on d.organization_id=b.organization_id and d.approval_status='APPROVED' and d.revision=b.destination_revision
        where b.organization_id=$1 and b.inbox_id=$2 and b.status='READY'`, [org, inboxId])).rowCount));
      if(brokerOwnsConversation)await validateBrokerInbox();
      const conversationId =
        typeof job.payload.conversationId === "number"
          ? job.payload.conversationId
          : await client.createConversation(accountId, {
              inboxId,
              contactId,
              sourceId,
              ...(historical||flowOwnsInbox||brokerOwnsConversation ? { status: 'pending' as const } : {}),
            });
      await progress(job, { conversationId });
      const canonical=brokerOwnsConversation?await client.attendanceConversation(accountId,conversationId):undefined;
      const reusing=canonical && job.kind==='MIRROR_MESSAGE' && message.direction==='INCOMING' &&
        message.source==='CONTACT' && !message.has_mirror_attempt &&
        canReuse(process.env.BRANEF_PERMANENT_REENTRY_SCOPE,attendanceScope,canonical,conversationId,contactId,process.env.BRANEF_REVIEWED_REENTRY_PAIR,message.conversation_id) &&
        await tx(org,async t=>Boolean((await t.query(
          'SELECT 1 FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2 AND remote_conversation_id=$3 AND conversation_id<>$4',
          [org,c.id,conversationId,message.conversation_id])).rowCount));
      if(reusing)await verifyReviewedContact(client,accountId,inboxId,conversationId,{
        contact_id:String(contactId),source_id:sourceId,phone:contact.external_id});
      await tx(org, async t => {
        await lockAttendanceChannel(t,org,c.channel_id);
        const rotated=reusing && await rotate(t,attendanceScope,message.conversation_id,conversationId,contactId,sourceId,canonical?.status==='open');
        await t.query(
            `INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organization_id,integration_id,conversation_id) DO NOTHING`,
            [
              org,
              c.id,
              message.conversation_id,
              contactId,
              sourceId,
              conversationId,
            ],
          );
        if(canonical)await initializeChatwootAttendanceMap(t,attendanceScope,{conversationId:message.conversation_id,remoteConversationId:conversationId,canonical,rotated:!!rotated});
      });
      map = {
        contact_id: String(contactId),
        source_id: sourceId,
        remote_conversation_id: String(conversationId),
      };
    } else if(brokerOwnsConversation){
      const initialized=await tx(org,async t=>Boolean((await t.query(`SELECT 1 FROM chatwoot_attendance_controls
        WHERE organization_id=$1 AND conversation_id=$2 AND integration_id=$3 AND destination_revision=$4`,[org,message.conversation_id,c.id,attendanceScope.destinationRevision])).rowCount));
      if(!initialized){
        const canonical=await client.attendanceConversation(accountId,Number(map.remote_conversation_id));
        await tx(org,t=>initializeChatwootAttendanceMap(t,attendanceScope,{conversationId:message.conversation_id,remoteConversationId:Number(map!.remote_conversation_id),canonical}));
      }
    }
    let remoteMessageId = context.mappedMessage
      ? Number(context.mappedMessage.remote_message_id)
      : typeof job.payload.remoteMessageId === "number"
        ? job.payload.remoteMessageId
        : undefined;
    if(historical){
      if(message.content.type!=='TEXT'||!['SENT','DELIVERED','READ','FAILED'].includes(message.state))throw new IntegrationError('CHATWOOT_CONTENT_UNSUPPORTED');
      await beforeExternal(job,'IMPORT_HISTORY');
      const importedId=await client.importHistoryMessage(accountId,Number(map.remote_conversation_id),{
        organizationId:org,integrationId:c.id,inboxId,brokerMessageId:message.id,text:message.content.text,incoming:message.direction==='INCOMING',
        ...(job.payload.metaStandby&&externalObserved?{observed:true}:{}),
        occurredAt:Math.floor(message.created_at.getTime()/1000),status:message.state.toLowerCase() as 'sent'|'delivered'|'read'|'failed'});
      if(remoteMessageId&&remoteMessageId!==importedId)throw new IntegrationError('CHATWOOT_HISTORY_RECEIPT_CONFLICT');
      remoteMessageId=importedId;
      await progress(job,{remoteMessageId});
    }
    if (!remoteMessageId) {
      const text =
        message.content.type === "TEXT"
          ? externalObserved?`${originLabel}\n${message.content.text}`:message.content.text
          : message.content.type === "TEMPLATE"
            ? message.content.name
            : arrivalText;
      if (!text && !media)
        throw new IntegrationError("CHATWOOT_CONTENT_UNSUPPORTED");
      await progress(job, {
        conversationId: Number(map.remote_conversation_id),
      });
      const nativeScope=message.instance_id?{organization_id:org,integration_id:c.id,instance_id:message.instance_id,
        destination_revision:attendanceScope.destinationRevision}:undefined;
      const protocol=await selectLiveMirrorProtocol({client,scope:nativeScope,accountId,inboxId,
        recorded:job.payload.mirrorProtocol,hasPriorAttempt:message.has_mirror_attempt,operation:originalMirrorOperation,
        ...(media?{mediaBytes:media.bytes.byteLength}:{}),
        requireOriginalTime:job.payload.preDispatchRecovery!==undefined})
        .catch((error:unknown)=>{
          // A failed capability probe has not sent the message. Keep its job retryable.
          if ((job.mirrorLane || job.payload.requiresNativeReceipt === true) && !message.has_mirror_attempt && error instanceof ChatwootError)
            throw new IntegrationError('CHATWOOT_NATIVE_RECEIPT_REQUIRED',409);
          throw error;
        });
      const cardArrival = message.direction==='INCOMING' && message.source==='CONTACT' && message.content.type==='TEXT' && message.content.arrivalNotice==='CONTACT_CARD';
      if ((arrivalText || cardArrival || job.mirrorLane || job.payload.requiresNativeReceipt === true) && protocol !== LIVE_INGRESS_PROTOCOL)
        throw new IntegrationError('CHATWOOT_NATIVE_RECEIPT_REQUIRED',409);
      const previousNativeProof=job.payload.liveIngressProof;
      const presentationText=media?(externalObserved?`${originLabel}${message.content.type==='MEDIA'&&message.content.caption?'\n'+message.content.caption:''}`:media.caption??''):text!;
      const nativeBody=protocol===LIVE_INGRESS_PROTOCOL?client.liveIngress().prepare(nativeScope!,{
        broker_message_id:message.id,conversation_id:Number(map.remote_conversation_id),
        message_type:message.direction==='INCOMING'?'incoming':'outgoing',message_origin:externalObserved?'EXTERNAL_OBSERVED':'LIVE',content:presentationText,
        ...(priorNative?.success?(priorNative.data.occurred_at===undefined?{}:{occurred_at:priorNative.data.occurred_at})
          :{occurred_at:Math.floor(message.created_at.getTime()/1000)})},media):undefined;
      if(job.mirrorLane)await tx(org,t=>assertPilotBinding(t,job.mirrorLane!));
      // Older workers keep this original fenced and cannot reconcile or replay it.
      await beforeExternal(job,job.payload.preDispatchRecovery?'RECOVER_PRE_DISPATCH':'SEND_MESSAGE');
      let proof:LiveIngressProof|undefined;
      const assertInboxTarget = async (t:TenantTransaction) => {
        if (job.payload.requiresNativeReceipt !== true && !job.mirrorLane) return;
        const target = await t.query(`SELECT 1 FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2
          AND conversation_id=$3 AND remote_conversation_id=$4 AND contact_id=$5 AND source_id=$6 FOR SHARE`,
          [org,c.id,message.conversation_id,map!.remote_conversation_id,map!.contact_id,map!.source_id]);
        if (!target.rowCount) throw new IntegrationError('CHATWOOT_LIVE_CONTEXT_CHANGED',409);
        if(job.payload.preDispatchRecovery){
          const approved=await t.query(`SELECT 1 FROM integration_jobs j JOIN chatwoot_connections c
            ON c.organization_id=j.organization_id AND c.id=j.integration_id JOIN messaging_messages m
            ON m.organization_id=j.organization_id AND m.id=j.message_id
            WHERE j.organization_id=$1 AND j.id=$2 AND j.lease_token=$3 AND ${liveText}
            AND j.payload->'preDispatchRecovery'->>'messageHash'=${reviewedMessageHashSql}
              AND EXISTS(SELECT 1 FROM messaging_conversations current_cycle WHERE current_cycle.organization_id=m.organization_id
                AND current_cycle.id=m.conversation_id AND current_cycle.remote_conversation_key IS NULL)
              AND NOT EXISTS(SELECT 1 FROM integration_jobs s WHERE s.organization_id=j.organization_id
                AND s.message_id=j.message_id AND s.id<>j.id) FOR SHARE OF m`,[org,job.id,job.lease_token]);
          if(!approved.rowCount)throw new IntegrationError('CHATWOOT_RECOVERY_REVIEW_CHANGED',409);
        }
        // Capability and media reads occur after claim. Recheck the positive
        // isolation proof before recording a dispatch and before the native POST.
        const isolated = await t.query(`SELECT 1 FROM integration_jobs j
          JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
          WHERE j.organization_id=$1 AND j.id=$2 AND j.integration_id=$3 AND j.message_id=$4
            AND (NOT(j.payload ? 'qrObservationId') OR ${firstQrObservation})
            ${job.mirrorLane?.individualOnly?`AND (${admittedIndividual})`:''}
            AND (${noUnknown(org)} OR (${independentMirror}))`,[org,job.id,c.id,message.id]);
        if (!isolated.rowCount) throw new IntegrationError('CHATWOOT_MIRROR_ISOLATION_CHANGED',409);
      };
      const allowLockRetry = options.preDispatchTimeoutOrganizations?.has(org) && externalObserved && !historical &&
        message.direction === 'OUTGOING' && message.content.type === 'TEXT' && !media &&
        !job.mirrorLane && job.kind === 'MIRROR_MESSAGE' && job.attempts === 1 && originalMirrorOperation === undefined &&
        !message.has_mirror_attempt && previousNativeProof === undefined && job.payload.mirrorProtocol === undefined;
      let serverTimeout: DatabaseError | undefined;
      const start = (retrying: boolean) => tx(org,async t=>{
        try {
          await assertChatwootMirrorContext(t,a,c,message.instance_id);
        } catch (error) {
          // Only a server cancellation in this read/lock guard can be retried. A failed
          // COMMIT, failed ROLLBACK, connection loss or later dispatch cannot match it.
          if (allowLockRetry && error instanceof DatabaseError && error.code === '57014' &&
              error.message === 'canceling statement due to statement timeout') serverTimeout = error;
          throw error;
        }
        if (retrying) {
          // These FKs take KEY SHARE on the canonical message when inserting a
          // job, attempt or map. Lock the parent first, then read the family in
          // a fresh READ COMMITTED statement to see any insert we waited for.
          const current = await t.query<{state:string}>(`SELECT m.state FROM integration_jobs j
            JOIN messaging_messages m ON m.organization_id=j.organization_id AND m.id=j.message_id
            JOIN messaging_conversations cv ON cv.organization_id=m.organization_id AND cv.channel_id=m.channel_id AND cv.id=m.conversation_id
            JOIN chatwoot_conversations cm ON cm.organization_id=j.organization_id AND cm.integration_id=j.integration_id AND cm.conversation_id=cv.id
            JOIN qr_outbound_observations o ON o.organization_id=m.organization_id AND o.message_id=m.id
              AND o.channel_id=m.channel_id AND o.conversation_id=cv.id AND o.provider_message_id=m.upstream_message_id
            WHERE j.organization_id=$1 AND j.id=$2 AND j.integration_id=$3 AND j.message_id=$4 AND j.lease_token=$5
              AND j.kind='MIRROR_MESSAGE' AND j.status='RUNNING' AND j.attempts=1 AND j.lease_expires_at>clock_timestamp()+interval '20 seconds'
              AND j.dedupe_key='message:'||m.id::text||':SENT' AND j.payload->>'operation'='SEND_MESSAGE'
              AND j.payload-ARRAY['operation','contactId','conversationId','sourceId']='{}'::jsonb
              AND (NOT(j.payload ? 'contactId') OR j.payload->>'contactId'=cm.contact_id::text)
              AND (NOT(j.payload ? 'conversationId') OR j.payload->>'conversationId'=cm.remote_conversation_id::text)
              AND (NOT(j.payload ? 'sourceId') OR j.payload->>'sourceId'=cm.source_id)
              AND m.channel_id=$6 AND m.conversation_id=$7 AND cm.remote_conversation_id=$8 AND cm.contact_id=$9 AND cm.source_id=$10
              AND cv.recipient_kind='INDIVIDUAL' AND cv.remote_conversation_key IS NULL AND m.direction='OUTGOING' AND m.source='EXTERNAL_OBSERVED'
              AND m.state IN ('SENT','DELIVERED','READ') AND chatwoot_channel_identity_ready(j.organization_id,m.channel_id)
              AND NOT m.is_historical AND m.provider_scope='' AND m.content=$11::jsonb AND m.content->>'type'='TEXT'
              AND o.provider_scope='' AND o.disposition='EXTERNAL_OBSERVED' AND NOT o.blocking AND o.content=m.content
            FOR UPDATE OF j,m FOR SHARE OF cv,cm,o`, [org,job.id,c.id,message.id,job.lease_token,c.channel_id,message.conversation_id,
              map!.remote_conversation_id,map!.contact_id,map!.source_id,JSON.stringify(message.content)]);
          if (current.rowCount!==1) throw new ChatwootError('CHATWOOT_LIVE_CONTEXT_CHANGED',false,true);
          const untouched = await t.query(`WITH siblings AS MATERIALIZED (
            SELECT (integration_id=$3 AND kind='MIRROR_MESSAGE' AND status='PENDING' AND attempts=0 AND payload='{}'::jsonb
              AND lease_token IS NULL AND lease_expires_at IS NULL AND last_error IS NULL AND (
                (dedupe_key='message:'||message_id::text||':DELIVERED' AND $5 IN ('DELIVERED','READ')) OR
                (dedupe_key='message:'||message_id::text||':READ' AND $5='READ'))) AS pristine
            FROM integration_jobs WHERE organization_id=$1 AND message_id=$4 AND id<>$2 ORDER BY id FOR UPDATE)
            SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM siblings WHERE pristine IS NOT TRUE)
              AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts WHERE organization_id=$1 AND (message_id=$4 OR job_id=$2))
              AND NOT EXISTS(SELECT 1 FROM chatwoot_messages WHERE organization_id=$1 AND message_id=$4)`,
            [org,job.id,c.id,message.id,current.rows[0]!.state]);
          if (!untouched.rowCount) throw new ChatwootError('CHATWOOT_LIVE_CONTEXT_CHANGED',false,true);
        }
        if(job.mirrorLane)await verifyPilotConnection(t,job.mirrorLane);
        await assertInboxTarget(t);
        if(previousNativeProof!==undefined){
          const prior=liveIngressProofSchema.safeParse(previousNativeProof);
          if(!prior.success||!nativeBody)throw new ChatwootError('CHATWOOT_LIVE_CONFIRMATION_PENDING',false,true);
          const rejected=(await t.query<{state:string}>(`SELECT state FROM chatwoot_mirror_attempts a
            WHERE a.organization_id=$1 AND a.id=$2 AND a.job_id=$3 AND a.integration_id=$4 AND a.message_id=$5
              AND a.channel_id=$6 AND a.destination_revision=$7 AND a.account_id=$8 AND a.inbox_id=$9
              AND a.remote_conversation_id=$10 AND a.conversation_id=$11
              AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts other WHERE other.organization_id=a.organization_id
                AND other.integration_id=a.integration_id AND other.message_id=a.message_id AND other.id<>a.id
                AND other.state IN('DISPATCHED','UNKNOWN')) FOR UPDATE OF a`,
            [org,prior.data.attempt_id,job.id,c.id,message.id,c.channel_id,attendanceScope.destinationRevision,accountId,inboxId,
              Number(map!.remote_conversation_id),message.conversation_id])).rows[0];
          assertRejectedNativeRetry(prior.data,nativeBody,{account_id:accountId,inbox_id:inboxId,
            credential_revision:a.credential_version,base_url:a.base_url},rejected?.state);
        }
        const value=await beginChatwootMirrorAttempt(t,attendanceScope,{jobId:job.id,leaseToken:job.lease_token,messageId:message.id,
          conversationId:message.conversation_id,remoteConversationId:Number(map!.remote_conversation_id)});
        if(nativeBody)proof=liveIngressProofSchema.parse({...liveIngressLookup(nativeBody),attempt_id:value.id,
          account_id:accountId,inbox_id:inboxId,credential_revision:a.credential_version,base_url:a.base_url,
          ...(nativeBody.occurred_at===undefined?{}:{occurred_at:nativeBody.occurred_at})});
        const patch={mirrorProtocol:protocol,...(proof?{liveIngressProof:proof}:{})};
        const saved=await t.query(`UPDATE integration_jobs SET payload=payload||$4::jsonb
          WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' AND lease_expires_at>clock_timestamp() RETURNING id`,
          [org,job.id,job.lease_token,JSON.stringify(patch)]);
        if(!saved.rowCount)throw new IntegrationError('INTEGRATION_LEASE_LOST',409);
        return {attempt:value,patch};
      });
      const acquireAttempt = async () => {
        const backoff = [100, 400];
        for (let tries = 0; ; tries++) {
          serverTimeout = undefined;
          try {
            return await start(tries > 0);
          } catch (error) {
            if (tries > 0 && error instanceof IntegrationError) {
              throw new ChatwootError(error.code,false,true);
            }
            const wait = backoff[tries];
            if (!serverTimeout || error !== serverTimeout || wait === undefined) throw error;
            await delay(wait);
          }
        }
      };
      const delayedMirror=!nativeBody && message.direction==='INCOMING' && message.source==='CONTACT' &&
        surveyScope(org).length>0 && await tx(org,t=>isDelayedContactMirror(t,attendanceScope,message.conversation_id,
          Number(map.remote_conversation_id),message.created_at,job.created_at));
      const started = await acquireAttempt();
      const attempt=started.attempt;Object.assign(job.payload,started.patch);
      const assertCurrent=async(t:TenantTransaction,beforePost=false)=>{
        await assertChatwootMirrorContext(t,a,c,message.instance_id);
        if(job.mirrorLane)await verifyPilotConnection(t,job.mirrorLane);
        await assertInboxTarget(t);
        const recordPost=beforePost&&job.mirrorLane;
        const lease=await t.query(`${recordPost?`UPDATE integration_jobs SET payload=CASE WHEN payload->'liveMirrorClaim' ? 'postGuardedAt' THEN payload ELSE
          jsonb_set(payload,'{liveMirrorClaim,postGuardedAt}',to_jsonb(clock_timestamp())) END`:'SELECT id FROM integration_jobs'}
          WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='RUNNING' AND lease_expires_at>clock_timestamp()
          ${recordPost?'RETURNING id':'FOR UPDATE'}`,[org,job.id,job.lease_token]);
        if(!lease.rowCount)throw new IntegrationError('INTEGRATION_LEASE_LOST',409);
      };
      const guard=async<T>(_operation:'PERSIST'|'RECEIPT',mutation:boolean,work:()=>Promise<T>)=>{
        await tx(org,t=>assertCurrent(t,mutation));
        const result=await work();
        try{await tx(org,assertCurrent);}
        catch(error){if(mutation)throw new ChatwootError('CHATWOOT_LIVE_CONTEXT_CHANGED',false,true);throw error;}
        return result;
      };
      try { remoteMessageId = nativeBody&&proof
        ?await dispatchNativeLiveMirror({client,body:nativeBody,proof,...(media?{file:media}:{}),guard,
          pin:async value=>{proof=value;await progress(job,{liveIngressProof:value});}})
        :await guard('PERSIST',true,async()=>media
        ? await client.sendMedia(
            accountId,
            Number(map.remote_conversation_id),
            media,
            {
              incoming: message.direction === "INCOMING",
              qr: message.channel_provider === "BAILEYS",
              brokerMessageId: message.id,
              ...metaInboxClock(process.env.JRC_META_API_CLOCK_SCOPE,attendanceScope,message,delayedMirror),
              ...(delayedMirror?{delayedMirror:true}:{}),
              ...(externalObserved?{messageOrigin:'EXTERNAL_OBSERVED' as const}:{}),
              ...(externalObserved?{presentationText}:{}),
            },
          )
        : await client.sendMessage(
            accountId,
            Number(map.remote_conversation_id),
            {
              text: text!,
              incoming: message.direction === "INCOMING",
              brokerMessageId: message.id,
              ...metaInboxClock(process.env.JRC_META_API_CLOCK_SCOPE,attendanceScope,message,delayedMirror),
              ...(delayedMirror?{delayedMirror:true}:{}),
              ...(externalObserved?{messageOrigin:'EXTERNAL_OBSERVED' as const}:{}),
            },
          ));
      } catch(error) {
        try {await tx(org,t=>failChatwootMirrorAttempt(t,attendanceScope,{attemptId:attempt.id,uncertain:!(error instanceof ChatwootError)||error.uncertain}));}
        catch { /* The persisted DISPATCHED attempt stays a barrier. Preserve the original POST outcome. */ }
        throw error;
      }
      try {await tx(org,async t=>{
        await assertCurrent(t);
        await confirmChatwootMirrorAttempt(t,attendanceScope,{attemptId:attempt.id,remoteMessageId:remoteMessageId!});
      });}
      catch {throw new ChatwootError('CHATWOOT_MIRROR_CONFIRMATION_PENDING',false,true);}
      await progress(job, { remoteMessageId });
    }
    await tx(org, (t) =>
      t
        .query(
          `INSERT INTO chatwoot_messages(organization_id,integration_id,message_id,remote_message_id) VALUES($1,$2,$3,$4)
        ON CONFLICT(organization_id,integration_id,message_id) DO NOTHING`,
          [org, c.id, message.id, remoteMessageId],
        )
        .then(() => undefined),
    );
    if(historical){await finish(job);return;}
    // Check only after durable mirror evidence so a failed GET can be retried
    // without sending the contact message twice.
    if(brokerOwnsConversation && job.kind==='MIRROR_MESSAGE' && message.direction==='INCOMING' && message.source==='CONTACT'){
      const remoteId=Number(map.remote_conversation_id);
      const waiting=await tx(org,async t=>(await t.query(`SELECT 1 FROM chatwoot_attendance_controls
        WHERE organization_id=$1 AND channel_id=$2 AND conversation_id=$3 AND integration_id=$4
          AND destination_revision=$5 AND account_id=$6 AND inbox_id=$7 AND remote_conversation_id=$8 AND state='INITIALIZING'`,
        [org,c.channel_id,message.conversation_id,c.id,attendanceScope.destinationRevision,accountId,inboxId,remoteId])).rowCount);
      if(waiting){
        const canonical=await client.attendanceConversation(accountId,remoteId);
        if(canonical.meta.sender.id!==Number(map.contact_id))throw new IntegrationError('CHATWOOT_BINDING_MISMATCH',409);
        await tx(org,t=>initializeChatwootAttendanceMap(t,attendanceScope,{conversationId:message.conversation_id,remoteConversationId:remoteId,canonical}));
      }
    }
    if (
      message.direction === "OUTGOING" &&
      ["SENT", "DELIVERED", "READ", "FAILED"].includes(message.state)
    ) {
      const siblings = await tx(org, (t) =>
        t.query<{ state: string; canonical_error_code: string | null; canonical_message_id:string;provider_message_id:string|null }>(
          `SELECT m.state,m.canonical_error_code,m.id AS canonical_message_id,m.upstream_message_id AS provider_message_id
            FROM chatwoot_messages cm JOIN messaging_messages m ON m.organization_id=cm.organization_id AND m.id=cm.message_id
            WHERE cm.organization_id=$1 AND cm.integration_id=$2 AND cm.remote_message_id=$3 ORDER BY m.created_at,m.id`,
          [org, c.id, remoteMessageId],
        ),
      );
      const states = siblings.rows.map((m) => m.state);
      const state = states.includes("FAILED")
        ? "failed"
        : states.some((s) => ["ACCEPTED", "SENDING", "UNKNOWN"].includes(s))
          ? undefined
          : states.every((s) => s === "READ")
            ? "read"
            : states.every((s) => ["READ", "DELIVERED"].includes(s))
              ? "delivered"
              : "sent";
      if (!state) {
        await finish(job);
        return;
      }
      // One central message can represent several attachments. Pin the same
      // canonical representative across their later delivery/read callbacks.
      const representative=siblings.rows[0];
      const proof=representative&&(state==='failed'||representative.provider_message_id)
        ?{version:1 as const,canonical_message_id:representative.canonical_message_id,provider_message_id:representative.provider_message_id,
          state:state.toUpperCase() as 'SENT'|'DELIVERED'|'READ'|'FAILED'}:undefined;
      await beforeExternal(job, "UPDATE_STATUS");
      await client.updateMessageStatus(
        accountId,
        Number(map.remote_conversation_id),
        remoteMessageId,
        state,
        siblings.rows.find((m) => m.canonical_error_code)
          ?.canonical_error_code ?? undefined,
        proof,
      );
    }
    await finish(job);
  }
  const groups=createChatwootGroupWorker(options,{before:beforeExternal,progress,finish});
  const receiptRecovery=createChatwootService(options);
  async function inspectNativeReceipt(org:string,target?:ScopedMirrorTarget){
    const laneText=target?.individualOnly?admittedIndividual:liveText;
    const mirrorIntegration=target?.integrationId;
    const candidate=await reserveQueueWork(org,'native-receipt',async t=>{
      if(!(await isOrganizationActive(t,org)))return undefined;
      if(target&&!(await t.query(`SELECT 1 FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2
        AND status='UNKNOWN' AND kind='MIRROR_MESSAGE' AND payload->>'mirrorProtocol'=$3 AND payload ? 'liveIngressProof'
        AND available_at<=now() LIMIT 1`,[org,mirrorIntegration,LIVE_INGRESS_PROTOCOL])).rowCount)return undefined;
      if(target&&!await tryLockPilotBinding(t,target))return undefined;
      return(await t.query<{id:string}>(`UPDATE integration_jobs SET available_at=now()+interval '15 seconds'
        WHERE organization_id=$1 AND id=(SELECT j.id FROM integration_jobs j WHERE organization_id=$1 AND status='UNKNOWN'
          AND kind='MIRROR_MESSAGE' AND payload->>'mirrorProtocol'=$2 AND payload ? 'liveIngressProof'
          AND available_at<=now() AND ${outsidePausedGroups(org,'j')} ${target?`AND j.integration_id=$3 AND (j.payload->>'operation'='SEND_MESSAGE'
            OR (j.payload->>'operation' IS NULL AND j.payload->'preDispatchRecovery'->>'operation'='RECOVER_PRE_DISPATCH'))
            AND j.payload->'liveIngressProof' @> $4::jsonb AND EXISTS(SELECT 1 FROM chatwoot_connections c
              WHERE c.organization_id=j.organization_id AND c.id=j.integration_id AND ${laneText})`:''}
          ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
        AND status='UNKNOWN' RETURNING id`,target?[org,LIVE_INGRESS_PROTOCOL,mirrorIntegration,JSON.stringify({
          organization_id:target.organizationId,integration_id:target.integrationId,instance_id:target.instanceId,
          account_id:target.accountId,inbox_id:target.inboxId,base_url:target.origin,
          destination_revision:target.destinationRevision,credential_revision:target.credentialRevision
        })]:[org,LIVE_INGRESS_PROTOCOL])).rows[0];
    });
    if(!candidate)return false;
    try{
      const recovery=target?createChatwootService({...options,transact:(tenant,work)=>tx(tenant,async t=>{
        await assertPilotBinding(t,target);
        return work(t);
      })}):receiptRecovery;
      await recovery.reconcileJob(org,candidate.id,'NATIVE_PERSISTENCE_RECEIPT_RECOVERED',undefined,undefined,3000);
      return true;
    }catch{ return false; /* The indexed due time advances; the original evidence stays intact. */ }
  }
  async function processJob(org: string, job: Job): Promise<void> {
    try {
      if (job.mirrorLane && job.kind !== "MIRROR_MESSAGE") throw new IntegrationError("CHATWOOT_LIVE_CONTEXT_CHANGED",409);
      if (job.kind === "CHATWOOT_REPLY") await receiveReply(job);
      else await mirror(job);
    } catch (error) {
      // A database lock timeout/deadlock can also land between claiming and
      // the first external guard. Release only an untouched first claim. Once
      // a guard, attempt or receipt exists the existing uncertainty rules apply.
      if(job.mirrorLane && job.attempts===1 && ['55P03','40P01'].includes((error as {code?:string})?.code??'')){
        const deferred=await tx(org,t=>t.query(`UPDATE integration_jobs j SET status='PENDING',attempts=attempts-1,
          lease_token=NULL,lease_expires_at=NULL,last_error='CHATWOOT_LIVE_PILOT_BUSY',
          available_at=now()+interval '1 second',updated_at=now()
          WHERE organization_id=$1 AND id=$2 AND integration_id=$3 AND message_id=$4 AND lease_token=$5
          AND kind='MIRROR_MESSAGE' AND status='RUNNING' AND attempts=1 AND lease_expires_at>clock_timestamp()
          AND NOT (payload ?| array['operation','mirrorProtocol','liveIngressProof','remoteMessageId'])
          AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=j.organization_id AND a.integration_id=j.integration_id AND a.message_id=j.message_id)
          AND NOT EXISTS(SELECT 1 FROM chatwoot_messages m WHERE m.organization_id=j.organization_id AND m.integration_id=j.integration_id AND m.message_id=j.message_id)`,
          [org,job.id,job.integration_id,job.message_id,job.lease_token]));
        if(deferred.rowCount)return;
      }
      const idempotentHistory=job.payload.historical===true&&job.payload.operation==='IMPORT_HISTORY';
      const uncertain = job.payload.preDispatchRecovery!==undefined || !idempotentHistory&&
        job.kind === "MIRROR_MESSAGE" &&
        (!(error instanceof IntegrationError) ||
          error.code === "INTEGRATION_LEASE_LOST") &&
        !(error instanceof MediaError) &&
        (!(error instanceof ChatwootError) || error.uncertain);
      const retry =
        (error instanceof IntegrationError &&
            ['INTEGRATION_PAUSED', 'IDENTITY_UNVERIFIED', 'IDENTITY_CONFIRMATION_REQUIRED', 'CHATWOOT_NATIVE_RECEIPT_REQUIRED'].includes(error.code)) ||
        (error instanceof IntegrationError && error.code === 'CHATWOOT_REENTRY_REPLY_PENDING' && job.attempts < 6) ||
        ((error instanceof ChatwootError || error instanceof MediaError) &&
          error.retrySafe &&
          job.attempts < 6);
      const code =
        error instanceof IntegrationError ||
        error instanceof ChatwootError ||
        error instanceof MediaError ||
        error instanceof MessagingRepositoryError
          ? error.code
          : "INTEGRATION_PROCESSING_FAILED";
      const failureDiagnostic=createJobFailureDiagnostic(error,job.attempts,uncertain?'UNKNOWN':retry?'RETRY_SCHEDULED':'FAILED');
      await tx(org, (t) =>
        t
          .query(
            `UPDATE integration_jobs SET status=$4,last_error=$5,failure_diagnostic=$7::jsonb,lease_token=NULL,lease_expires_at=NULL,
        available_at=now()+($6*interval '1 second'),updated_at=now() WHERE organization_id=$1 AND id=$2 AND lease_token=$3`,
            [
              org,
              job.id,
              job.lease_token,
              uncertain ? "UNKNOWN" : retry ? job.payload.historical===true ? 'HISTORY_PENDING' : "PENDING" : "FAILED",
              code,
              Math.min(300, 5 * 2 ** Math.min(job.attempts, 6)),
              JSON.stringify(failureDiagnostic),
            ],
          )
          .then(() => undefined),
      );
    }
  }
  async function runScopedMirrors(target:ScopedMirrorTarget, maximum:number, deadline?:number):Promise<number>{
      const {organizationId:org,integrationId}=target;
      // Hints only. Every action still goes through its original locked claim.
      // Use separate indexable existence checks so completed history is never
      // an input to the correlated fairness and uncertainty checks on idle ticks.
      const hints=await tx(org,async t=>(await t.query<{pending:boolean;receipt:boolean;expired:boolean;bound:boolean}>(`
        SELECT EXISTS(SELECT 1 FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2
          AND status='PENDING' AND available_at<=now() AND kind='MIRROR_MESSAGE' AND payload ? 'admittedInboxTarget'
          AND NOT (payload ? 'reviewedInboxTarget') AND payload->>'historical' IS DISTINCT FROM 'true'
          AND last_error IS DISTINCT FROM 'CHATWOOT_NATIVE_RECEIPT_REQUIRED') AS pending,
        EXISTS(SELECT 1 FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2 AND kind='MIRROR_MESSAGE'
          AND status='UNKNOWN' AND available_at<=now() AND payload ? 'admittedInboxTarget'
          AND payload->>'mirrorProtocol'=$3 AND payload ? 'liveIngressProof') AS receipt,
        EXISTS(SELECT 1 FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2 AND kind='MIRROR_MESSAGE'
          AND status='RUNNING' AND lease_expires_at<=now() AND payload ? 'admittedInboxTarget') AS expired,
        EXISTS(${pilotBinding('$4',target.individualOnly)}) AS bound`,
        [org,integrationId,LIVE_INGRESS_PROTOCOL,JSON.stringify(target)])).rows[0]!);
      if(!hints.bound){
        if(target.individualOnly)return 0;
        throw new IntegrationError('CHATWOOT_LIVE_PILOT_SCOPE_CHANGED',409);
      }
      if(deadline!==undefined && performance.now()>=deadline)return 0;
      const recovered=hints.receipt&&await inspectNativeReceipt(org,target);
      if(!hints.pending&&!hints.expired&&!recovered)return 0;
      const claimDeadline=deadline??performance.now()+5000;
      let completed=target.individualOnly&&recovered?1:0;
      while(completed<maximum && performance.now()<claimDeadline){
        // NOWAIT on the actual queue head protects ordering. Losing that race
        // rolls back this claim before a job or any external effect exists.
        const job=await claim(org,target);
        if(!job)break;
        // Require native persistence for this invocation without changing the
        // recorded authority of legacy jobs returned to the ordinary consumer.
        job.mirrorLane=target;
        await processJob(org,job);
        completed++;
      }
      return completed;
    }
  return {
    // One explicitly reviewed original. Normal worker polls never call this operation.
    async recoverPreDispatch(rawTarget:LiveMirrorTarget,review:unknown,approval?:string){
      const target=liveMirrorTargetSchema.parse(rawTarget);
      const input=preDispatchReviewSchema.parse(review);
      if(approval!==undefined)z.string().regex(/^[0-9a-f]{64}$/).parse(approval);
      const org=target.organizationId;
      const claim=await tx(org,async t=>{
        if(!await isOrganizationActive(t,org)||!await tryLockPilotBinding(t,target))
          throw new IntegrationError('CHATWOOT_LIVE_PILOT_SCOPE_CHANGED',409);
        const keys=[org,target.integrationId,input.jobId,input.messageId,input.conversationId];
        const prior=(await t.query<{digest:string;status:string}>(`SELECT payload->'preDispatchRecovery'->>'digest' AS digest,status
          FROM integration_jobs WHERE organization_id=$1 AND integration_id=$2 AND id=$3 AND message_id=$4
          AND payload->'admittedInboxTarget'->>'conversation'=$5::text AND payload ? 'preDispatchRecovery' FOR UPDATE`,keys)).rows[0];
        if(prior){
          if(approval!==prior.digest)throw new IntegrationError('CHATWOOT_RECOVERY_ALREADY_REVIEWED',409);
          return {...prior,job:undefined};
        }
        const candidate=(await t.query<{fingerprint:string;message_hash:string}>(`SELECT ${reviewedMessageHashSql} AS message_hash,encode(sha256(convert_to(jsonb_build_array(
            j.payload,j.updated_at,j.created_at,j.failure_diagnostic,m.conversation_id,${reviewedMessageHashSql},cv.contact_id,
            ct.external_id,map.source_id,map.contact_id)::text,'UTF8')),'hex') AS fingerprint
          FROM integration_jobs j JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
          JOIN messaging_messages m ON m.organization_id=j.organization_id AND m.id=j.message_id AND m.channel_id=c.channel_id
          JOIN messaging_conversations cv ON cv.organization_id=m.organization_id AND cv.channel_id=m.channel_id AND cv.id=m.conversation_id
          JOIN messaging_contacts ct ON ct.organization_id=cv.organization_id AND ct.id=cv.contact_id
          JOIN chatwoot_conversations map ON map.organization_id=j.organization_id AND map.integration_id=j.integration_id AND map.conversation_id=cv.id
          WHERE j.organization_id=$1 AND j.integration_id=$2 AND j.id=$3 AND j.message_id=$4 AND map.remote_conversation_id=$5
            AND j.status='UNKNOWN' AND j.lease_token IS NULL AND j.lease_expires_at IS NULL AND j.attempts=1
            AND j.last_error='INTEGRATION_PROCESSING_FAILED' AND ${liveText}
            AND j.dedupe_key='message:'||m.id::text||':DELIVERED' AND m.media_id IS NULL AND cv.remote_conversation_key IS NULL
            AND chatwoot_channel_identity_ready(c.organization_id,c.channel_id)
            AND m.provider_scope='' AND length(m.upstream_message_id)>0 AND m.upstream_message_id !~ '[[:space:][:cntrl:]]'
            AND j.payload - ARRAY['admittedInboxTarget','liveMirrorClaim']='{}'::jsonb
            AND j.payload->'liveMirrorClaim' ?& ARRAY['dueAt','eligibleObservedAt','claimedAt','connectionSelectMs','jobSelectMs']
            AND (j.payload->'liveMirrorClaim') - ARRAY['dueAt','eligibleObservedAt','claimedAt','connectionSelectMs','jobSelectMs']='{}'::jsonb
            AND jsonb_typeof(j.payload->'liveMirrorClaim'->'connectionSelectMs')='number'
            AND jsonb_typeof(j.payload->'liveMirrorClaim'->'jobSelectMs')='number'
            AND jsonb_typeof(j.payload->'liveMirrorClaim'->'dueAt')='string'
            AND jsonb_typeof(j.payload->'liveMirrorClaim'->'eligibleObservedAt')='string'
            AND jsonb_typeof(j.payload->'liveMirrorClaim'->'claimedAt')='string'
            AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=j.organization_id AND (a.message_id=j.message_id OR a.job_id=j.id))
            AND NOT EXISTS(SELECT 1 FROM chatwoot_messages mm WHERE mm.organization_id=j.organization_id AND mm.message_id=j.message_id)
            AND NOT EXISTS(SELECT 1 FROM integration_jobs sibling WHERE sibling.organization_id=j.organization_id AND sibling.message_id=j.message_id AND sibling.id<>j.id)
            AND NOT EXISTS(SELECT 1 FROM integration_jobs running WHERE running.organization_id=j.organization_id AND running.integration_id=j.integration_id AND running.status='RUNNING')
            AND NOT EXISTS(SELECT 1 FROM integration_jobs earlier
              LEFT JOIN messaging_messages em ON em.organization_id=earlier.organization_id AND em.id=earlier.message_id
              LEFT JOIN messaging_conversations ec ON ec.organization_id=em.organization_id AND ec.channel_id=em.channel_id AND ec.id=em.conversation_id
              WHERE earlier.organization_id=j.organization_id AND earlier.integration_id=j.integration_id AND earlier.id<>j.id
                AND (earlier.status='UNKNOWN' OR (earlier.status IN ('PENDING','RUNNING') AND
                  ((earlier.created_at,earlier.id)<(j.created_at,j.id) OR em.created_at<m.created_at)))
                AND (ec.contact_id=cv.contact_id OR earlier.payload->>'conversationId'=map.remote_conversation_id::text
                  OR (earlier.status='UNKNOWN' AND ec.contact_id IS NULL AND earlier.payload->>'conversationId' IS NULL)))
          FOR UPDATE OF j,m FOR SHARE OF cv,ct,map`,keys)).rows[0];
        if(!candidate)throw new IntegrationError('CHATWOOT_PRE_DISPATCH_NOT_PROVEN',409);
        const digest=createHash('sha256').update(JSON.stringify([1,target,input,candidate.fingerprint])).digest('hex');
        if(approval===undefined)return {digest,status:'UNKNOWN',job:undefined};
        if(digest!==approval)throw new IntegrationError('CHATWOOT_RECOVERY_REVIEW_CHANGED',409);
        const job=(await t.query<Job>(`UPDATE integration_jobs SET status='RUNNING',attempts=attempts+1,
          lease_token=$3,lease_expires_at=clock_timestamp()+interval '3 minutes',updated_at=clock_timestamp(),
          payload=payload||jsonb_build_object('requiresNativeReceipt',true,'preDispatchRecovery',
            jsonb_build_object('version',1,'digest',$4::text,'writerSha',$5::text,'messageHash',$6::text,
              'fingerprint',$7::text,'previousUpdatedAt',updated_at,'previousAttempts',attempts,'previousError',last_error,
              'previousDiagnostic',failure_diagnostic,'reviewedAt',clock_timestamp()))
          WHERE organization_id=$1 AND id=$2 AND status='UNKNOWN' RETURNING *`,[org,input.jobId,randomUUID(),digest,input.writerSha,candidate.message_hash,candidate.fingerprint])).rows[0];
        if(!job)throw new IntegrationError('CHATWOOT_RECOVERY_REVIEW_CHANGED',409);
        await integrationAudit(t,org,'PRE_DISPATCH_RECOVERY_CLAIMED',job.id,digest);
        return {digest,status:'RUNNING',job};
      });
      const evidence={...input,organizationId:org,integrationId:target.integrationId,inboxId:target.inboxId,digest:claim.digest};
      if(!claim.job)return {...evidence,status:claim.status};
      claim.job.mirrorLane=target;
      await processJob(org,claim.job);
      const status=await tx(org,async t=>(await t.query<{status:string}>('SELECT status FROM integration_jobs WHERE organization_id=$1 AND id=$2',[org,input.jobId])).rows[0]!.status);
      return {...evidence,status};
    },
    // Explicit operator snapshot only. Avoid counting the backlog on every poll.
    async liveMirrorQueue(target:LiveMirrorTarget){
      const {organizationId:org,integrationId}=liveMirrorTargetSchema.parse(target);
      return tx(org,async t=>{
        // Compiling the correlated eligibility checks can exhaust the diagnostic's
        // five-second budget on a large inbox before it returns any counters.
        await t.query("SELECT set_config('statement_timeout','5s',true),set_config('jit','off',true)");
        const result=await t.query(`WITH scoped AS (
          SELECT j.id,j.created_at,j.status,j.last_error,j.payload->>'groupScopeBlocker' AS group_blocker,
            c.inbox_id,(${liveText}) AS lane,(${eligibleJob(org,'$7')} AND ${outsidePausedGroups(org,'j')}
            AND (j.kind<>'CHATWOOT_REPLY' OR NOT(j.integration_id=ANY($3::uuid[]))) AND ${outsideFrozenCohort('$4')}) AS eligible,
            ${claimPriority} AS priority,
            ($5::boolean AND c.status='READY' AND a.status='READY' AND d.approval_status='APPROVED' AND
             chatwoot_channel_identity_ready(c.organization_id,c.channel_id)) AS ready
          FROM integration_jobs j JOIN chatwoot_connections c ON c.organization_id=j.organization_id AND c.id=j.integration_id
          JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
          JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
          WHERE j.organization_id=$1 AND j.integration_id=$2 AND j.status<>'SUCCEEDED'
        ) SELECT count(*) FILTER(WHERE lane AND eligible AND ready)::int AS eligible_live_jobs,
          min(created_at) FILTER(WHERE lane AND eligible AND ready) AS oldest_eligible_created_at,
          extract(epoch from(clock_timestamp()-min(created_at) FILTER(WHERE lane AND eligible AND ready)))::float8 AS oldest_eligible_age_seconds,
          (NOT EXISTS(SELECT 1 FROM scoped WHERE status='RUNNING') AND EXISTS(
            SELECT 1 FROM (SELECT lane,ready FROM scoped WHERE eligible ORDER BY priority,created_at,id LIMIT 1) head WHERE lane AND ready)) AS next_is_live,
          count(*) FILTER(WHERE status='RUNNING')::int AS running,count(*) FILTER(WHERE status='UNKNOWN')::int AS uncertain,
          count(*) FILTER(WHERE last_error='GROUP_CENTRAL_SCOPE_CHANGED' AND group_blocker='GROUP_CATALOG_STALE')::int AS catalog_stale,
          (SELECT count(*)::int FROM chatwoot_attendance_observations WHERE organization_id=$1 AND integration_id=$2 AND disposition='WAITING_MAP') AS waiting_map_observations,
          count(*) FILTER(WHERE last_error='CHATWOOT_CYCLE_WAITING_PREVIOUS_MIRROR')::int AS waiting_previous_mirror,
          EXISTS(${pilotBinding('$6')}) AS pilot_bound
          FROM scoped`,[org,integrationId,heldIntegrations,guardedIntegrations,await isOrganizationActive(t,org),JSON.stringify(target),...surveyScope(org)]);
        const {pilot_bound,...counts}=result.rows[0]!;
        if(!pilot_bound)throw new IntegrationError('CHATWOOT_LIVE_PILOT_SCOPE_CHANGED',409);
        return {organizationId:org,integrationId,inboxId:target.inboxId,...counts};
      });
    },
    runLiveMirrors(target:LiveMirrorTarget){
      return runScopedMirrors(liveMirrorTargetSchema.parse(target),4);
    },
    individualMirrorLane(input:LiveMirrorTarget[]){
      const targets=individualMirrorTargetsSchema.parse(input).map(target=>({...target,individualOnly:true as const}));
      let cursor=0;
      return async()=>{
        const deadline=performance.now()+5000;
        let completed=0;
        // Visit each configured inbox once per rotation. A busy queue cannot occupy its peer's next turn.
        const visits=Math.min(targets.length,8);
        for(let visited=0; visited<visits && completed<4 && performance.now()<deadline; visited++){
          const target=targets[cursor]!;
          cursor=(cursor+1)%targets.length;
          completed+=await runScopedMirrors(target,1,deadline);
        }
        return completed;
      };
    },
    async runOnce(org: string, continuous = false,liveIntegration?:string): Promise<void> {
      if(!liveIntegration&&options.statusReceiptRecoveryOrganizations?.has(org)){
        try{
          await confirmExpiredStatus(options,org,env.client);
        }catch{
          // A receipt inspection has its own transactions. Normal queue claims must still run.
          console.warn('CHATWOOT_STATUS_RECEIPT_CHECK_FAILED');
        }
      }
      if(!liveIntegration)await inspectNativeReceipt(org);
      // Amortize the other provider polls, but yield to other tenants after
      // a slow request. Every claim retains its original order and lease.
      const deadline = performance.now() + 5000;
      const limit = continuous ? 4 : 1;
      for (let count = 0; count < limit; count++) {
        const job = await claim(org,undefined,liveIntegration);
        if (!job) break;
        await processJob(org, job);
        if (performance.now() >= deadline) break;
      }
    },
  };
}
