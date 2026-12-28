import {previousClosure} from './permanent-reentry.js';
import {hasBrokerMirrorMarker,railsAttributes,railsDeleted} from './direct-source-policy.js';
import {settleResolvedPhysicalCycles} from '../attendance/resolved-cycle.js';
import {requireCampaignIntent} from './chatwoot-campaign-authority.js';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { TenantTransaction } from '../../db/tenant-transaction.js';
import type { AttendanceScope } from '@jrc/contracts';
import { lockAttendanceChannel } from '../attendance/repository.js';
import { interruptChatwootAttendance } from '../attendance/control-service.js';
import {currentPhysicalCycle} from '../attendance/conversation-cycle-fence.js';
import { isExpectedHandoffOpening } from '../attendance/handoff-expected-control.js';
import { isExpectedResumeControl } from '../attendance/resume-expected-control.js';
import { IntegrationError } from './integration-error.js';
import { classifyChatwootAttendanceEvent, isChatwootAttendanceEventName, type ChatwootAttendanceEvent } from './chatwoot-attendance-events.js';
import { parseChatwootReply } from './chatwoot-events.js';
import { nativeGreetingEnabled } from './chatwoot-native-greeting.js';
import {candidateConversationEffect,recordEffectControlStep} from '../automations/conversation-effect-proof.js';
import {chatCsatInvitation} from './chatwoot-chat-csat.js';

export type ChatwootObservationScope=AttendanceScope & {credentialRevision:number};
type Disposition='WAITING_MAP'|'ECHO_PENDING'|'APPLIED'|'IGNORED'|'RECONCILE';
type Observation={id:string;event:ChatwootAttendanceEvent;disposition:Disposition;reply_payload:Record<string,unknown>|null;conversation_id:string|null;cycle:number|null};
type Control={conversation_id:string;remote_conversation_id:string|null;cycle:number;revision:number;state:string;observed_remote_updated_at:number|null};
const record=(raw:unknown):Record<string,unknown>=>raw!==null&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
const scopeValues=(s:ChatwootObservationScope)=>[s.organizationId,s.integrationId,s.destinationRevision,s.accountId,s.inboxId];
export async function classificationScope(tx:TenantTransaction,s:ChatwootObservationScope){
 const own=(await tx.query<{bot_id:string}>(`SELECT b.bot_id FROM central_transport_bindings b
  JOIN messaging_channels m ON m.organization_id=b.organization_id AND m.id=b.channel_id AND m.transport='CENTRAL_TRANSPORT'
  JOIN chatwoot_connections c ON c.organization_id=b.organization_id AND c.id=b.integration_id AND c.channel_id=b.channel_id AND c.status='READY'
  JOIN chatwoot_accounts a ON a.organization_id=b.organization_id AND a.base_url=b.origin AND a.account_id=b.account_id AND a.credential_version=b.credential_version AND a.status='READY'
  JOIN chatwoot_destinations d ON d.organization_id=b.organization_id AND d.base_url=b.origin AND d.revision=b.destination_revision AND d.approval_status='APPROVED'
  WHERE b.organization_id=$1 AND b.channel_id=$2 AND b.integration_id=$3 AND b.destination_revision=$4 AND b.credential_version=$5
   AND b.status='READY' AND b.bot_id IS NOT NULL AND m.deleting_at IS NULL
   AND b.owner_revision=coalesce((SELECT revision FROM attendance_owners own WHERE own.organization_id=b.organization_id AND own.channel_id=b.channel_id),0)`,[s.organizationId,s.channelId,s.integrationId,s.destinationRevision,s.credentialRevision])).rows[0];
 return {...s,nativeGreetingEnabled:nativeGreetingEnabled(s.integrationId),...(own?{brokerBotId:Number(own.bot_id)}:{})};
}

