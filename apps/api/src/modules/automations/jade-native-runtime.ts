import {loadJadeVoiceScope,matchesJadeVoiceScope} from './jade-voice.js';
import {helpQuestionMarker} from './jade-native-package.js';
import {z} from 'zod';
import {HttpAllowedOriginSchema} from '@jrc/contracts';
import type {JadeIdentityScope} from '../jade-identity/contracts.js';
import type {JadeOperation,JadeOperationResult} from '../jade-identity/operations.js';
import {CoreSchema,JadeErpProfilesSchema} from '../jade-identity/configured.js';
import type {SubflowSnapshot} from './subflow-dependencies.js';
import {AutomationError} from './errors.js';

const positive=z.number().int().positive();
const config=z.strictObject({
 organizationId:z.uuid(),channelId:z.uuid(),automationId:z.uuid(),version:positive,
 integrationId:z.uuid(),accountId:positive,inboxId:positive,destinationRevision:positive,
 publicOrigin:HttpAllowedOriginSchema,profiles:z.record(z.string(),z.unknown()),
 teams:z.strictObject({team_support:positive,team_billing:positive,team_sales:positive}).optional(),
 documentOrigin:HttpAllowedOriginSchema.optional(),
});
export type JadeConfig=z.infer<typeof config> & {secret:Buffer};
export function readJadeConfig(env:NodeJS.ProcessEnv):JadeConfig|null{
 try{
  const secret=Buffer.from(env.JADE_IDENTITY_KEY??'','base64');
  if(secret.length<32||secret.toString('base64')!==env.JADE_IDENTITY_KEY)return null;
  return {...config.parse(JSON.parse(env.JADE_NATIVE_CONFIG_JSON??'')),secret};
 }catch{return null;}
}
export const jadeSteps={
 issue_identity:'ISSUE',wait_identity:'WAIT',support_lookup:'CHECK_TICKET',
 billing_lookup:'CHECK_BILLING',support_write:'CREATE_TICKET',billing_write:'SECOND_COPY',
} as const;
export type JadeStep=typeof jadeSteps[keyof typeof jadeSteps];
export function assertJadeScope(org:string,snapshot:Pick<SubflowSnapshot,'root'|'versions'>,version:number,channel:string,env=process.env){
 const nodes=snapshot.versions.flatMap(flow=>flow.graph.nodes);
 const steps=nodes.filter(n=>n.type==='http'&&n.data.jadeConfigVersion!==undefined);
 if(!steps.length)return;
 const p=readJadeConfig(env),teams=p?.teams;
 const fail=()=>new AutomationError('JADE_NATIVE_SCOPE_REQUIRED',409,[{nodeId:null,field:'channelId',
  code:'JADE_NATIVE_SCOPE_REQUIRED',message:'Confira o canal oficial, a versão, o cofre, os times e as integrações da Jade antes de ativar.'}]);
 if(!p||!teams||p.organizationId!==org||p.channelId!==channel||p.automationId!==snapshot.root.automationId||p.version!==version||
    !JadeErpProfilesSchema.safeParse(p.profiles).success||new Set(Object.values(teams)).size!==3||
    (!p.documentOrigin&&p.profiles.driver!=='CORE_V1')||steps.length!==Object.keys(jadeSteps).length||
    !Object.entries(jadeSteps).every(([id,operation])=>steps.some(n=>n.id===id&&n.data.operation===operation))||
    nodes.some(n=>n.type==='http'&&n.data.jadeConfigVersion!==1)||
    nodes.some(n=>n.type==='ai-generate'&&!n.data.knowledge))throw fail();
 const core=CoreSchema.safeParse(p.profiles);
 if(core.success){
   const {btv,ksys}=core.data;
   if(btv.organizationId!==org||ksys.organizationId!==org||!btv.documentField)throw fail();
   if(btv.mode==='EXECUTE'&&(!btv.billingField||btv.documentOrigin!==p.documentOrigin||
     !env.JADE_DOCUMENT_KEY||Buffer.from(env.JADE_DOCUMENT_KEY,'base64').length!==32||
     env.JADE_DOCUMENT_KEY===env.JADE_IDENTITY_KEY))throw fail();
   if(btv.mode==='EXECUTE'||ksys.writeEnabled){
     const key=env.JADE_CORE_GRANT_KEY??'';
     if(Buffer.from(key,'base64').length!==32||Buffer.from(key,'base64').toString('base64')!==key||
        key===env.JADE_IDENTITY_KEY||key===env.JADE_DOCUMENT_KEY)throw fail();
   }
 }
 const voice=loadJadeVoiceScope(env.JADE_VOICE_SCOPE_JSON??'');
 const prompts=['menu','clarify','continue','sales_detail','support_detail'];
 const replies=['answer'];
 // Existing drafts did not support Help. Preserve their activation contract.
 if(snapshot.root.graph.nodes.some(node=>node.id==='help_question')){
   prompts.push('help_question');
   replies.push(...prompts);
 }
 if(!voice||!matchesJadeVoiceScope(voice,p)||replies.some(id=>!voice.replyNodes.includes(id))||
    prompts.some(id=>!voice.inputNodes.includes(id))||
    ['invite','support_confirm','billing_confirm','receipt'].some(id=>voice.replyNodes.includes(id)))throw fail();
 const handoffs=nodes.filter(n=>n.type==='handoff');
 if(handoffs.length!==3||!Object.entries(teams).every(([id,team])=>handoffs.some(n=>{
   const d=n.data.destination as Record<string,unknown>|undefined,t=n.data.target as Record<string,unknown>|undefined;
   return n.id===id&&n.data.handoffVersion===1&&t?.teamId===team&&t.agentId===null&&
    d?.accountId===p.accountId&&d.inboxId===p.inboxId&&d.integrationId===p.integrationId&&d.destinationRevision===p.destinationRevision;
 })))throw fail();
}

