import { hasInboxQueueMembers, type AttendanceCatalog, type AttendanceScope, type HumanTarget } from '@jrc/contracts';
import type { OutboxRow } from '../automations/repository.js';
import type { OutboxDispatchResult } from '../automations/service.js';
import type { ChatwootClient } from '../integrations/chatwoot-client.js';
import type { AccountRow } from '../integrations/chatwoot-context.js';
import { createPostgresHandoffRepository } from './handoff-repository.js';
import { NativeHandoffError, type HandoffOperation, type HandoffRepository, type HandoffTransactions } from './handoff-types.js';
import {createDirectoryHandoffRecovery,type DirectoryHandoffRecovery} from '../automations/box-handoff-recovery.js';

type Canonical=Awaited<ReturnType<ChatwootClient['attendanceConversation']>>;
interface Options extends HandoffTransactions {
  client(account:AccountRow):ChatwootClient;
  attendanceService:{
    validateTarget(scope:AttendanceScope,target:HumanTarget):Promise<{credentialRevision:number}>;
    catalog(org:string,integrationId:string):Promise<AttendanceCatalog>;
  };
  repository?:HandoffRepository;
  recovery?:DirectoryHandoffRecovery;
}
const errorCode=(error:unknown)=>error instanceof Error&&/^[A-Z][A-Z0-9_]{2,100}$/.test(error.message)?error.message:'HANDOFF_VALIDATION_FAILED';
function scoped(op:HandoffOperation,value:Canonical) {
  const s=op.snapshot!;
  if(value.id!==s.remoteConversationId||value.account_id!==s.scope.accountId||value.inbox_id!==s.scope.inboxId)
    throw new NativeHandoffError('HANDOFF_REMOTE_SCOPE_MISMATCH');
}
function unassigned(op:HandoffOperation,value:Canonical,opening:boolean,brokerBotId?:number|null) {
  scoped(op,value);
  const own=opening&&brokerBotId!=null&&value.meta.assignee?.id===brokerBotId&&value.meta.assignee_type==='AgentBot';
  if(!own&&(value.meta.assignee!==null||value.meta.assignee_type!=null)||value.meta.team!==null||
    value.status!==(opening?'pending':'open'))throw new NativeHandoffError('HANDOFF_REMOTE_CONTROL_CHANGED');
}
function confirmed(op:HandoffOperation,value:Canonical) {
  scoped(op,value);const target=op.snapshot!.target;
  const human=(value.meta.assignee?.type===undefined||value.meta.assignee.type==='user')
    &&(value.meta.assignee_type==null||value.meta.assignee_type==='User')
    &&(value.meta.assignee?.type==='user'||value.meta.assignee_type==='User');
  if(value.status!=='open'||(target.teamId!==null?
    value.meta.team?.id!==target.teamId||(value.meta.assignee!==null?!human:value.meta.assignee_type!=null):
    value.meta.assignee?.id!==target.agentId||!human||value.meta.team!==null))throw new NativeHandoffError('HANDOFF_REMOTE_RESULT_UNCONFIRMED');
}
function inboxQueue(op:HandoffOperation) {
  const s=op.snapshot!;
  if(s.inboxQueue!==true)return false;
  if(s.target.teamId!==null||s.target.agentId!==null||s.routeTeamId!==undefined||
    s.intakeRequest!==undefined||s.intakeDispatchProof!==undefined)
    throw new NativeHandoffError('HANDOFF_QUEUE_TARGET_INVALID');
  return true;
}
function policy(op:HandoffOperation,catalog:AttendanceCatalog,recovery=false) {
  const s=op.snapshot!;
  if(!catalog.scope||Object.entries(s.scope).some(([key,value])=>catalog.scope[key as keyof AttendanceScope]!==value)||catalog.credentialRevision!==s.credentialRevision)
    throw new NativeHandoffError('HANDOFF_CONTEXT_CHANGED');
  if(inboxQueue(op)&&!hasInboxQueueMembers(catalog))
    throw new NativeHandoffError('ATTENDANCE_QUEUE_WITHOUT_MEMBERS');
  if(catalog.inboxPolicy?.greetingEnabled!==false||catalog.inboxPolicy?.autoAssignmentEnabled!==false||
    catalog.capabilities?.agentBot!=='SUPPORTED'||catalog.remoteBot!==null&&catalog.remoteBot.id!==catalog.brokerBotId||
    s.target.teamId!==null&&!catalog.teams.some(team=>team.id===s.target.teamId&&typeof team.autoAssignment==='boolean')||
    !recovery&&s.target.agentId!==null&&!catalog.agents.some(agent=>agent.id===s.target.agentId&&agent.inboxMember))
    throw new NativeHandoffError('HANDOFF_INBOX_POLICY_UNSAFE');
}