async function lockScope(tx:TenantTransaction,s:ChatwootObservationScope,willUpdateAccount=false) {
  await lockAttendanceChannel(tx,s.organizationId,s.channelId);
  // The signed callback updates capabilities in this transaction. Take its final
  // account lock now so callbacks from different inboxes never promote two readers.
  const contextLocks=willUpdateAccount?'FOR SHARE OF c,d FOR NO KEY UPDATE OF a':'FOR SHARE OF c,a,d';
  const current=(await tx.query<{channel_id:string;revision:number;account_id:string;inbox_id:string;credential_version:number}>(`
    SELECT c.channel_id,d.revision,a.account_id,c.inbox_id,a.credential_version FROM chatwoot_connections c
    JOIN chatwoot_accounts a ON a.organization_id=c.organization_id JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
    WHERE c.organization_id=$1 AND c.id=$2 ${contextLocks}`,[s.organizationId,s.integrationId])).rows[0];
  if(!current || current.channel_id!==s.channelId || current.revision!==s.destinationRevision || Number(current.account_id)!==s.accountId ||
    Number(current.inbox_id)!==s.inboxId || current.credential_version!==s.credentialRevision)throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
}
async function controlForRemote(tx:TenantTransaction,s:ChatwootObservationScope,remoteId:number):Promise<Control|undefined> {
  return (await tx.query<Control>(`SELECT conversation_id,remote_conversation_id,cycle,revision,state,observed_remote_updated_at FROM chatwoot_attendance_controls
    WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND remote_conversation_id=$6`,[...scopeValues(s),remoteId])).rows[0];
}
export async function mayForwardChatwootAttendanceReply(tx:TenantTransaction,s:ChatwootObservationScope,event:ChatwootAttendanceEvent) {
  if(!event.mayForwardReply)return false;
  // The signed callback records a passive intent. Only the delivery worker has
  // the configured BRANEF scope and may authorize the canonical send.
  if(event.kind==='AUTOMATED_REPLY'&&event.n3Notice)return !event.interruptsBot;
  if(event.kind==='NATIVE_CSAT')return !event.interruptsBot&&event.senderId===undefined;
  if(event.kind==='AUTOMATED_REPLY'&&event.nativeGreeting)
    return nativeGreetingEnabled(s.integrationId)&&!event.interruptsBot&&event.senderId===undefined;
  if(event.kind==='AUTOMATED_REPLY'&&event.campaignIntentId){
    try{await requireCampaignIntent(tx,s.organizationId,event.campaignIntentId,s.integrationId,event.remoteConversationId,event.remoteMessageId,event.senderId);return true;}
    catch(error){if(error instanceof IntegrationError)return false;throw error;}
  }
  if(event.kind==='EXTERNAL_BOT'||event.kind==='AUTOMATED_REPLY'){
    const owner=(await tx.query<{executor:string;remote_binding_id:string|null;bot_id:string|null}>(`SELECT o.executor,o.remote_binding_id,b.bot_id
      FROM attendance_owners o LEFT JOIN flow_chatwoot_bindings b ON b.organization_id=o.organization_id AND b.id=o.remote_binding_id
      WHERE o.organization_id=$1 AND o.channel_id=$2`,[s.organizationId,s.channelId])).rows[0];
    // Transport is allowed only for the selected external executor or the exact legacy Broker bot.
    return owner?.executor==='EXTERNAL'||owner?.executor==='BROKER'&&owner.remote_binding_id!==null&&
      event.kind==='EXTERNAL_BOT'&&Number(owner.bot_id)===event.senderId;
  }
  return event.kind==='HUMAN_PUBLIC';
}
async function queueReply(tx:TenantTransaction,s:ChatwootObservationScope,observation:Observation) {
  if(!observation.reply_payload || !observation.event.mayForwardReply)return;
  if(!await mayForwardChatwootAttendanceReply(tx,s,observation.event)){
    await tx.query('UPDATE chatwoot_attendance_observations SET reply_payload=null WHERE organization_id=$1 AND id=$2',[s.organizationId,observation.id]);return;
  }
  await tx.query(`INSERT INTO integration_jobs(organization_id,integration_id,kind,dedupe_key,payload)
    VALUES($1,$2,'CHATWOOT_REPLY',$3,$4::jsonb) ON CONFLICT(organization_id,integration_id,dedupe_key) DO NOTHING`,
    [s.organizationId,s.integrationId,`reply:${s.destinationRevision}:${s.accountId}:${s.inboxId}:${observation.event.remoteMessageId}`,JSON.stringify({...observation.reply_payload,
      attendanceObservationId:observation.id,attendanceKind:observation.event.kind,destinationRevision:s.destinationRevision,
      ...('nativeGreeting' in observation.event&&observation.event.nativeGreeting?{nativeGreeting:true}:{}),
      ...('n3Notice' in observation.event&&observation.event.n3Notice?{n3Return:true}:{}),
      ...('newCycleAdmission' in observation.event && observation.event.newCycleAdmission===1?{newCycleAdmission:1}:{}),
      ...('campaignIntentId' in observation.event&&observation.event.campaignIntentId?{campaignIntentId:observation.event.campaignIntentId}:{}),
      ...('outboundIntentId' in observation.event&&observation.event.outboundIntentId?{outboundIntentId:observation.event.outboundIntentId}:{})})]);
  await tx.query('UPDATE chatwoot_attendance_observations SET reply_payload=null WHERE organization_id=$1 AND id=$2',[s.organizationId,observation.id]);
}
async function applyObservation(tx:TenantTransaction,s:ChatwootObservationScope,observation:Observation,control:Control) {
  const e=observation.event;
  const selectedExecutor=(e.kind==='EXTERNAL_BOT'||e.kind==='AUTOMATED_REPLY')&&await mayForwardChatwootAttendanceReply(tx,s,e);
  const expectedOpening=await isExpectedHandoffOpening(tx,s,e,control)||await isExpectedResumeControl(tx,s,e,control);
  const hasControl=!selectedExecutor&&!expectedOpening&&(e.interruptsBot || (e.kind==='CONVERSATION_CONTROL'&&e.teamId!==null));
  // Timestamp order may suppress stale observations but never authorizes a transition back to BOT.
  const stale=e.kind==='CONVERSATION_CONTROL'&&e.remoteUpdatedAt!==null&&control.observed_remote_updated_at!==null&&e.remoteUpdatedAt<control.observed_remote_updated_at;
  if(hasControl&&!stale){
    const human=e.kind==='HUMAN_PUBLIC'||e.kind==='HUMAN_PRIVATE'||(e.kind==='CONVERSATION_CONTROL'&&e.assignee.kind==='HUMAN');
    await interruptChatwootAttendance(tx,{organizationId:s.organizationId,channelId:s.channelId,conversationId:control.conversation_id},human);
    if(e.kind==='HUMAN_PUBLIC'||e.kind==='HUMAN_PRIVATE'){
      const current=await currentPhysicalCycle(tx,s.organizationId,control.conversation_id);
      if(current){
        await interruptChatwootAttendance(tx,{organizationId:s.organizationId,channelId:current.channelId,conversationId:current.id},true);
        await tx.query(`UPDATE chatwoot_attendance_controls SET state='HUMAN',revision=revision+1,updated_at=now()
          WHERE organization_id=$1 AND conversation_id=$2 AND state<>'HUMAN'`,[s.organizationId,current.id]);
      }
    }
    await tx.query(`UPDATE chatwoot_attendance_controls SET state=CASE WHEN state='HUMAN' OR $3 THEN 'HUMAN' ELSE 'PAUSED' END,
      revision=revision+1,last_observation_id=$4,observed_remote_updated_at=coalesce($5,observed_remote_updated_at),updated_at=now()
      WHERE organization_id=$1 AND conversation_id=$2`,[s.organizationId,control.conversation_id,human,observation.id,e.kind==='CONVERSATION_CONTROL'?e.remoteUpdatedAt:null]);
  }
  await tx.query(`UPDATE chatwoot_attendance_observations SET conversation_id=$3,cycle=$4,disposition=$5,applied_at=now()
    WHERE organization_id=$1 AND id=$2`,[s.organizationId,observation.id,control.conversation_id,control.cycle,hasControl&&!stale||selectedExecutor||e.kind==='NATIVE_CSAT'&&e.mayForwardReply?'APPLIED':'IGNORED']);
  await queueReply(tx,s,observation);
  if(e.kind==='CONVERSATION_CONTROL'&&e.status==='resolved'&&!stale)await settleResolvedPhysicalCycles(tx,s.organizationId,control.conversation_id);
}

