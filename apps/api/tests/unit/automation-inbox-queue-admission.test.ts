import {it,expect,vi} from 'vitest';
import {AUTOMATION_ORIGIN} from '@jrc/contracts';
import {createPostgresHandoffRepository} from '../../src/modules/attendance/handoff-repository.js';
import {createHandoffReadiness} from '../../src/modules/attendance/handoff-readiness.js';

const lab=vi.hoisted(()=>({
  scope:{organizationId:'org',channelId:'channel',integrationId:'00000000-0000-4000-8000-000000000020',
    destinationRevision:1,accountId:900001,inboxId:900062},
  account:{base_url:'https://central.example.invalid',credential_version:3,status:'READY',destination:{approvalStatus:'APPROVED'}},
}));
vi.mock('../../src/modules/attendance/repository.js',()=>({
  resolveAttendanceScope:async()=>lab.scope,lockAttendanceChannel:async()=>{},
}));
vi.mock('../../src/modules/attendance/control-service.js',()=>({
  interruptChatwootAttendance:async()=>{},readChatwootAttendanceGate:async()=>({allowed:true}),
}));
vi.mock('../../src/modules/integrations/chatwoot-context.js',()=>({readChatwootAccount:async()=>lab.account}));
vi.mock('../../src/modules/tenancy/operational-limits.js',()=>({requireActiveOrganization:async()=>{}}));
const {organizationId,channelId,...destination}=lab.scope;
const data={handoffVersion:4,destination:{...destination,credentialRevision:3},target:{kind:'INBOX_QUEUE'}};
const item={organizationId,channelId,id:'op',executionId:'exec',conversationId:'chat',kind:'HANDOFF',ordinal:0};
const graph={nodes:[{type:'handoff',id:'human',label:'Fila',position:{x:0,y:0},data}],edges:[]};
const context={channelId,conversationId:item.conversationId,executionId:item.executionId,runtimeState:{},
  tenantStatus:'ACTIVE',featureEnabled:true,executionStatus:'HANDOFF',bindingStatus:'ACTIVE',bindingAutomation:'auto',
  automationId:'auto',version:1,bindingVersion:1,ownerExecutor:'BROKER',ownerAutomation:'auto',ownerVersion:1,remoteBinding:null,
  botPublicId:'auto',botOrigin:AUTOMATION_ORIGIN,mode:'BOT',controlState:'READY',remoteId:'900030',mappedRemoteId:'900030',cycle:1};
function txFor(payload:unknown=data,state={}){
  const row=(v:any)=>({rows:[v],rowCount:1});
  const empty={rows:[],rowCount:0};
  return {query:vi.fn(async(sql:string,args:any[])=>{
    if(sql.includes('SELECT channel_id FROM chatwoot_connections'))return row({channel_id:channelId});
    if(sql.includes('FROM automation_executions e JOIN automation_bindings'))return row({...context,runtimeState:state});
    if(sql.includes('FROM attendance_handoff_operations WHERE'))return empty;
    if(sql.includes('SELECT payload,created_at'))return row({payload,createdAt:new Date()});
    if(sql.includes('SELECT o.status,m.state'))return empty;
    if(sql.includes('INSERT INTO attendance_sessions'))return row({id:'session',revision:1});
    if(sql.includes('UPDATE chatwoot_attendance_controls'))return row({revision:2});
    if(sql.includes('INSERT INTO attendance_handoff_operations')){
      if(sql.includes('ACTION_REQUIRED'))return row({state:'ACTION_REQUIRED',error:args.at(-1)});
      return row({snapshot:JSON.parse(args.at(-1)),phase:'PREPARED',state:'PENDING'});
    }
    if(sql.includes('UPDATE automation_outbox'))return empty;
    throw Error('Instrução não prevista no ensaio');
  })};
}
it('admite a fila apenas após revalidar política, associação e revisão da caixa',async()=>{
  const tx=txFor(),validateTarget=vi.fn(async()=>{throw Error('Alvo individual inesperado')});
  const catalog:any={scope:lab.scope,credentialRevision:3,inboxPolicy:{greetingEnabled:false,autoAssignmentEnabled:false},
    capabilities:{agentBot:'SUPPORTED',agents:'SUPPORTED',inboxMembership:'SUPPORTED'},remoteBot:null,agents:[{id:90,inboxMember:true}]};
  const readiness=createHandoffReadiness({transact:async(org,work)=>work(tx as never),catalog:async()=>catalog,validateTarget});
  const plan=await readiness.prepare(organizationId,graph,channelId);
  await plan.assertCurrent(tx as never);
  expect(validateTarget).not.toHaveBeenCalled();
  await expect(readiness.prepare(organizationId,graph,'outro-canal')).rejects.toThrow('ATTENDANCE_HANDOFF_CHANNEL_MISMATCH');
  catalog.credentialRevision=4;
  await expect(readiness.prepare(organizationId,graph,channelId)).rejects.toThrow('CHATWOOT_CONTEXT_CHANGED');
  catalog.credentialRevision=3;
  catalog.agents=[];
  await expect(readiness.prepare(organizationId,graph,channelId)).rejects.toThrow('ATTENDANCE_QUEUE_WITHOUT_MEMBERS');
  catalog.inboxPolicy.autoAssignmentEnabled=true;
  await expect(readiness.prepare(organizationId,graph,channelId)).rejects.toThrow('ATTENDANCE_DISABLE_INBOX_AUTO_ASSIGNMENT');
});
it('o repositório grava um marcador explícito no snapshot sem atribuir IDs',async()=>{
  const prepared=await createPostgresHandoffRepository().prepare(txFor() as never,item as never);
  expect(prepared).toMatchObject({fresh:true,operation:{phase:'PREPARED',state:'PENDING',
    snapshot:{scope:lab.scope,inboxQueue:true,target:{teamId:null,agentId:null},remoteConversationId:900030}}});
});
it.each([
  [{...data,target:{agentId:null,teamId:null}},{},'HANDOFF_DESTINATION_REQUIRED_REPUBLISH'],
  [{...data,intakeRequest:{}},{},'HANDOFF_DESTINATION_REQUIRED_REPUBLISH'],
  [{...data,destination:{...data.destination,inboxId:900063}},{},'HANDOFF_CONTEXT_CHANGED'],
  [data,{boxDirectory:{}},'FLOW_BOX_TARGET_CHANGED'],
] as const)('rejeita configuração inválida ou desatualizada no repositório',async(payload,state,error)=>{
  const prepared=await createPostgresHandoffRepository().prepare(txFor(payload,state) as never,item as never);
  expect(prepared).toMatchObject({operation:{state:'ACTION_REQUIRED',error}});
});
