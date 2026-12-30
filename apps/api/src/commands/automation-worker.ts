import { createHash, randomUUID } from 'node:crypto';
import {automationReady,createInteractiveTurns,resumeInteractiveInput,singleTurn} from './branef-interactive.js';
import { pathToFileURL } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { Pool } from 'pg';
import { loadDatabasePoolBudget } from '../db/pool-budget.js';
import { z } from 'zod';
import { withOrganizationTransaction } from '../db/tenant-transaction.js';
import { createExecutionService, createOutboxDispatcher, type ExternalEffectDispatcher } from '../modules/automations/service.js';
import { createPostgresAutomationRepository } from '../modules/automations/repository.js';
import { createPostgresMessagingRepository, type MessagingRepository } from '../modules/messaging/repository.js';
import { workerInstanceId } from '../modules/observability/service.js';
import { createWorkerHeartbeat } from './worker-heartbeat.js';
import { automationRuntimeEnabled, recordAutomationHeartbeat } from '../modules/automations/availability.js';
import { createIntegrationRuntime } from '../modules/integrations/runtime.js';
import { createNativeHandoffService } from '../modules/attendance/handoff-service.js';
import { createAttendanceResumeWorker } from '../modules/attendance/resume-worker.js';
import { createLocalHandoffService } from '../modules/attendance/local-handoff.js';
import type { OrganizationTransaction } from '../db/tenant-transaction.js';
import { lockAttendanceChannel } from '../modules/attendance/repository.js';
import { reserveCentralAutomationSend } from '../modules/messaging/central-dispatcher.js';
import {createConversationEffectRuntime} from '../modules/automations/conversation-runtime.js';
import {createProtocolGreeting,PendingProtocolRead,type ProtocolGreeting} from '../modules/automations/protocol-greeting.js';
import {createResolvedHandoffReconciler} from '../modules/attendance/resolved-handoff.js';
import {createJadeVoiceRuntime,type JadeVoiceRuntime} from '../modules/automations/jade-voice-runtime.js';

export function loadAutomationWorkerConfig(environment:NodeJS.ProcessEnv){const databaseUrl=z.string().url().parse(environment.DATABASE_URL);
  if(new URL(databaseUrl).username!=='jrc_app')throw new Error('AUTOMATION_WORKER_REQUIRES_APP_ROLE');return {databaseUrl,intervalMs:z.coerce.number().int().min(100).max(60000).default(1000).parse(environment.AUTOMATION_WORKER_INTERVAL_MS)};}
export async function scanOperationalOrganizations(
  loadPage:(afterId:string|null,batchSize:number)=>Promise<string[]>,
  visit:(organizationId:string)=>Promise<void>,
  signal?:AbortSignal,
  onError?:(error:unknown,organizationId:string)=>void,
){
  const batchSize=100;
  let cursor:string|null=null,more=true;
  while(more&&!signal?.aborted){
    const organizations=await loadPage(cursor,batchSize);
    more=organizations.length===batchSize;
    cursor=organizations.at(-1)??cursor;
    for(const org of organizations){
      if(signal?.aborted)return;
      try{await visit(org);}catch(error){if(!onError)throw error;onError(error,org);}
    }
  }
}