/** Authenticated callback admission: no network and no dependency on transport queue progress. */
export async function recordChatwootAttendanceEvent(tx:TenantTransaction,s:ChatwootObservationScope,raw:unknown,guardDirectSource=false,
  options:{willObserveSignedCallback?:boolean;groupRepliesPaused?:boolean}={}) {
  let original=record(raw);
  await lockScope(tx,s,options.willObserveSignedCallback===true && isChatwootAttendanceEventName(original.event));
  if(guardDirectSource && original.event==='message_created'){
    original={...original};
    for(const field of ['content_attributes','additional_attributes']){
      if(original[field]===undefined)continue;
      const parsed=railsAttributes.safeParse(original[field]);
      if(!parsed.success)throw new IntegrationError('INVALID_WEBHOOK_PAYLOAD',400);
      original[field]=parsed.data;
    }
  }
  let event=classifyChatwootAttendanceEvent(original,await classificationScope(tx,s));
  if(!event)return {observationId:null,duplicate:false,disposition:'IGNORED' as const};
  // A central-origin message is already transported. Keep human control but
  // never enqueue the public reply back to that same inbox.
  const transport=(await tx.query<{transport:string}>('SELECT transport FROM messaging_channels WHERE organization_id=$1 AND id=$2',[s.organizationId,s.channelId])).rows[0]?.transport;
  if(transport==='CENTRAL_TRANSPORT')event={...event,mayForwardReply:false};
  if(guardDirectSource && (railsDeleted(record(original.content_attributes)) || railsDeleted(record(original.additional_attributes))))
    event={...event,mayForwardReply:false};
  // A campaign marker is never a human takeover instruction. Invalid or revoked
  // intents remain observable but cannot pause the selected executor.
  if(event.kind==='AUTOMATED_REPLY'&&(event.campaignIntentId||record(original.additional_attributes).jrc_campaign_broker===true)&&
    !await mayForwardChatwootAttendanceReply(tx,s,event))event={...event,mayForwardReply:false,interruptsBot:false};
  const markedMirror=guardDirectSource && event.kind!=='CONVERSATION_CONTROL' &&
    (original.message_type===1 || original.message_type==='outgoing') && original.private===false &&
    hasBrokerMirrorMarker(record(original.content_attributes));
  const key=event.kind==='CONVERSATION_CONTROL'?`control:${event.remoteConversationId}:${createHash('sha256').update(JSON.stringify(event)).digest('hex')}`:`message:${event.remoteMessageId}`;
  const prior=(await tx.query<Observation>(`SELECT id,event,disposition,reply_payload,conversation_id,cycle FROM chatwoot_attendance_observations
    WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND event_key=$6`,[...scopeValues(s),key])).rows[0];
  if(prior){
    if(markedMirror){
      // A duplicate never grants dispatch authority. It may withdraw a queued
      // reply before the local outbox commit, under the same channel lock.
      await tx.query(`UPDATE chatwoot_attendance_observations o SET reply_payload=NULL,
          event=event||'{"brokerMirrorMarkerObserved":true,"mayForwardReply":false}'::jsonb
        WHERE o.organization_id=$1 AND o.integration_id=$2 AND o.id=$3 AND o.channel_id=$4
          AND o.remote_conversation_id=$5 AND o.event->>'brokerMirrorMarkerObserved' IS DISTINCT FROM 'true'
          AND (o.reply_payload IS NOT NULL OR EXISTS(SELECT 1 FROM integration_jobs j WHERE j.organization_id=o.organization_id
            AND j.integration_id=o.integration_id AND j.kind='CHATWOOT_REPLY' AND j.status IN ('PENDING','RUNNING')
            AND j.payload->>'destinationRevision'=o.destination_revision::text AND j.payload->>'messageId'=o.event->>'remoteMessageId'
            AND j.payload->>'conversationId'=o.remote_conversation_id::text))`,
        [s.organizationId,s.integrationId,prior.id,s.channelId,event.remoteConversationId]);
    }
    return {observationId:prior.id,duplicate:true,disposition:prior.disposition};
  }
  let candidate:string|null=null;
  if(event.kind!=='CONVERSATION_CONTROL'&&event.kind!=='CONTACT_MESSAGE'&&event.kind!=='SYSTEM_MESSAGE'){
    const echo=(await tx.query<{remote_message_id:string}>(`SELECT remote_message_id FROM chatwoot_mirror_attempts
      WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5
        AND remote_conversation_id=$6 AND remote_message_id=$7 AND state='CONFIRMED'`,[...scopeValues(s),event.remoteConversationId,event.remoteMessageId])).rows[0];
    if(echo)event=classifyChatwootAttendanceEvent(raw,s,{...s,remoteConversationId:event.remoteConversationId,remoteMessageId:event.remoteMessageId})!;
    else {
      const marker=z.string().uuid().safeParse(record(original.content_attributes).jrc_broker_message_id);
      if(marker.success)candidate=(await tx.query<{id:string}>(`SELECT a.id FROM chatwoot_mirror_attempts a JOIN messaging_messages m ON m.organization_id=a.organization_id AND m.id=a.message_id
        WHERE a.organization_id=$1 AND a.integration_id=$2 AND a.destination_revision=$3 AND a.account_id=$4 AND a.inbox_id=$5
          AND a.remote_conversation_id=$6 AND a.message_id=$7 AND a.state IN ('DISPATCHED','UNKNOWN') AND m.direction='OUTGOING'
          AND (a.transport='BROKER_TRANSPORT' OR (a.dispatch_proof=$8 AND a.sender_id=$9))
        ORDER BY a.created_at DESC LIMIT 1`,[...scopeValues(s),event.remoteConversationId,marker.data,
          z.string().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(record(original.content_attributes).jrc_broker_dispatch_proof).data??null,
          event.senderId])).rows[0]?.id??null;
    }
  }
  const effectCandidate=await candidateConversationEffect(tx,s,event,raw);
  if(effectCandidate?.confirmed&&event.kind!=='CONVERSATION_CONTROL')event={...event,kind:'BROKER_ECHO',interruptsBot:false,mayForwardReply:false};
  if(markedMirror)event={...event,mayForwardReply:false};
  const groupOperationsPaused = options.groupRepliesPaused === true && event.mayForwardReply &&
    Boolean((await tx.query(`SELECT 1 FROM chatwoot_conversations map
      JOIN messaging_conversations cv ON cv.organization_id=map.organization_id AND cv.id=map.conversation_id
      WHERE map.organization_id=$1 AND map.integration_id=$2 AND map.remote_conversation_id=$3
        AND cv.channel_id=$4 AND cv.recipient_kind='GROUP'`,
      [s.organizationId,s.integrationId,event.remoteConversationId,s.channelId])).rowCount);
  if (groupOperationsPaused) event={...event,mayForwardReply:false,interruptsBot:false};
  let reply:Record<string,unknown>|null=null;
  if(event.mayForwardReply){
    const attributes={...record(original.content_attributes)};
    if(!guardDirectSource)delete attributes.jrc_broker_message_id;
    try {
      reply=parseChatwootReply({...original,content_attributes:attributes},{
        accountId:s.accountId,inboxId:s.inboxId,guardDirectSource,
        nativeGreetingEnabled:event.kind==='AUTOMATED_REPLY'&&event.nativeGreeting===true,
      });
    }
    catch { /* Unsupported content does not erase authenticated attendance control. */ }
  }
  let control=await controlForRemote(tx,s,event.remoteConversationId);
  if(!control){
    const map=(await tx.query<{conversation_id:string}>('SELECT conversation_id FROM chatwoot_conversations WHERE organization_id=$1 AND integration_id=$2 AND remote_conversation_id=$3',
      [s.organizationId,s.integrationId,event.remoteConversationId])).rows[0];
    if(map){await createControl(tx,s,map.conversation_id,event.remoteConversationId);control=await controlForRemote(tx,s,event.remoteConversationId);}
  }
  const selectedAutomation=(event.kind==='AUTOMATED_REPLY'||event.kind==='EXTERNAL_BOT')&&await mayForwardChatwootAttendanceReply(tx,s,event);
  const nativeCsat=event.kind==='NATIVE_CSAT'&&event.mayForwardReply;
  // Keep bounded immutable content evidence after queueReply consumes its payload.
  // This value is derived from authenticated text, never accepted from metadata.
  const nativeCsatText=nativeCsat?z.object({type:z.literal('TEXT'),text:z.string().min(1).max(4096)}).safeParse(reply?.content):undefined;
  const nativeCsatContentSha256=nativeCsatText?.success
    ?createHash('sha256').update(nativeCsatText.data.text,'utf8').digest('hex'):undefined;
  const disposition:Disposition=candidate||effectCandidate&&!effectCandidate.confirmed?'ECHO_PENDING':groupOperationsPaused?'IGNORED':event.kind==='BROKER_ECHO'||!event.interruptsBot&&event.kind!=='CONVERSATION_CONTROL'&&!selectedAutomation&&!nativeCsat?'IGNORED':control?'APPLIED':'WAITING_MAP';
  // Only an original signed intent can enter this protocol. Duplicate webhooks
  // return above, so pre-existing waiting jobs never acquire fresh authority.
  const newCycleAdmission=disposition==='WAITING_MAP' && event.kind==='HUMAN_PUBLIC' && event.outboundIntentId && reply &&
    transport==='BROKER_TRANSPORT' && (await tx.query(`SELECT 1 FROM integration_jobs
      WHERE organization_id=$1 AND integration_id=$2 AND status='UNKNOWN' LIMIT 1`,[s.organizationId,s.integrationId])).rowCount;
  const observation=(await tx.query<Observation>(`INSERT INTO chatwoot_attendance_observations(organization_id,id,integration_id,channel_id,destination_revision,credential_revision,
    account_id,inbox_id,remote_conversation_id,event_key,event,disposition,mirror_attempt_id,reply_payload,conversation_id,cycle,effect_outbox_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id,event,disposition,reply_payload,conversation_id,cycle`,
    [s.organizationId,randomUUID(),s.integrationId,s.channelId,s.destinationRevision,s.credentialRevision,s.accountId,s.inboxId,event.remoteConversationId,key,
      JSON.stringify({...event,...(nativeCsatContentSha256?{nativeCsatContentSha256}:{}),
        ...(event.kind==='NATIVE_CSAT'&&chatCsatInvitation(original)?{nativeChatCsat:chatCsatInvitation(original)}:{}),
        ...(groupOperationsPaused?{groupOperationsPaused:true}:{}),...(newCycleAdmission?{newCycleAdmission:1}:{}),...(markedMirror?{brokerMirrorMarkerObserved:true}:{})}),disposition,candidate,reply?JSON.stringify(reply):null,control?.conversation_id??null,control?.cycle??null,effectCandidate?.id??null])).rows[0]!;
  if(disposition==='ECHO_PENDING'){
    const effectId=effectCandidate?.id??(candidate?(await tx.query<{outbox_id:string}>(`select e.outbox_id from automation_conversation_effects e
      join chatwoot_mirror_attempts a on a.organization_id=e.organization_id and a.message_id=e.messaging_message_id
      where e.organization_id=$1 and a.id=$2 and e.protocol_version=2 and e.operation='media'`,[s.organizationId,candidate])).rows[0]?.outbox_id:undefined);
    if(control&&effectId)await recordEffectControlStep(tx,s.organizationId,effectId,control.conversation_id,observation.id,'PENDING');
    else if(control)await tx.query('UPDATE chatwoot_attendance_controls SET revision=revision+1,updated_at=now() WHERE organization_id=$1 AND conversation_id=$2',[s.organizationId,control.conversation_id]);
  } else if(control&&disposition!=='IGNORED')await applyObservation(tx,s,observation,control);
  // Unlike human replies, a survey cannot create a map or a new physical cycle.
  // Mapping initialization may deliver it later, without changing attendance.
  else if(disposition==='WAITING_MAP'&&!nativeCsat&&!(event.kind==='AUTOMATED_REPLY'&&event.nativeGreeting))
    await queueReply(tx,s,observation);
  return {observationId:observation.id,duplicate:false,disposition};
}