/** Network never runs under a database lock. Stock Chatwoot has no compare-and-set
 * assignment API: preflight/readback detect races but cannot eliminate the final
 * GET/POST race. Local takeover always prevents subsequent remote mutations. */
export function createNativeHandoffService(options:Options) {
  const repository=options.repository??createPostgresHandoffRepository();
  const recovery=options.recovery??createDirectoryHandoffRecovery({transact:options.transact,repository,client:options.client});
  const guard=(op:HandoffOperation,lease=true,settlement=false)=>options.transact(op.organizationId,t=>repository.guard(t,op,lease,settlement));
  const fail=(op:HandoffOperation,error:string,uncertain:boolean)=>options.transact(op.organizationId,t=>repository.fail(t,op,error,uncertain));
  async function canonical(op:HandoffOperation,lease:boolean,settlement=false) {
    const account=await guard(op,lease,settlement),s=op.snapshot!;
    const value=await options.client(account).attendanceConversation(s.scope.accountId,s.remoteConversationId);
    await guard(op,lease,settlement);return value;
  }
  async function confirmObservedTarget(op:HandoffOperation,value:Canonical) {
    if(inboxQueue(op)){
      // Opening is the only allowed mutation. Reconciliation may only inspect it.
      if(op.phase!=='OPEN_DISPATCHED')throw new NativeHandoffError('HANDOFF_PHASE_CHANGED');
      unassigned(op,value,false);
      op.settlementTarget={teamId:null,agentId:null};
      return;
    }
    confirmed(op,value);
    const snapshot=op.snapshot!;
    if(snapshot.target.teamId!==null&&value.meta.assignee!==null){
      const validated=await options.attendanceService.validateTarget(snapshot.scope,{teamId:snapshot.target.teamId,agentId:value.meta.assignee.id});
      if(validated.credentialRevision!==snapshot.credentialRevision)throw new NativeHandoffError('HANDOFF_CONTEXT_CHANGED');
    }
    op.settlementTarget={teamId:value.meta.team?.id??null,agentId:value.meta.assignee?.id??null};
  }
  return {
    async dispatch(item:OutboxRow):Promise<OutboxDispatchResult> {
      const prepared=await options.transact(item.organizationId,t=>repository.prepare(t,item));
      if('result' in prepared)return prepared.result;
      let op=prepared.operation;
      if(op.organizationId!==item.organizationId)throw new NativeHandoffError('HANDOFF_SCOPE_MISMATCH');
      if(op.state==='APPLIED')return {kind:'SENT',remoteReference:`chatwoot-handoff:${op.id}`};
      if(op.state==='ACTION_REQUIRED')return {kind:'FAILED',error:op.error??'HANDOFF_ACTION_REQUIRED'};
      if(!prepared.fresh||!op.snapshot)throw new NativeHandoffError('HANDOFF_RECONCILIATION_REQUIRED');
      let dispatched=false;
      try {
        const s=op.snapshot;
        const queue=inboxQueue(op);
        if(!queue){
          const validated=await options.attendanceService.validateTarget(s.scope,s.routeTeamId===undefined?s.target:{teamId:s.routeTeamId,agentId:s.target.agentId});
          if(validated.credentialRevision!==s.credentialRevision)throw new NativeHandoffError('HANDOFF_CONTEXT_CHANGED');
        }
        const initialCatalog=await options.attendanceService.catalog(op.organizationId,s.scope.integrationId);policy(op,initialCatalog);
        unassigned(op,await canonical(op,true),true,initialCatalog.brokerBotId);
        let account=await options.transact(op.organizationId,async t=>{
          const account=await repository.guard(t,op,true);op=await repository.stage(t,op,'OPEN_DISPATCHED');return account;
        });
        dispatched=true;
        if(s.intakeRequest){
          if(!s.intakeDispatchProof)throw new NativeHandoffError('HANDOFF_INTAKE_PROOF_MISSING');
          await options.client(account).handoffIntakeConversation(s.scope.accountId,s.remoteConversationId,
            {scope:s.scope,operationId:op.id,dispatchProof:s.intakeDispatchProof,target:s.target,intake:s.intakeRequest,authorize:()=>guard(op,true)});
          await confirmObservedTarget(op,await canonical(op,true,true));
          await options.transact(op.organizationId,t=>repository.confirm(t,op));
          return {kind:'SENT',remoteReference:`chatwoot-handoff:${op.id}`};
        }
        await options.client(account).handoffFlowConversation(s.scope.accountId,s.remoteConversationId);
        if(queue){
          policy(op,await options.attendanceService.catalog(op.organizationId,s.scope.integrationId));
          await confirmObservedTarget(op,await canonical(op,true,true));
          await options.transact(op.organizationId,t=>repository.confirm(t,op));
          return {kind:'SENT',remoteReference:'chatwoot-handoff:'+op.id};
        }
        unassigned(op,await canonical(op,true),false);
        op=await options.transact(op.organizationId,t=>repository.stage(t,op,'OPENED'));
        // Recheck policy and the canonical conversation immediately before the
        // final assignment. There are no more remote mutations after assignment.
        policy(op,await options.attendanceService.catalog(op.organizationId,s.scope.integrationId));
        if(s.routeTeamId!==undefined){
          const current=await options.attendanceService.validateTarget(s.scope,{teamId:s.routeTeamId,agentId:s.target.agentId});
          if(current.credentialRevision!==s.credentialRevision)throw new NativeHandoffError('HANDOFF_CONTEXT_CHANGED');
        }
        unassigned(op,await canonical(op,true),false);
        account=await options.transact(op.organizationId,async t=>{
          const account=await repository.guard(t,op,true);op=await repository.stage(t,op,'ASSIGNMENT_DISPATCHED');return account;
        });
        await options.client(account).assignAttendanceConversation(s.scope.accountId,s.remoteConversationId,s.target);
        await confirmObservedTarget(op,await canonical(op,true,true));
        await options.transact(op.organizationId,t=>repository.confirm(t,op));
        return {kind:'SENT',remoteReference:`chatwoot-handoff:${op.id}`};
      } catch(error) {
        if(!dispatched&&op.phase==='PREPARED'&&op.state==='PENDING'&&op.snapshot?.routeTeamId!==undefined&&
          ['ATTENDANCE_AGENT_NOT_IN_TEAM','ATTENDANCE_AGENT_NOT_IN_INBOX'].includes(errorCode(error))){
          try{
            const catalog=await options.attendanceService.catalog(op.organizationId,op.snapshot.scope.integrationId);policy(op,catalog,true);
            unassigned(op,await canonical(op,true),true,catalog.brokerBotId);
            const account=await guard(op,true),plan=await recovery.prepare(item,op,account,catalog);
            unassigned(op,await canonical(op,true),true,catalog.brokerBotId);
            return {kind:'FAILED',error:'FLOW_BOX_AGENT_UNAVAILABLE_REOFFERED',commit:plan.commit};
          }catch{/* An unproven scope/control/policy remains paused for explicit review. */}
        }
        await fail(op,errorCode(error),dispatched);
        if(dispatched)throw new NativeHandoffError('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
        return {kind:'FAILED',error:errorCode(error)};
      }
    },
    async reconcileOnce(org:string):Promise<{processed:boolean;id?:string;state?:string}> {
      const op=await options.transact(org,t=>repository.next(t,org));if(!op)return {processed:false};
      if(op.organizationId!==org)throw new NativeHandoffError('HANDOFF_SCOPE_MISMATCH');
      if(!op.snapshot||op.phase==='PREPARED') {
        await fail(op,'HANDOFF_INTERRUPTED_BEFORE_REMOTE_WRITE',false);return {processed:true,id:op.id,state:'ACTION_REQUIRED'};
      }
      try {
        // Reads only. An UNKNOWN open/assignment is never automatically replayed,
        // nor does observing one phase authorize the next phase after a restart.
        if(inboxQueue(op))policy(op,await options.attendanceService.catalog(op.organizationId,op.snapshot.scope.integrationId));
        const value=await canonical(op,false,true);
        await confirmObservedTarget(op,value);
        await options.transact(org,t=>repository.confirm(t,op,'CANONICAL_RECONCILIATION'));return {processed:true,id:op.id,state:'APPLIED'};
      } catch(error) {
        await fail(op,errorCode(error),true);return {processed:true,id:op.id,state:'UNKNOWN'};
      }
    },
  };
}