/** Handoff exceptions retain the durable UNKNOWN barrier; they must never enter the text retry path. */
export function createAutomationEffectDispatcher(options:{
  transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;
  messaging:MessagingRepository;handoff?:Pick<ReturnType<typeof createNativeHandoffService>,'dispatch'>;
  protocolGreeting?:ProtocolGreeting;
  jadeVoice?:Pick<JadeVoiceRuntime,'prepareReply'>;
}):ExternalEffectDispatcher {
  const {transact,messaging}=options;
  const localHandoff=createLocalHandoffService({transact});
  return {dispatch:async item=>{
    if(!item.conversationId)return {kind:'FAILED',error:'AUTOMATION_CONVERSATION_REQUIRED'};
    if(item.kind==='HANDOFF'){
      if(item.payload.handoffVersion===2)return localHandoff.dispatch(item);
      if(options.handoff)return options.handoff.dispatch(item);
      await transact(item.organizationId,tx=>messaging.setConversationMode(tx,{organizationId:item.organizationId,conversationId:item.conversationId!,mode:'HUMAN'}));
      return {kind:'FAILED',error:'AUTOMATION_HANDOFF_UNAVAILABLE'};
    }
    try{
      const greeting=item.payload.jrcAttendanceProtocolVersion===1
        ?await (()=>{if(!options.protocolGreeting)throw Error('ATTENDANCE_PROTOCOL_UNAVAILABLE');return options.protocolGreeting.prepare(item);})():undefined;
      const text=greeting?.text??(typeof item.payload.text==='string'?item.payload.text:'');if(!text)return {kind:'FAILED',error:'AUTOMATION_TEXT_REQUIRED'};
      const voice=!greeting&&item.payload.jadeVoice?await options.jadeVoice?.prepareReply(item):undefined;
      if(item.payload.jadeVoice&&!voice)return {kind:'FAILED',error:'JADE_VOICE_AUTHORITY_LOST'};
      const queued=await transact(item.organizationId,async tx=>{
        await lockAttendanceChannel(tx,item.organizationId,item.channelId);
        await greeting?.validate(tx);
        await voice?.validate(tx);
        const transport=(await tx.query<{transport:string}>('SELECT transport FROM messaging_channels WHERE organization_id=$1 AND id=$2',[item.organizationId,item.channelId])).rows[0]?.transport;
        if(voice&&transport!=='BROKER_TRANSPORT')throw Error('JADE_VOICE_AUTHORITY_LOST');
        const content=voice?.content??{type:'TEXT' as const,text};
        const queued=await messaging.enqueueOutgoing(tx,{id:randomUUID(),organizationId:item.organizationId,channelId:item.channelId,conversationId:item.conversationId!,source:'AUTOMATION',content,idempotencyKey:`automation:${item.id}`,bodyHash:createHash('sha256').update(voice?.content?JSON.stringify(content):text).digest('hex'),policy:{requireOptIn:false}});
        if(transport==='CENTRAL_TRANSPORT')await reserveCentralAutomationSend(tx,item,queued.message);
        return queued;
      });
      return {kind:'SENT',remoteReference:queued.message.id};
    }catch(error){
      const code=error instanceof Error?error.message:'AUTOMATION_EFFECT_FAILED';
      if(['CONVERSATION_PAUSED','CONTACT_SUPPRESSED','CONTACT_CONSENT_REQUIRED','JADE_VOICE_AUTHORITY_LOST'].includes(code))return {kind:'FAILED',error:code};
      if(item.payload.jadeVoice)return {kind:'UNKNOWN',error:'JADE_VOICE_ENQUEUE_UNKNOWN'};
      // Only the local preflight can signal a missing mirror. No remote call
      // or provider send has started. Back off again for persistent failures.
      const waiting=code==='ATTENDANCE_PROTOCOL_WAITING_MIRROR'&&item.payload.jrcAttendanceProtocolVersion===1
        &&process.env.BRANEF_PERMANENT_REENTRY_SCOPE?.startsWith(item.organizationId+'/'+item.channelId+'/');
      const base=waiting?2000:error instanceof PendingProtocolRead?1000:30000;
      const delay=Math.min(30000,base*2**Math.max(0,item.attempts-1));
      return {kind:'NOT_SENT',error:code,retryAt:new Date(Date.now()+delay)};
    }
  }};
}

