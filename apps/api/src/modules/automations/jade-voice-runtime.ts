import {setTimeout as wait} from 'node:timers/promises';
import {z} from 'zod';
import {AiCredentialPolicySchema,automationEntryConfig,isStoredOpenAIConversationModel,type AutomationInputMedia} from '@jrc/contracts';
import {validateVoiceNote} from '@jrc/providers';
import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import {lockAttendanceChannel,resolveAttendanceScope} from '../attendance/repository.js';
import {runtimeAuthorityAllows} from '../attendance/runtime-authority.js';
import {createCredentialService,createCredentialVault} from '../automation-integrations/credentials.js';
import type {MediaStore} from '../messaging/media-store.js';
import type {PrivateMediaReadControl} from '../messaging/durable-private-media.js';
import {readCanonicalInputMedia} from './media-capture.js';
import {createPostgresAutomationRepository,type ExecutionRow,type OutboxRow} from './repository.js';
import {admitJadeAudio,createJadeSpeechAdapter,jadeVoiceModels,loadJadeVoiceScope,matchesJadeVoiceScope,transcribeJadeAudio,
  voiceReplyText,type JadeSpeechAdapter,type JadeVoiceScope} from './jade-voice.js';

interface Options {
  transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;
  media:Pick<MediaStore,'read'|'writeUpload'>|undefined;
  environment:NodeJS.ProcessEnv;
  adapter?:(input:{apiKey:string;managed:boolean})=>JadeSpeechAdapter;
}
type Job={executionId:string;conversationId:string;leaseToken:string;outboxId?:string};
type Incoming=Extract<AutomationInputMedia,{source:'CANONICAL_MESSAGE'}>;
type VoicePayload={type:'MEDIA';kind:'audio';mediaId:string;fileName:string;voice:true};
type PreparedReply={validate:(tx:TenantTransaction)=>Promise<void>;content?:VoicePayload};
type PreparedInput={validate:(tx:TenantTransaction,media:Incoming)=>Promise<string|null>};
export interface JadeVoiceRuntime{
  scope:JadeVoiceScope;
  prepareInput(execution:ExecutionRow):Promise<PreparedInput|undefined>;
  prepareReply(item:OutboxRow):Promise<PreparedReply|undefined>;
}
function lost():never{throw Error('JADE_VOICE_AUTHORITY_LOST');}

type ResolvedCredential=Awaited<ReturnType<ReturnType<typeof createCredentialService>['resolve']>>;
// Select the transport from the tenant vault, never from the graph or incoming message.
export function authorizeJadeSpeech(grant:ResolvedCredential,credentialRevision:number,kind:keyof JadeSpeechAdapter){
  const {baseUrl,apiKey}=grant.secret;
  const policy=AiCredentialPolicySchema.safeParse(grant.metadata.aiPolicy);
  const managed=Object.hasOwn(grant.metadata,'openaiModel');
  const selected=grant.metadata.openaiModel;
  const model=jadeVoiceModels(managed)[kind];
  if(grant.type!=='AI_PROVIDER'||grant.revision!==credentialRevision||typeof apiKey!=='string'||!/^[!-~]{1,8192}$/u.test(apiKey)||
    typeof baseUrl!=='string'||!/^https:\/\/api\.openai\.com(?:\/v1)?\/?$/u.test(baseUrl)||
    !policy.success||!policy.data.models.some(m=>m.name===model)||
    managed&&(!isStoredOpenAIConversationModel(selected)||!policy.data.models.some(m=>m.name===selected)))
    throw Error('JADE_VOICE_CREDENTIAL_UNAVAILABLE');
  return {apiKey,managed,model};
}

/** Pilot only. The environment grants one exact published version, never a tenant wildcard.
 * No provider holds a SQL transaction. Raw audio stays in the encrypted media store.
 */
