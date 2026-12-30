import {createJadeDocuments} from '../jade-identity/documents.js';
import type {RedisEvalClient} from '../auth/rate-limit/redis-store.js';
import {AutomationError} from './errors.js';
import {randomUUID} from 'node:crypto';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {lockAttendanceChannelRead,resolveAttendanceScope} from '../attendance/repository.js';
import {runtimeAuthorityAllows} from '../attendance/runtime-authority.js';
import {createJadeIdentityService} from '../jade-identity/service.js';
import {createJadeIdentityStore} from '../jade-identity/store.js';
import {CoreSchema,createConfiguredJadeErp,type ConfiguredJadeErpOptions} from '../jade-identity/configured.js';
import type {JadeIdentityScope,JadeIdentityBinding} from '../jade-identity/contracts.js';
import {createPostgresAutomationRepository,type OutboxRow} from './repository.js';
import {jadeAction,jadeSteps,readJadeConfig,type JadeStep} from './jade-native-runtime.js';
import type {OutboxDispatchResult} from './service.js';

export function jadeDocumentsFor(env:NodeJS.ProcessEnv,redis:RedisEvalClient){
 const policy=readJadeConfig(env);
 if(!policy||policy.profiles.driver!=='CORE_V1'||!policy.documentOrigin||!env.JADE_DOCUMENT_KEY||
    env.JADE_DOCUMENT_KEY===env.JADE_IDENTITY_KEY)return null;
 try{
   const documents=createJadeDocuments({redis,organizationId:policy.organizationId,publicOrigin:policy.publicOrigin,
      allowedOrigin:policy.documentOrigin,encryptionKey:env.JADE_DOCUMENT_KEY});
   return {documents,saveDocument:(documentRef:string,url:string)=>documents.issue({organizationId:policy.organizationId,documentRef,url})};
 }catch{return null;}
}
type Options=Pick<ConfiguredJadeErpOptions,'transact'|'resolveCredential'|'request'|'saveDocument'|'readGrants'>;
type State={conversationId:string;sender:string;purpose:'SUPPORT'|'BILLING';node:string;waitId:string|null;
 customerRef:string|null;chargeRef:string|null;subject:string;messageId:string|null;confirmationId:string|null};
const reject=():OutboxDispatchResult=>({kind:'UNKNOWN',error:'JADE_AUTHORITY_OR_RECEIPT_UNCERTAIN'});
const result=(outcome:string,output:string):OutboxDispatchResult=>({kind:'SENT',resumePayload:{outcome,output}});

