import {createHmac} from 'node:crypto';
import {z} from 'zod';
import {AiCredentialPolicySchema,estimateAiCost,isStoredOpenAIConversationModel,type AutomationGraphV1} from '@jrc/contracts';
import type {OrganizationTransaction} from '../../db/tenant-transaction.js';
import {createIntegrationSecrets} from '../integrations/secrets.js';
import {AutomationError} from './errors.js';
import {requireAutomationDraftAccess} from './service.js';
import {redactJadeText} from './jade-privacy.js';
import {jadeConversation} from './jade-agent-session.js';
import {runJadeLabTurn,type JadeLabCredential,type JadeLabTurnInput,type JadeLabTurnResult} from './jade-lab-openai.js';

const positive=z.number().int().positive();
export const JadeLabInput=z.strictObject({
 revision:positive,turnId:z.uuid(),credentialId:z.uuid(),credentialRevision:positive,
 context:z.string().min(4).max(140000).optional(),
 message:z.string().max(2048).trim().min(1).optional(),
 audio:z.strictObject({mimeType:z.enum(['audio/webm','audio/ogg','audio/mp4']),
   base64:z.string().min(4).max(4*Math.ceil(2*1024*1024/3)).base64()}).optional()
}).refine(data=>!!data.audio!==!!data.message);
const memory=z.strictObject({expires:positive,state:jadeConversation.optional(),history:z.array(z.strictObject({
 role:z.enum(['user','assistant']),content:z.string().min(1).max(2048)
})).max(12)});
type LabScope={org:string;actor:string;id:string};
interface Options{
 transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;
 resolve(org:string,id:string):Promise<JadeLabCredential>;
 contextSecret:string;
 run?:(input:JadeLabTurnInput)=>Promise<JadeLabTurnResult>;
}
const stale=()=>new AutomationError('JADE_LAB_DRAFT_CHANGED',409);
const denied=()=>new AutomationError('JADE_LAB_CREDENTIAL_UNAVAILABLE',409);
const limited=()=>new AutomationError('JADE_LAB_LIMIT',429);
const month="date_trunc('month',now() at time zone 'UTC')::date";

