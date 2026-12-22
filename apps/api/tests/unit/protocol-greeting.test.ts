import {beforeEach,expect,it,vi} from 'vitest';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
const mocks=vi.hoisted(()=>({scope:{organizationId:'org',channelId:'box',integrationId:'integration',destinationRevision:1,accountId:7,inboxId:9},
 credential:1,revision:1,allowed:true,state:'READY',remote:'51',saved:null as string|null,lease:true}));
vi.mock('../../src/modules/attendance/repository.js',()=>({lockAttendanceChannel:vi.fn(async()=>{}),resolveAttendanceScope:vi.fn(async()=>mocks.scope)}));
vi.mock('../../src/modules/attendance/runtime-authority.js',()=>({runtimeAuthorityAllows:vi.fn(async()=>true)}));
vi.mock('../../src/modules/attendance/control-service.js',()=>({readChatwootAttendanceGate:vi.fn(async()=>({allowed:mocks.allowed,state:mocks.state,revision:mocks.revision,cycle:1}))}));
vi.mock('../../src/modules/integrations/chatwoot-context.js',()=>({readChatwootAccount:vi.fn(async()=>({status:'READY',credential_version:mocks.credential,base_url:'https://central.example.test'}))}));
import {createProtocolGreeting} from '../../src/modules/automations/protocol-greeting.js';
import {createAutomationEffectDispatcher} from '../../src/commands/automation-worker.js';
import {ChatwootError} from '../../src/modules/integrations/chatwoot-client.js';
const item={id:'effect',organizationId:'org',executionId:'execution',channelId:'box',conversationId:'conversation',nodeId:'hello',
 kind:'SEND_TEXT',leaseToken:'lease',payload:{text:'Welcome',jrcAttendanceProtocolVersion:1}} as OutboxRow;
const query=vi.fn(async(sql:string)=>{
 if(sql.includes('content->>'))return {rows:mocks.saved?[{text:mocks.saved}]:[],rowCount:0};
 if(sql.includes('from automation_outbox'))return {rows:[],rowCount:mocks.lease?1:0};
 if(sql.includes('from automation_executions'))return {rows:[{automationId:'flow',version:1}],rowCount:1};
 if(sql.includes('from chatwoot_conversations'))return {rows:[{remoteId:mocks.remote,contactId:'41'}],rowCount:1};
 throw Error('Unexpected SQL');
});
const tx={query} as never;
const protocol=vi.fn(async()=> 'JRC-51-101');
const service=()=>createProtocolGreeting({transact:async(_org,work)=>work(tx),client:()=>({attendanceProtocol:protocol}) as never});
beforeEach(()=>{Object.assign(mocks,{credential:1,revision:1,allowed:true,state:'READY',remote:'51',saved:null,lease:true});vi.clearAllMocks();});
it('uses a fast local preflight only for a temporarily blocked matching greeting before the remote request',async()=>{
 vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE','org/box/integration/7/9');
 try{
  mocks.allowed=false;
  for(const state of ['READY','INITIALIZING','HUMAN','PAUSED','RECONCILE']){
   mocks.state=state;
   await expect(service().prepare(item)).rejects.toThrow(['READY','INITIALIZING'].includes(state)
    ?'ATTENDANCE_PROTOCOL_WAITING_MIRROR':'ATTENDANCE_PROTOCOL_UNAVAILABLE');
  }
  vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE','org/box/integration/7/10');
  mocks.state='READY';
  await expect(service().prepare(item)).rejects.toThrow('ATTENDANCE_PROTOCOL_UNAVAILABLE');
  expect(protocol).not.toHaveBeenCalled();
 }finally{vi.unstubAllEnvs();}
});
it('rechecks only a safe transient protocol GET in the exact BRANEF inbox before enqueueing',async()=>{
 const enqueueOutgoing=vi.fn();
 const dispatch=createAutomationEffectDispatcher({transact:vi.fn(),messaging:{enqueueOutgoing} as never,protocolGreeting:service()});
 const scope='org/box/integration/3/13';
 vi.useFakeTimers();
 Object.assign(mocks.scope,{accountId:3,inboxId:13});
 try{
  for(const [env,attempts,err,ms] of [
   [scope,1,new ChatwootError('CHATWOOT_INVALID_RESPONSE',true),1000],
   [scope,2,new ChatwootError('CHATWOOT_INVALID_RESPONSE',true),2000],
   [scope,7,new ChatwootError('CHATWOOT_INVALID_RESPONSE',true),30000],
   [scope,1,new ChatwootError('CHATWOOT_INVALID_RESPONSE',false,true),30000],
   [scope,1,new ChatwootError('CHATWOOT_BINDING_MISMATCH'),30000],
   [scope,1,new Error('CHATWOOT_INVALID_RESPONSE'),30000],
   ['org/box/other/3/13',1,new ChatwootError('CHATWOOT_INVALID_RESPONSE',true),30000],
  ] as const){
   vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',env);
   protocol.mockRejectedValueOnce(err);
   expect(await dispatch.dispatch({...item,attempts})).toMatchObject({kind:'NOT_SENT',error:err.message,retryAt:new Date(Date.now()+ms)});
  }
  expect(enqueueOutgoing).not.toHaveBeenCalled();
 }finally{
  Object.assign(mocks.scope,{accountId:7,inboxId:9});
  vi.useRealTimers();vi.unstubAllEnvs();protocol.mockReset();
 }
});
it('binds the greeting to the existing JRC connection and rechecks it before queueing',async()=>{
 const prepared=await service().prepare(item);
 expect(prepared.text).toBe('Seu protocolo de atendimento é JRC-51-101.\n\nWelcome');
 expect(protocol).toHaveBeenCalledWith(7,9,51,41);await prepared.validate(tx);
 mocks.revision++;await expect(prepared.validate(tx)).rejects.toThrow('ATTENDANCE_PROTOCOL_AUTHORITY_LOST');
});
it.each(['credential','mapping','human','lease'])('refuses queueing after %s changes',async change=>{
 const prepared=await service().prepare(item);
 if(change==='credential')mocks.credential++;
 if(change==='mapping')mocks.remote='52';
 if(change==='human')mocks.allowed=false;
 if(change==='lease')mocks.lease=false;
 await expect(prepared.validate(tx)).rejects.toThrow();
});
it('reuses the exact persisted content after a crash without consulting a later attendance',async()=>{
 mocks.saved='Seu protocolo de atendimento é JRC-51-100.\n\nWelcome';
 const prepared=await service().prepare(item);expect(prepared.text).toBe(mocks.saved);
 expect(protocol).not.toHaveBeenCalled();await prepared.validate(tx);
});