export function createJadeVoiceRuntime(options:Options):JadeVoiceRuntime|undefined{
  const scope=loadJadeVoiceScope(options.environment.JADE_VOICE_SCOPE_JSON??'');
  if(!scope)return;
  // Read only the native pilot's identity and destination; voice does not need
  // the verification signing key or any ERP profile.
  const schema=z.object({
    organizationId:z.uuid(),channelId:z.uuid(),automationId:z.uuid(),version:z.int().positive(),
    integrationId:z.uuid(),accountId:z.int().positive(),inboxId:z.int().positive(),destinationRevision:z.int().positive(),
  });
  let destination:z.infer<typeof schema>;
  try{destination=schema.parse(JSON.parse(options.environment.JADE_NATIVE_CONFIG_JSON??''));}
  catch{return;}
  if(!matchesJadeVoiceScope(scope,destination))return;
  const {organizationId:org,channelId,automationId,version,credentialId,credentialRevision}=scope;
  const {transact,media}=options;
  const repository=createPostgresAutomationRepository();
  const mediaControl=(job:Job):PrivateMediaReadControl=>({authorize:async tx=>{
    // The media port also accepts unbranded query clients. Verify the tenant
    // transaction before passing one into the attendance access checks.
    if(!(await tx.query(`select 1 where current_user='jrc_app' and session_user='jrc_app'
      and current_setting('app.organization_id',true)=$1`,[org])).rowCount)lost();
    await authorize(tx as TenantTransaction,job);
  }});
  async function authorize(tx:TenantTransaction,job:Job){
    await lockAttendanceChannel(tx,org,channelId);
    const permission=await tx.query(`select e.id from automation_executions e
      join automation_bindings b on b.organization_id=e.organization_id and b.id=e.binding_id
      join messaging_channels c on c.organization_id=e.organization_id and c.id=e.channel_id
      join messaging_conversations m on m.organization_id=e.organization_id and m.id=e.conversation_id and m.channel_id=c.id
      where e.organization_id=$1 and e.channel_id=$2 and e.automation_id=$3 and e.version=$4
        and e.id=$5 and e.conversation_id=$6 and b.status='ACTIVE' and b.automation_id=e.automation_id and b.version=e.version
        and c.provider='META' and c.transport='BROKER_TRANSPORT' and m.recipient_kind='INDIVIDUAL' and m.mode='BOT'
        and (($7::uuid is null and e.status='RUNNING' and e.lease_token=$8 and e.lease_expires_at>clock_timestamp())
          or ($7::uuid is not null and e.status in ('WAITING','RUNNING','QUEUED','COMPLETED') and exists(
            select 1 from automation_outbox o where o.organization_id=e.organization_id and o.execution_id=e.id and o.id=$7
              and o.kind='SEND_TEXT' and o.status='UNKNOWN' and o.lease_token=$8 and o.lease_expires_at>clock_timestamp())))
        for no key update of e`,[org,channelId,automationId,version,job.executionId,job.conversationId,job.outboxId??null,job.leaseToken]);
    const current=await resolveAttendanceScope(tx,org,channelId).catch(()=>null);
    if(!current||current.integrationId!==destination.integrationId||current.accountId!==destination.accountId||
       current.inboxId!==destination.inboxId||current.destinationRevision!==destination.destinationRevision)lost();
    if(!permission.rowCount||!await runtimeAuthorityAllows(tx,{organizationId:org,channelId,automationId,version,
      executionId:job.executionId,conversationId:job.conversationId}))lost();
  }
  async function speech(job:Job,kind:keyof JadeSpeechAdapter,eventId:string,nodeId:string){
    const credentials=createCredentialService({transact,vault:createCredentialVault(options.environment.CREDENTIAL_VAULT_KEYS_JSON??'')});
    const grant=await credentials.resolve(org,credentialId);
    const {apiKey,managed,model}=authorizeJadeSpeech(grant,credentialRevision,kind);
    // Reserve before calling. A crash or timeout still consumes this one allowance.
    // Audio billing uses an explicit count of short, bounded calls, not chat token estimates.
    await transact(org,async tx=>{
      await authorize(tx,job);
      if(!(await tx.query(`select id from automation_credentials where organization_id=$1 and id=$2
        and status='ACTIVE' and revision=$3 for share`,[org,credentialId,credentialRevision])).rowCount)lost();
      await tx.query("select pg_advisory_xact_lock(hashtextextended('jade-voice:'||$1::text,0))",[org]);
      const taken=await tx.query(`insert into automation_io_audit(organization_id,execution_id,node_id,kind,credential_id,outcome,duration_ms,detail)
        select $1,$2,$3,'JADE_VOICE',$4,'RESERVED',0,$5::jsonb
        where not exists(select 1 from automation_io_audit where organization_id=$1 and kind='JADE_VOICE'
           and detail->>'eventId'=$6)
          and (select count(*) from automation_io_audit where organization_id=$1 and kind='JADE_VOICE'
           and created_at >= (date_trunc('month',now() at time zone 'UTC') at time zone 'UTC')) < $7`,
        [org,job.executionId,nodeId,credentialId,JSON.stringify({eventId,model,kind}),eventId,scope!.maxMonthlyCalls]);
      if(!taken.rowCount)throw Error('JADE_VOICE_BUDGET_OR_DUPLICATE');
    });
    return (options.adapter??createJadeSpeechAdapter)({apiKey,managed});
  }
  return {
    scope,
    async prepareInput(execution){
      if(!matchesJadeVoiceScope(scope,execution)||!execution.conversationId||!execution.leaseToken||
         execution.input.eventType!=='MESSAGE'||!z.uuid().safeParse(execution.input.messageId).success||
         !('inputMedia' in execution.input||'jadeAudioWait' in execution.input))return;
      const job={executionId:execution.id,conversationId:execution.conversationId,leaseToken:execution.leaseToken};
      const validate=(tx:TenantTransaction)=>authorize(tx,job);
      const messageId=String(execution.input.messageId);
      const ref=await transact(org,async tx=>{
        const versionRow=await repository.getVersion(tx,org,automationId,version);
        if(!versionRow||automationEntryConfig(versionRow.graph)?.audioInputVersion!==1)return;
        const input=await readCanonicalInputMedia(tx,org,channelId,job.conversationId,messageId);
        if(input.source!=='CANONICAL_MESSAGE'||input.kind!=='audio')return;
        if(execution.state.waiting){
          if(!execution.input.jadeAudioWait||execution.state.waiting.waitId!==execution.input.jadeAudioWait||
             !admitJadeAudio(scope,{...execution,status:'WAITING'},versionRow.graph,input))return;
        }else if(Object.keys(execution.state).length)return;
        await validate(tx);
        const remote=await tx.query("select id from messaging_media where organization_id=$1 and channel_id=$2 and id=$3 and source='META' and kind='audio'",
          [org,channelId,input.mediaId]);
        return remote.rowCount?input:undefined;
      }).catch(()=>undefined);
      if(!ref)return {validate:async tx=>{await validate(tx);return null;}};
      let transcript:string|null=null;
      try{
        if(media){
          let file;
          for(const delay of [0,250,750,1250]){
            if(delay)await wait(delay);
            try{file=await media.read(org,ref.mediaId,mediaControl(job));break;}
            catch(error){if(!(error instanceof Error)||error.message!=='MEDIA_NOT_READY')throw error;}
          }
          if(file){
            validateVoiceNote(file);
            const adapter=await speech(job,'transcribe',ref.messageId,execution.state.waiting?.nodeId??'jade-entry');
            transcript=await transcribeJadeAudio(file,adapter,()=>transact(org,async tx=>{await validate(tx);return true;}));
          }
        }
      }catch{/* Revalidate authority before allowing the text-only recovery branch. */}
      return {validate:async(tx,current)=>{
        await validate(tx);
        if(ref.mediaId!==current.mediaId||ref.messageId!==current.messageId)lost();
        return transcript;
      }};
    },
    async prepareReply(item){
      if(item.kind!=='SEND_TEXT'||!item.payload.jadeVoice)return;
      const marker=z.strictObject({automationId:z.uuid(),version:z.int().positive()}).safeParse(item.payload.jadeVoice);
      if(!marker.success||!item.conversationId||!matchesJadeVoiceScope(scope,{...item,...marker.data})||
        !scope.replyNodes.includes(item.nodeId))lost();
      const job={executionId:item.executionId,conversationId:item.conversationId,leaseToken:item.leaseToken,outboxId:item.id};
      const validate=(tx:TenantTransaction)=>authorize(tx,job);
      const text=voiceReplyText(item.payload.text);
      if(!media||!text)return {validate};
      try{
        const adapter=await speech(job,'synthesize',item.id,item.nodeId);
        const file=await adapter.synthesize(text);
        validateVoiceNote(file);
        const mediaId=await media.writeUpload(org,channelId,{rootAutomationId:automationId,idempotencyKey:item.id},file,mediaControl(job));
        return {validate,content:{type:'MEDIA',kind:'audio',mediaId,fileName:file.fileName,voice:true}};
      }catch{return {validate};}
    }
  };
}