// No production execution, channel, outbox, tool executor or provider credentials are accepted from a client.
export function createJadeLab(options:Options){
 const key=createHmac('sha256',options.contextSecret).update('jrc:jade:sandbox:v1').digest('base64');
 const seal=createIntegrationSecrets(key);
 return async({org,actor,id}:LabScope,input:z.infer<typeof JadeLabInput>)=>{
  const {revision,credentialId,credentialRevision,turnId,audio}=input;
  const scope=JSON.stringify([org,actor,id,revision,credentialId,credentialRevision]);
  let history:z.infer<typeof memory>['history']=[];
  let agentState=jadeConversation.parse({});
  if(input.context){
   try{
    const decoded=memory.parse(JSON.parse(seal.decrypt(scope,input.context)));
    if(decoded.expires<=Date.now())throw Error('expired');
    history=decoded.history;
    if(decoded.state)agentState=decoded.state;
   }catch{throw new AutomationError('JADE_LAB_CONTEXT_INVALID',409)}
  }
  const credential=await options.resolve(org,credentialId).catch(()=>{throw denied()});
  const policy=AiCredentialPolicySchema.safeParse(credential.metadata.aiPolicy);
  if(credential.type!=='AI_PROVIDER'||credential.revision!==credentialRevision||!policy.success||
     typeof credential.secret.apiKey!=='string'||!credential.secret.apiKey.trim()||
     !/^https:\/\/api\.openai\.com(?:\/v1)?\/?$/u.test(String(credential.secret.baseUrl)))throw denied();
  const models=policy.data.models;
  const direct=credential.metadata.openaiModel;
  if(audio&&!models.some(m=>['gpt-transcribe','gpt-4o-mini-transcribe'].includes(m.name)))throw denied();
  // A separate, conservative test allowance. Never create fake customer executions or bill a production outbox.
  const turn=await options.transact(org,async tx=>{
   await requireAutomationDraftAccess(tx,org);
   const draft=(await tx.query<{graph:AutomationGraphV1}>(`select draft_graph as graph from automation_definitions
    where organization_id=$1 and id=$2 and lifecycle_status='DRAFT' and active_version is null and draft_revision=$3 for share`,
    [org,id,revision])).rows[0];
   const info=draft?.graph.nodes.find(n=>n.id==='info'&&n.type==='ai-generate');
   const intent=draft?.graph.nodes.find(n=>n.id==='intent'&&n.type==='ai-classify');
   if(!info||!intent)throw stale();
   const selected=direct===undefined?info.data.model:direct;
   const chat=models.find(m=>m.name===selected);
   if(!chat||!isStoredOpenAIConversationModel(chat.name))throw denied();
   if([info,intent].some(node=>
     (node.data.credentialId||!direct)&&node.data.model!==chat.name)||
      typeof info.data.content!=='string'||info.data.content.length>4096)throw stale();
   for(const node of [info,intent]){
    if(node.data.credentialId&&(node.data.credentialId!==credentialId||node.data.credentialRevision!==credentialRevision))throw denied();
   }
   if(!(await tx.query(`select id from automation_credentials where organization_id=$1 and id=$2 and revision=$3
    and type='AI_PROVIDER' and status='ACTIVE' for share`,[org,credentialId,credentialRevision])).rowCount)throw denied();
   const instructions=redactJadeText(info.data.content.replace(/\{\{[^{}]*\}\}/gu,'')).slice(0,4096);
   const ceiling=direct?0:2*estimateAiCost(chat,{inputTokens:32768,outputTokens:900});
   await tx.query("select pg_advisory_xact_lock(hashtextextended('jade-lab:'||$1::text,0))",[org]);
   if((await tx.query('select id from automation_io_audit where organization_id=$1 and id=$2',[org,turnId])).rowCount)
     throw new AutomationError('JADE_LAB_DUPLICATE',409);
   const used=(await tx.query<{recent:number;daily:number;voice:number;micros:string}>(`select
     count(*) filter(where created_at>=now()-interval '1 minute')::int recent,
     count(*) filter(where created_at>=now()-interval '24 hours')::int daily,
     count(*) filter(where detail->>'mode'='voice')::int voice,
     (coalesce(sum((detail->>'ceiling')::bigint),0)+coalesce((select held_micros+charged_micros
       from automation_ai_monthly_budgets where organization_id=$1 and month=${month}),0))::text micros
     from automation_io_audit where organization_id=$1 and kind='JADE_LAB' and created_at >= (${month} at time zone 'UTC')`,[org])).rows[0];
   if(!used||used.recent>=10||used.daily>=100||audio&&used.voice>=100||
     BigInt(used.micros)+BigInt(ceiling)>BigInt(policy.data.monthlyCostMicros))throw limited();
   await tx.query(`insert into automation_io_audit(organization_id,id,node_id,kind,credential_id,outcome,duration_ms,detail)
    values($1,$2,'info','JADE_LAB',$3,'RESERVED',0,$4::jsonb)`,[org,turnId,credentialId,
     JSON.stringify({actor,automation:id,revision,credentialRevision,mode:audio?'voice':'text',ceiling})]);
   return {instructions,...(direct===undefined?{manualModel:chat.name}:{})};
  });
  try{
   const result=await (options.run??runJadeLabTurn)({credential,history,agentState,...turn,
    ...(audio?{audio}:{message:input.message!}),signal:AbortSignal.timeout(55000)});
   const {state,...response}=result;
   const next=memory.parse({state,expires:Date.now()+15*60_000,history:[...history,
     {role:'user',content:result.transcript},{role:'assistant',content:result.reply}].slice(-12)});
   return {...response,context:seal.encrypt(scope,JSON.stringify(next))};
  }catch(error){
   const code=error instanceof Error?error.message:'';
   if(code==='JADE_LAB_CREDENTIAL_UNAVAILABLE')throw denied();
   if(['JADE_LAB_AUTH_FAILED','JADE_LAB_ACCESS_DENIED','JADE_LAB_MODEL_NOT_FOUND'].includes(code))
     throw new AutomationError(code,422);
   if(code==='JADE_LAB_INSUFFICIENT_QUOTA'||code==='JADE_LAB_RATE_LIMIT')throw new AutomationError(code,429);
   if(code==='JADE_LAB_TIMEOUT')throw new AutomationError(code,504);
   if(code==='JADE_LAB_INPUT_INVALID'||code==='JADE_LAB_TRANSCRIPTION_FAILED')throw new AutomationError(code,422);
   throw new AutomationError('JADE_LAB_UNAVAILABLE',503);
  }
 };
}