async function createControl(tx:TenantTransaction,s:ChatwootObservationScope,conversationId:string,remoteConversationId:number|null) {
  const conversation=(await tx.query<{mode:string}>('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND channel_id=$2 AND id=$3',[s.organizationId,s.channelId,conversationId])).rows[0];
  if(!conversation)throw new IntegrationError('CHATWOOT_CONVERSATION_NOT_BOUND',409);
  await tx.query(`INSERT INTO chatwoot_attendance_controls(organization_id,channel_id,conversation_id,integration_id,destination_revision,account_id,inbox_id,remote_conversation_id,cycle,state)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce((SELECT max(cycle) FROM attendance_sessions WHERE organization_id=$1 AND conversation_id=$3),1),$9)
    ON CONFLICT(organization_id,conversation_id) DO NOTHING`,[s.organizationId,s.channelId,conversationId,s.integrationId,s.destinationRevision,s.accountId,s.inboxId,remoteConversationId,conversation.mode==='HUMAN'?'HUMAN':'INITIALIZING']);
}

/** Called after canonical GET, before releasing any bot output for the mapped conversation. */
export async function initializeChatwootAttendanceMap(tx:TenantTransaction,s:ChatwootObservationScope,input:{conversationId:string;remoteConversationId:number;canonical:unknown;rotated?:boolean}) {
  await lockScope(tx,s);
  const raw=record(input.canonical);
  if(raw.id!==input.remoteConversationId||raw.account_id!==s.accountId||raw.inbox_id!==s.inboxId)throw new IntegrationError('CHATWOOT_BINDING_MISMATCH',409);
  const canonical=classifyChatwootAttendanceEvent({...raw,account:{id:s.accountId},event:'conversation_updated'},await classificationScope(tx,s));
  if(!canonical||canonical.kind!=='CONVERSATION_CONTROL')throw new IntegrationError('CHATWOOT_CONTROL_INVALID',409);
  await createControl(tx,s,input.conversationId,input.remoteConversationId);
  const current=(await tx.query<Control&{integration_id:string;destination_revision:number}>(`SELECT conversation_id,remote_conversation_id,cycle,revision,state,observed_remote_updated_at,integration_id,destination_revision
    FROM chatwoot_attendance_controls WHERE organization_id=$1 AND conversation_id=$2`,[s.organizationId,input.conversationId])).rows[0]!;
  if(current.integration_id!==s.integrationId||current.destination_revision!==s.destinationRevision||current.remote_conversation_id!==null&&Number(current.remote_conversation_id)!==input.remoteConversationId)
    throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
  // The old assignment belongs to a closed cycle. Only the central may release
  // it, on processing the incoming message. Never authorize a bot reply here.
  const closure=record(raw.branef_resolution);
  if(input.rotated && current.state==='INITIALIZING' && canonical.status==='resolved' &&
    (canonical.teamId!==null || canonical.assignee.kind!=='NONE') &&
    closure.enabled===true && closure.menu_reentry===true) return;
  await tx.query(`UPDATE chatwoot_attendance_controls SET remote_conversation_id=$3,observed_remote_updated_at=$4,
    state=CASE WHEN state='INITIALIZING' THEN 'READY' ELSE state END,updated_at=now() WHERE organization_id=$1 AND conversation_id=$2`,
    [s.organizationId,input.conversationId,input.remoteConversationId,canonical.remoteUpdatedAt]);
  const pending=(await tx.query<Observation>(`SELECT id,event,disposition,reply_payload,conversation_id,cycle FROM chatwoot_attendance_observations
    WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND remote_conversation_id=$6 AND disposition='WAITING_MAP'
      AND (event->>'kind' IS DISTINCT FROM 'HUMAN_PUBLIC' OR event->>'newCycleAdmission'='1' OR NOT EXISTS(
        SELECT 1 FROM chatwoot_attendance_observations admission WHERE admission.organization_id=$1 AND admission.integration_id=$2
          AND admission.destination_revision=$3 AND admission.account_id=$4 AND admission.inbox_id=$5 AND admission.remote_conversation_id=$6
          AND admission.event->>'newCycleAdmission'='1'))
    ORDER BY created_at,id`,[...scopeValues(s),input.remoteConversationId])).rows;
  for(const observation of pending)await applyObservation(tx,s,observation,{...current,observed_remote_updated_at:null});
  if(previousClosure(!!input.rotated,canonical.status,canonical.assignee.kind==='NONE'?null:canonical.assignee,canonical.teamId))return;
  if(canonical.interruptsBot||canonical.teamId!==null){
    const human=canonical.assignee.kind==='HUMAN';
    await interruptChatwootAttendance(tx,{organizationId:s.organizationId,channelId:s.channelId,conversationId:input.conversationId},human);
    await tx.query(`UPDATE chatwoot_attendance_controls SET state=CASE WHEN state='HUMAN' OR $3 THEN 'HUMAN' ELSE 'PAUSED' END,revision=revision+1,updated_at=now()
      WHERE organization_id=$1 AND conversation_id=$2`,[s.organizationId,input.conversationId,human]);
  }
}

