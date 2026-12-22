import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import type {OutboxRow} from './repository.js';
import {lockAttendanceChannel,resolveAttendanceScope} from '../attendance/repository.js';
import {runtimeAuthorityAllows} from '../attendance/runtime-authority.js';
import {readChatwootAttendanceGate} from '../attendance/control-service.js';
import {readChatwootAccount,type AccountRow} from '../integrations/chatwoot-context.js';
import {ChatwootError,type ChatwootClient} from '../integrations/chatwoot-client.js';

// Only a read before the enqueue transaction can carry this signal. Keep
// the original diagnostic and go through the full lease and authority gates again.
export class PendingProtocolRead extends Error {}

export interface ProtocolGreeting {prepare(item:OutboxRow):Promise<{text:string;validate(tx:TenantTransaction):Promise<void>}>}
// The graph opts in on its first greeting only. The canonical JRC response must
// independently confirm that this account/box has Branef attendance enabled.
export function createProtocolGreeting(options:{transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;client(account:AccountRow):ChatwootClient}):ProtocolGreeting{
 async function context(tx:TenantTransaction,item:OutboxRow,preflight=false){
  await lockAttendanceChannel(tx,item.organizationId,item.channelId);
  const lease=(await tx.query(`select id from automation_outbox where organization_id=$1 and id=$2 and status='UNKNOWN'
   and lease_token=$3 and lease_expires_at>clock_timestamp() for update`,[item.organizationId,item.id,item.leaseToken])).rowCount;
  if(!lease)throw Error('ATTENDANCE_PROTOCOL_LEASE_LOST');
  const execution=(await tx.query<{automationId:string;version:number}>(`select automation_id as "automationId",version from automation_executions
   where organization_id=$1 and id=$2 and channel_id=$3 and conversation_id=$4`,[item.organizationId,item.executionId,item.channelId,item.conversationId])).rows[0];
  if(!execution||!await runtimeAuthorityAllows(tx,{...execution,organizationId:item.organizationId,channelId:item.channelId,conversationId:item.conversationId},false))throw Error('ATTENDANCE_PROTOCOL_AUTHORITY_LOST');
  const scope=await resolveAttendanceScope(tx,item.organizationId,item.channelId),account=await readChatwootAccount(tx,item.organizationId);
  const gate=await readChatwootAttendanceGate(tx,{organizationId:item.organizationId,channelId:item.channelId,conversationId:item.conversationId!});
  // A mapping can still be initializing, or have a receipt in flight. Retry
  // the local check sooner without looking up a protocol or sending anything.
  if(preflight&&scope&&account?.status==='READY'&&!gate.allowed&&(gate.state==='INITIALIZING'||gate.state==='READY')
    &&process.env.BRANEF_PERMANENT_REENTRY_SCOPE===[item.organizationId,item.channelId,scope.integrationId,scope.accountId,scope.inboxId].join('/'))
    throw Error('ATTENDANCE_PROTOCOL_WAITING_MIRROR');
  if(!scope||!account||account.status!=='READY'||!gate.allowed)throw Error('ATTENDANCE_PROTOCOL_UNAVAILABLE');
  const mapping=(await tx.query<{remoteId:string;contactId:string}>(`select remote_conversation_id as "remoteId",contact_id as "contactId" from chatwoot_conversations
   where organization_id=$1 and integration_id=$2 and conversation_id=$3`,[item.organizationId,scope.integrationId,item.conversationId])).rows[0];
  if(!mapping)throw Error('ATTENDANCE_PROTOCOL_WAITING_MIRROR');
  return {scope,account,mapping,gate};
 }
 return {async prepare(item){
  const saved=await options.transact(item.organizationId,async tx=>(await tx.query<{text:string}>(`select content->>'text' as text from messaging_messages
   where organization_id=$1 and channel_id=$2 and conversation_id=$3 and idempotency_key=$4 and direction='OUTGOING' and source='AUTOMATION'`,
   [item.organizationId,item.channelId,item.conversationId,`automation:${item.id}`])).rows[0]);
  // The persisted content wins after a crash; never rerender a previous send
  // using a later attendance's protocol or a changed remote response.
  if(saved?.text)return {text:saved.text,validate:async()=>{}};
  const initial=await options.transact(item.organizationId,tx=>context(tx,item,true));
  const protocol=await options.client(initial.account).attendanceProtocol(initial.scope.accountId,initial.scope.inboxId,
   Number(initial.mapping.remoteId),Number(initial.mapping.contactId)).catch((error:unknown)=>{
    const {integrationId,accountId,inboxId}=initial.scope;
    if(accountId===3&&inboxId===13&&process.env.BRANEF_PERMANENT_REENTRY_SCOPE===
       [item.organizationId,item.channelId,integrationId,accountId,inboxId].join('/')&&
       error instanceof ChatwootError&&error.code==='CHATWOOT_INVALID_RESPONSE'&&error.retrySafe&&!error.uncertain&&
       (error.httpStatus===undefined||error.httpStatus===200))throw new PendingProtocolRead(error.code);
    throw error;
   });
  if(typeof item.payload.text!=='string'||!item.payload.text)throw Error('AUTOMATION_TEXT_REQUIRED');
  return {text:`Seu protocolo de atendimento é ${protocol}.\n\n${item.payload.text}`,async validate(tx){
   const current=await context(tx,item);
   if(JSON.stringify(current.scope)!==JSON.stringify(initial.scope)||current.account.credential_version!==initial.account.credential_version||
    current.account.base_url!==initial.account.base_url||current.gate.revision!==initial.gate.revision||
    current.mapping.remoteId!==initial.mapping.remoteId||current.mapping.contactId!==initial.mapping.contactId)throw Error('ATTENDANCE_PROTOCOL_AUTHORITY_LOST');
  }};
 }};
}