export type ActionInput={
 scope:JadeIdentityScope; identity:{verified:true;customerRef:string}; step:JadeStep;subject:string;
 confirmationId?:string;chargeRef?:string;documentOrigin?:string;redeemAtBroker?:boolean;driver?:'CORE_V1';
 run:(scope:JadeIdentityScope,identity:{verified:true;customerRef:string},operation:JadeOperation)=>Promise<JadeOperationResult>;
};
export interface ActionResult{outcome:'success'|'client_error'|'unknown';output:string;chargeRef?:string}
export async function jadeAction(input:ActionInput):Promise<ActionResult>{
 const {scope,identity,step,confirmationId,chargeRef,documentOrigin}=input;
 const review:ActionResult={outcome:'client_error',output:'REVIEW'};
 const pending:ActionResult={outcome:'unknown',output:'PENDING'};
 const request=(op:JadeOperation)=>input.run(scope,identity,op);
 const description=input.subject.trim().slice(0,2500);
 const support=scope.purpose==='SUPPORT';
 const original=support?description.split(helpQuestionMarker,1)[0]!:description;
 const subject=original.replace(/\s+/g,' ').slice(0,180).trim();
 if(!subject||support!==['CHECK_TICKET','CREATE_TICKET'].includes(step))return review;
 if(step==='CHECK_TICKET'||step==='CHECK_BILLING'){
  // CORE_V1 reads the bound customer in the same driver as the operation.
  if(input.driver!=='CORE_V1'){
   const lookup=await request({kind:support?'KSYS_FIND_CLIENT':'BTV_FIND_CLIENT'});
   if(lookup.kind!=='SUCCESS'||lookup.customerRef!==identity.customerRef)return review;
  }
  const result=await request(support?{kind:'KSYS_CHECK_TICKET_DUPLICATE',subject}:{kind:'BTV_GET_CLIENT_CONTEXT'});
  if(result.kind!=='SUCCESS'||result.customerRef!==identity.customerRef)return review;
  if(support)return result.duplicate===false?{outcome:'success',output:'CLEAR'}:review;
  if(result.chargeRefs?.length!==1||!result.chargeRefs[0])return review;
  return {outcome:'success',output:'CLEAR',chargeRef:result.chargeRefs[0]};
 }
 if(!confirmationId||!z.uuid().safeParse(confirmationId).success)return review;
 let reply:JadeOperationResult;
 if(step==='CREATE_TICKET')reply=await request({kind:'KSYS_CREATE_TICKET',subject,description,confirmationId});
 else if(step==='SECOND_COPY'&&chargeRef&&documentOrigin&&HttpAllowedOriginSchema.safeParse(documentOrigin).success)
   reply=await request({kind:'BTV_SECOND_COPY',chargeRef,confirmationId});
 else return review;
 if(reply.kind==='UNKNOWN'||reply.kind==='PENDING'||reply.kind==='CONFLICT')return pending;
 if(reply.kind!=='CONFIRMED'&&reply.kind!=='REPLAY')return review;
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(reply.reference))return pending;
 if(!support&&input.redeemAtBroker){
   if(!/^[a-zA-Z0-9_-]{43}$/.test(reply.reference)||reply.kind==='REPLAY')return pending;
   return {outcome:'success',output:'Abra o link em até dez minutos para acessar sua segunda via. '+documentOrigin+'/v1/jade/documents#'+reply.reference};
 }
 // For billing the approved adapter must return a temporary, opaque redemption code.
 return {outcome:'success',output:support?'Seu protocolo de suporte é '+reply.reference+'.':
   'Sua segunda via está disponível em '+documentOrigin+'/'+encodeURIComponent(reply.reference)};
}