export async function beginChatwootMirrorAttempt(tx:TenantTransaction,s:ChatwootObservationScope,input:{jobId:string;leaseToken:string;messageId:string;conversationId:string;remoteConversationId:number}) {
  await lockScope(tx,s);
  const job=(await tx.query(`SELECT id FROM integration_jobs WHERE organization_id=$1 AND id=$2 AND integration_id=$3 AND message_id=$4
    AND kind='MIRROR_MESSAGE' AND status='RUNNING' AND lease_token=$5 AND lease_expires_at>now() FOR UPDATE`,[s.organizationId,input.jobId,s.integrationId,input.messageId,input.leaseToken])).rowCount;
  if(!job)throw new IntegrationError('INTEGRATION_LEASE_LOST',409);
  const message=(await tx.query('SELECT id FROM messaging_messages WHERE organization_id=$1 AND id=$2 AND channel_id=$3 AND conversation_id=$4',[s.organizationId,input.messageId,s.channelId,input.conversationId])).rowCount;
  if(!message)throw new IntegrationError('INTEGRATION_MESSAGE_NOT_FOUND',404);
  return (await tx.query<{id:string}>(`INSERT INTO chatwoot_mirror_attempts(organization_id,integration_id,channel_id,destination_revision,account_id,inbox_id,conversation_id,remote_conversation_id,
    cycle,message_id,job_id,lease_token,state) VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce((SELECT max(cycle) FROM attendance_sessions WHERE organization_id=$1 AND conversation_id=$7),1),$9,$10,$11,'DISPATCHED')
    ON CONFLICT(organization_id,job_id,lease_token) DO UPDATE SET updated_at=chatwoot_mirror_attempts.updated_at RETURNING id`,
    [s.organizationId,s.integrationId,s.channelId,s.destinationRevision,s.accountId,s.inboxId,input.conversationId,input.remoteConversationId,input.messageId,input.jobId,input.leaseToken])).rows[0]!;
}