// Only a locally approved version can reach the ERP. No URL, organization,
// contact, credential, invoice or write confirmation comes from the chatbot.
export function createJadeBridge(env:NodeJS.ProcessEnv,options:Options){
 const policy=readJadeConfig(env);
 if(!policy)return null;
 const {organizationId:org,channelId,automationId,version,secret}=policy;
 const {transact}=options,repo=createPostgresAutomationRepository();
 async function current(tx:TenantTransaction,executionId:string,item?:OutboxRow):Promise<State|null>{
  await lockAttendanceChannelRead(tx,org,channelId);
  const row=(await tx.query<State>(`SELECT c.id AS "conversationId",p.external_id AS sender,
    e.state->'variables'->>'setor' AS purpose,e.current_node_id AS node,
    e.state->'variables'->>'pedido' AS subject,e.input->>'messageId' AS "messageId",
    h.wait_id AS "waitId",r.customer_ref AS "customerRef",r.selected_charge_ref AS "chargeRef",
    r.confirmation_message_id AS "confirmationId"
   FROM automation_executions e JOIN automation_bindings b ON b.organization_id=e.organization_id
    AND b.id=e.binding_id AND b.channel_id=e.channel_id AND b.automation_id=e.automation_id AND b.version=e.version
   JOIN messaging_conversations c ON c.organization_id=e.organization_id AND c.channel_id=e.channel_id AND c.id=e.conversation_id
   JOIN messaging_channels ch ON ch.organization_id=e.organization_id AND ch.id=e.channel_id
    AND ch.provider='META' AND ch.transport='BROKER_TRANSPORT'
   JOIN messaging_contacts p ON p.organization_id=c.organization_id AND p.id=c.contact_id
   JOIN automation_waits w ON w.organization_id=e.organization_id AND w.execution_id=e.id AND w.node_id=e.current_node_id
   LEFT JOIN jade_identity_challenges h ON h.organization_id=e.organization_id AND h.execution_id=e.id
    AND h.conversation_id=c.id AND h.purpose=e.state->'variables'->>'setor' AND h.expires_at>clock_timestamp()
   LEFT JOIN jade_identity_results r ON r.organization_id=h.organization_id AND r.execution_id=h.execution_id
    AND r.wait_id=h.wait_id AND r.purpose=h.purpose AND r.expires_at>clock_timestamp()
   WHERE e.organization_id=$1 AND e.channel_id=$2 AND e.automation_id=$3 AND e.version=$4 AND e.id=$5
    AND e.status='WAITING' AND b.status='ACTIVE' AND w.kind='IO' AND w.status='WAITING'
    AND c.recipient_kind='INDIVIDUAL' AND c.mode='BOT'
   FOR NO KEY UPDATE OF e`,[org,channelId,automationId,version,executionId])).rows;
  const s=row[0];
  if(!s||row.length!==1||!['BILLING','SUPPORT'].includes(s.purpose)||!/^[1-9][0-9]{7,14}$/.test(s.sender))return null;
  if(item&&(item.organizationId!==org||item.channelId!==channelId||item.conversationId!==s.conversationId||
    item.executionId!==executionId||item.nodeId!==s.node||item.kind!=='IO_HTTP'||item.attempts!==1||
    !(await tx.query(`SELECT 1 FROM automation_outbox WHERE organization_id=$1 AND execution_id=$2 AND id=$3
    AND node_id=$4 AND lease_token=$5 AND status='UNKNOWN' AND attempts=1 AND lease_expires_at>clock_timestamp()`,
    [org,executionId,item.id,s.node,item.leaseToken])).rowCount))return null;
  const dest=await resolveAttendanceScope(tx,org,channelId);
  if(!dest||dest.integrationId!==policy!.integrationId||dest.accountId!==policy!.accountId||
    dest.inboxId!==policy!.inboxId||dest.destinationRevision!==policy!.destinationRevision)return null;
  if(!await runtimeAuthorityAllows(tx,{organizationId:org,channelId,conversationId:s.conversationId,automationId,version,executionId}))return null;
  return s;
 }
 function matches(s:State|null,b:JadeIdentityBinding):s is State{
   return !!s&&b.organizationId===org&&b.channelId===channelId&&b.conversationId===s.conversationId&&
    b.cycleId===s.conversationId&&b.purpose===s.purpose&&s.waitId===b.waitId;
 }
 async function resume(tx:TenantTransaction,id:string,waitId:string,verified:boolean,identified=false,recognized=false){
  return repo.resumeExecution(tx,{org,id,eventId:randomUUID(),eventKey:'jade:form:'+waitId,
   payload:{outcome:'success',output:verified?'VERIFIED':identified?(recognized?'CONTACT_RECOGNIZED':'COMPANY_IDENTIFIED'):'DENIED'}});
 }
 const store=createJadeIdentityStore({transact,
  async resolveSender(tx,b){
   if(b.organizationId!==org||b.channelId!==channelId)return null;
   const s=await current(tx,b.executionId);
   if(!s||b.cycleId!==s.conversationId||b.conversationId!==s.conversationId||b.purpose!==s.purpose)return null;
   if(s.node==='issue_identity'&&!s.waitId)return s.sender;
   return s.node==='wait_identity'&&s.waitId===b.waitId?s.sender:null;
  },
  async resume(tx,b,decision){
   const s=await current(tx,b.executionId);
   return matches(s,b)&&s.node==='wait_identity'&&resume(tx,b.executionId,b.waitId,decision.verified,
     !decision.verified&&decision.companyIdentified===true,!decision.verified&&decision.recognizedContact===true);
  }
 });
 const rawGrantKey=env.JADE_CORE_GRANT_KEY??'';
 const grantKey=Buffer.from(rawGrantKey,'base64');
 const validGrantKey=grantKey.length===32&&grantKey.toString('base64')===rawGrantKey&&
  rawGrantKey!==env.JADE_IDENTITY_KEY&&rawGrantKey!==env.JADE_DOCUMENT_KEY;
 function adapters(item?:OutboxRow){
  return createConfiguredJadeErp({...options,profiles:policy!.profiles,organizationId:org,secret,...(validGrantKey?{grantKey}:{}),
    authorize:async(scope,identity,op)=>!!item&&transact(org,async tx=>{
      const s=await current(tx,scope.executionId,item);
      if(!matches(s,scope)||s.sender!==scope.sender||s.customerRef!==identity.customerRef)return false;
      if('confirmationId' in op){
       if(s.confirmationId!==op.confirmationId||s.messageId!==op.confirmationId)return false;
       return op.kind==='BTV_SECOND_COPY'?s.node==='billing_write'&&s.chargeRef===op.chargeRef:
         s.node==='support_write'&&s.subject.trim().slice(0,2500)===op.description;
      }
      return true;
    })});
 }
 const {erp,enabled}=adapters();
 if(!enabled)return null;
 // A successful lookup alone does not mean the configured adapter can act.
 // Keep this per sector and independent of the graph and model's proposal.
 const core=CoreSchema.safeParse(policy.profiles);
 const writable=core.success?{
   SUPPORT:Boolean(core.data.ksys.writeEnabled&&core.data.ksys.requesterId&&core.data.ksys.typeId&&
     core.data.ksys.itemId&&core.data.ksys.serviceId),
   BILLING:Boolean(core.data.btv.mode==='EXECUTE'&&core.data.btv.billingField&&
     core.data.btv.documentOrigin===policy.documentOrigin&&options.saveDocument),
 }:null;
 const service=createJadeIdentityService({publicOrigin:policy.publicOrigin,secret,store,erp});
 async function dispatch(item:OutboxRow):Promise<OutboxDispatchResult>{
  const step=Object.hasOwn(jadeSteps,item.nodeId)?jadeSteps[item.nodeId as keyof typeof jadeSteps]:null;
  if(!step||item.organizationId!==org||item.payload.jadeConfigVersion!==1||item.payload.operation!==step)return reject();
  const id=item.executionId;
  const s=await transact(org,tx=>current(tx,id,item));
  if(!s)return reject();
  const scope:JadeIdentityScope={organizationId:org,channelId,conversationId:s.conversationId,cycleId:s.conversationId,
    sender:s.sender,purpose:s.purpose,executionId:id,waitId:s.waitId??item.id};
  const guarded=(reply:OutboxDispatchResult):OutboxDispatchResult=>reply.kind!=='SENT'?reply:{...reply,commit:async tx=>{
    const live=await current(tx,id,item);
    if(!live||live.sender!==s.sender||live.purpose!==s.purpose)throw new AutomationError('AUTOMATION_AGENT_AUTHORITY_CHANGED',409);
    if(reply.commit)await reply.commit(tx);
  }};
  if(step==='ISSUE'){
    if(s.waitId)return reject();
    const link=await service.issue(scope);
    return guarded(link?result('success',link.url):result('client_error',''));
  }
  if(step==='WAIT'){
    // Form POST or expiry owns the resume. It must not be invented by a manual retry.
    return s.waitId?{kind:'SENT'}:guarded(result('client_error','DENIED'));
  }
  if(!s.waitId||!s.customerRef)return guarded(result('client_error','REVIEW'));
  const readOnly=writable!==null&&!writable[s.purpose];
  let confirmationId:string|undefined;
  if(step==='CREATE_TICKET'||step==='SECOND_COPY'){
    // A pending confirmation may predate a change to read-only mode.
    if(readOnly)return guarded(result('client_error','REVIEW'));
    if(!s.messageId||s.confirmationId||!s.subject)return reject();
    // A fresh incoming text on this conversation, after the lookup, is the sole
    // authority for a write. AI output or a manual variable cannot stand in for it.
    const confirmed=await transact(org,async tx=>{
     const active=await current(tx,id,item);
     if(!matches(active,scope)||active.messageId!==s.messageId)return false;
     const update=await tx.query(`UPDATE jade_identity_results r SET confirmation_message_id=m.id
        FROM messaging_messages m WHERE r.organization_id=$1 AND r.execution_id=$2 AND r.wait_id=$3
        AND r.confirmation_message_id IS NULL AND r.expires_at>clock_timestamp()
        AND m.organization_id=r.organization_id AND m.conversation_id=r.conversation_id AND m.channel_id=r.channel_id
        AND m.id=$4 AND m.direction='INCOMING' AND m.source='CONTACT' AND m.content->>'type'='TEXT'
        AND upper(trim(m.content->>'text'))='SIM' AND m.upstream_message_id IS NOT NULL AND NOT m.is_historical AND m.created_at>clock_timestamp()-interval '10 minutes'
        AND EXISTS (SELECT 1 FROM automation_outbox o WHERE o.organization_id=r.organization_id
         AND o.execution_id=r.execution_id AND o.node_id=$5 AND o.kind='SEND_TEXT' AND o.status='SENT'
         AND o.updated_at<=m.created_at)`,[org,id,s.waitId,s.messageId,s.purpose==='BILLING'?'billing_confirm':'support_confirm']);
     return update.rowCount===1;
    });
    if(!confirmed)return guarded(result('client_error','REVIEW'));
    confirmationId=s.messageId;
  }
  const action=await jadeAction({scope,identity:{verified:true,customerRef:s.customerRef},step:step as JadeStep,
    subject:s.subject??'',run:adapters(item).operations.execute,...(confirmationId?{confirmationId}:{}),
    ...(s.chargeRef?{chargeRef:s.chargeRef}:{}),...(policy!.profiles.driver==='CORE_V1'?{documentOrigin:policy!.publicOrigin,redeemAtBroker:true,driver:'CORE_V1' as const}:
      policy!.documentOrigin?{documentOrigin:policy!.documentOrigin}:{})});
  if(action.outcome==='unknown')return reject();
  // Route a completed read to the team without offering confirmation or
  // reserving a charge for a second copy that cannot be issued.
  if(readOnly&&action.output==='CLEAR')return guarded(result('success','REVIEW'));
  const reply=result(action.outcome,action.output);
  if(action.chargeRef&&reply.kind==='SENT')reply.commit=async tx=>{
    const row=await tx.query(`UPDATE jade_identity_results SET selected_charge_ref=$4 WHERE organization_id=$1
      AND execution_id=$2 AND wait_id=$3 AND selected_charge_ref IS NULL AND expires_at>clock_timestamp()`,
      [org,id,s.waitId,action.chargeRef]);
    if(row.rowCount!==1)throw new AutomationError('AUTOMATION_AGENT_AUTHORITY_CHANGED',409);
  };
  return guarded(reply);
 }
 // Expiring an abandoned form cannot advance a later cycle or take a conversation back from an agent.
 async function expire(){
   await transact(org,async tx=>{
    const pending=await tx.query<{id:string;wait:string}>(`SELECT h.execution_id AS id,h.wait_id AS wait
      FROM jade_identity_challenges h JOIN automation_executions e ON e.organization_id=h.organization_id AND e.id=h.execution_id
      WHERE h.organization_id=$1 AND h.channel_id=$2 AND h.completed_at IS NULL AND h.expires_at<=clock_timestamp()
      AND e.status='WAITING' AND e.current_node_id='wait_identity' AND e.automation_id=$3 AND e.version=$4
      ORDER BY h.expires_at LIMIT 10`,[org,channelId,automationId,version]);
    for(const p of pending.rows){
     const s=await current(tx,p.id);
     if(s&&s.node==='wait_identity'&&!s.waitId)await resume(tx,p.id,p.wait,false);
    }
   });
 }
 return {organizationId:org,service,dispatch,expire};
}