export async function runAutomationWorker(environment:NodeJS.ProcessEnv=process.env,watch=false){const config=loadAutomationWorkerConfig(environment),pool=new Pool({connectionString:config.databaseUrl,...loadDatabasePoolBudget(environment,'AUTOMATION_WORKER'),statement_timeout:30000});
  const instanceId=workerInstanceId();
  const integrations=createIntegrationRuntime(environment,pool);
  const enabled=automationRuntimeEnabled(environment),repository=createPostgresAutomationRepository(integrations.groupPolicy),transact=<T>(org:string,work:Parameters<typeof withOrganizationTransaction<T>>[2])=>withOrganizationTransaction(pool,org,work);
  const heartbeat = createWorkerHeartbeat((org, active) =>
    transact(org, tx => recordAutomationHeartbeat(tx, org, 'AUTOMATION_WORKER', instanceId, active)),
  );
  const jadeVoice=createJadeVoiceRuntime({environment,transact,media:integrations.media});
  // GROUP delegates to the canonical executor, with its physical authority policy.
  // Claim once per tenant; never run a second engine beside this wrapper.
  const execution=integrations.groupAutomation?{runOnce:integrations.groupAutomation.executeOnce}:createExecutionService({transact,repository,enabled,...(integrations.boxRouting?{boxRouting:integrations.boxRouting}:{})});
  const resume=createAttendanceResumeWorker({transact,...(integrations.dashboardClient?{client:integrations.dashboardClient}:{})});
  const handoff=integrations.dashboardClient&&integrations.chatwoot?createNativeHandoffService({transact,client:integrations.dashboardClient,
    attendanceService:{validateTarget:integrations.chatwoot.validateHumanDestination,catalog:integrations.chatwoot.attendanceCatalog}}):undefined;
  const protocolGreeting=integrations.dashboardClient?createProtocolGreeting({transact,client:integrations.dashboardClient}):undefined;
  const resolvedHandoffs=integrations.dashboardClient?createResolvedHandoffReconciler({transact,client:integrations.dashboardClient}):undefined;
  const outbox=createOutboxDispatcher({transact,repository,enabled},createAutomationEffectDispatcher({transact,messaging:createPostgresMessagingRepository(),...(jadeVoice?{jadeVoice}:{}),...(handoff?{handoff}:{}),...(protocolGreeting?{protocolGreeting}:{})}));
  const conversationEffects=integrations.conversationEffects??createConversationEffectRuntime({transact,...(integrations.media?{media:integrations.media}:{}),
    ...(integrations.dashboardClient?{client:integrations.dashboardClient}:{})});
  const conversationOutbox=createOutboxDispatcher({transact,repository,enabled},conversationEffects.dispatcher,['IO_CONVERSATION','SEND_MEDIA']);
  const abort=new AbortController(),stop=()=>abort.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);
  const execute=singleTurn(async org=>{if(jadeVoice)await execution.runOnce(org,jadeVoice);else await execution.runOnce(org);});
  const dispatch=singleTurn(async org=>{await outbox.runOnce(org);});
  const turns=watch&&enabled?createInteractiveTurns({
    scope:environment.BRANEF_PERMANENT_REENTRY_SCOPE,signal:abort.signal,intervalMs:700,
    ready:(...scope)=>transact(scope[0],async tx=>await resumeInteractiveInput(tx,...scope)||automationReady(tx,...scope)),
    run:async org=>{await execute(org);if(!abort.signal.aborted)await dispatch(org);},
  }):undefined;
  try{do{await scanOperationalOrganizations(async(cursor,batchSize)=>(await pool.query<{organization_id:string}>('select * from operational_worker_organizations($1,$2)',[cursor,batchSize])).rows.map(row=>row.organization_id),
    async org=>{
      await heartbeat(org, enabled);
      turns?.observe(org);
      if(enabled)await integrations.groupAutomation?.refreshCatalogsOnce?.(org);
      if(enabled)await resume.runOnce(org);
      if(enabled)await resolvedHandoffs?.runOnce(org);
      await execute(org);
      if(enabled&&handoff)await handoff.reconcileOnce(org);
      if(enabled)await integrations.groupAutomation?.enqueueEffectsOnce(org);
      await dispatch(org);
      if(enabled)await conversationEffects.reconcileOnce(org);
      await conversationOutbox.runOnce(org);
    },abort.signal,
    (_error,org)=>process.stderr.write(JSON.stringify({event:'AUTOMATION_WORKER_ORGANIZATION_FAILED',organizationId:org})+'\n'));
    if(watch&&!abort.signal.aborted)await setTimeout(config.intervalMs,undefined,{signal:abort.signal}).catch(()=>undefined);
  }while(watch&&!abort.signal.aborted);}finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);await turns?.finish();await pool.end();}}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)runAutomationWorker(process.env,process.argv.includes('--watch')).catch(()=>{process.stderr.write('AUTOMATION_WORKER_FAILED\n');process.exitCode=1;});