export async function confirmChatwootMirrorAttempt(tx:TenantTransaction,s:ChatwootObservationScope,input:{attemptId:string;remoteMessageId:number}) {
  await lockScope(tx,s);
  const attempt=(await tx.query<{id:string;remote_conversation_id:string;remote_message_id:string|null}>(`SELECT id,remote_conversation_id,remote_message_id FROM chatwoot_mirror_attempts
    WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND id=$6 FOR UPDATE`,[...scopeValues(s),input.attemptId])).rows[0];
  if(!attempt||attempt.remote_message_id!==null&&Number(attempt.remote_message_id)!==input.remoteMessageId)throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_CONFLICT',409);
  await tx.query("UPDATE chatwoot_mirror_attempts SET state='CONFIRMED',remote_message_id=$3,updated_at=now() WHERE organization_id=$1 AND id=$2",[s.organizationId,attempt.id,input.remoteMessageId]);
  const pending=(await tx.query<Observation>(`SELECT id,event,disposition,reply_payload,conversation_id,cycle FROM chatwoot_attendance_observations
    WHERE organization_id=$1 AND mirror_attempt_id=$2 AND disposition='ECHO_PENDING' ORDER BY created_at,id`,[s.organizationId,attempt.id])).rows;
  const control=await controlForRemote(tx,s,Number(attempt.remote_conversation_id));
  for(const observation of pending){
    if(observation.event.kind!=='CONVERSATION_CONTROL'&&observation.event.remoteMessageId===input.remoteMessageId){
      await tx.query(`UPDATE chatwoot_attendance_observations SET disposition='IGNORED',reply_payload=null,event=event||'{"kind":"BROKER_ECHO","interruptsBot":false,"mayForwardReply":false}'::jsonb,applied_at=now()
        WHERE organization_id=$1 AND id=$2`,[s.organizationId,observation.id]);
    } else if(control)await applyObservation(tx,s,observation,control);
    else await tx.query("UPDATE chatwoot_attendance_observations SET disposition='WAITING_MAP',mirror_attempt_id=null WHERE organization_id=$1 AND id=$2",[s.organizationId,observation.id]);
  }
  if(pending.length&&control){
    const effect=(await tx.query<{outbox_id:string}>(`select e.outbox_id from automation_conversation_effects e
      join chatwoot_mirror_attempts a on a.organization_id=e.organization_id and a.message_id=e.messaging_message_id
      where e.organization_id=$1 and a.id=$2 and e.protocol_version=2 and e.operation='media'`,[s.organizationId,attempt.id])).rows[0];
    if(effect)await recordEffectControlStep(tx,s.organizationId,effect.outbox_id,control.conversation_id,pending[pending.length-1]!.id,'CONFIRMED');
    else await tx.query('UPDATE chatwoot_attendance_controls SET revision=revision+1,updated_at=now() WHERE organization_id=$1 AND conversation_id=$2',[s.organizationId,control.conversation_id]);
  }
}

/** A timeout is uncertainty, never proof that the remote POST did not happen. */
export async function failChatwootMirrorAttempt(tx:TenantTransaction,s:ChatwootObservationScope,input:{attemptId:string;uncertain:boolean}) {
  await lockScope(tx,s);
  const attempt=(await tx.query<{remote_conversation_id:string}>(`UPDATE chatwoot_mirror_attempts SET state=$7,updated_at=now()
    WHERE organization_id=$1 AND integration_id=$2 AND destination_revision=$3 AND account_id=$4 AND inbox_id=$5 AND id=$6
      AND state='DISPATCHED' RETURNING remote_conversation_id`,[...scopeValues(s),input.attemptId,input.uncertain?'UNKNOWN':'REJECTED'])).rows[0];
  if(!attempt||input.uncertain)return;
  const pending=(await tx.query<Observation>(`SELECT id,event,disposition,reply_payload,conversation_id,cycle FROM chatwoot_attendance_observations
    WHERE organization_id=$1 AND mirror_attempt_id=$2 AND disposition='ECHO_PENDING' ORDER BY created_at,id`,[s.organizationId,input.attemptId])).rows;
  const control=await controlForRemote(tx,s,Number(attempt.remote_conversation_id));
  for(const observation of pending){
    if(control)await applyObservation(tx,s,observation,control);
    else {await tx.query("UPDATE chatwoot_attendance_observations SET disposition='WAITING_MAP',mirror_attempt_id=null WHERE organization_id=$1 AND id=$2",[s.organizationId,observation.id]);await queueReply(tx,s,observation);}
  }
}
