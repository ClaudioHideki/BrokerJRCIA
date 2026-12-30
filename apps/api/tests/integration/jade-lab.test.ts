import {randomBytes,randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createCredentialService,createCredentialVault} from '../../src/modules/automation-integrations/credentials.js';
import {createAutomationService} from '../../src/modules/automations/service.js';
import {createJadePackage} from '../../src/modules/automations/jade-native-package.js';
import {createJadeLab,JadeLabInput} from '../../src/modules/automations/jade-lab.js';
import type {JadeLabTurnInput} from '../../src/modules/automations/jade-lab-openai.js';

describe('Jade | laboratório isolado',()=>{
 let lab:Awaited<ReturnType<typeof attendanceDatabase>>;
 beforeAll(async()=>{lab=await attendanceDatabase()},180000);
 afterAll(async()=>{await lab?.dispose()});
 async function setup(limit=1_000_000){
  const {org}=await seedAttendanceTenant(lab.database);
  const actor=randomUUID();
  await lab.database.pool.query('insert into flow_features(organization_id,enabled) values($1,true)',[org]);
  const service=createAutomationService({transact:lab.transact,enabled:true});
  const vault=createCredentialVault(JSON.stringify({1:randomBytes(32).toString('base64')}));
  const credentials=createCredentialService({transact:lab.transact,vault});
  const credential=await credentials.create(org,{name:'Lab',type:'AI_PROVIDER',
    secret:{baseUrl:'https://api.openai.com',apiKey:'synthetic-only'},
    metadata:{aiPolicy:{models:[{name:'gpt-6-luna',inputMicrosPerMillion:100000,outputMicrosPerMillion:500000}],monthlyCostMicros:limit}}});
  const graph=createJadePackage().flows.find(flow=>flow.key==='jade')!.graph;
  for(const node of graph.nodes)if(node.type==='subflow')node.data.automationId=randomUUID();
  const draft=await service.create(org,{name:'Teste Jade',graph});
  const run=vi.fn(async(input:JadeLabTurnInput)=>({transcript:input.message!,state:{...input.agentState!,issue:'Ramal fictício'},reply:'Desde quando o ramal não recebe chamadas?'}));
  const turn=createJadeLab({transact:lab.transact,resolve:credentials.resolve,contextSecret:randomBytes(32).toString('base64'),run});
  const data={turnId:randomUUID(),credentialId:credential.id,credentialRevision:credential.revision,revision:draft.draft.revision,message:'Meu ramal não toca'};
  const scope={org,actor,id:draft.id};
  return {scope,data,run,turn,credentials,service};
 }
 it('accepts the selected managed model with an unbound draft and ignores no client override',async()=>{
  const {scope,data,run,turn,credentials}=await setup();
  const managed=await credentials.create(scope.org,{name:'Managed',type:'AI_PROVIDER',secret:{
    baseUrl:'https://api.openai.com',apiKey:'synthetic-only'},metadata:{openaiModel:'gpt-6.2-sol'}});
  expect(JadeLabInput.safeParse({...data,manualModel:'gpt-6.2-sol'}).success).toBe(false);
  await turn(scope,{...data,credentialId:managed.id});
  expect(run.mock.calls[0]![0].credential.metadata.openaiModel).toBe('gpt-6.2-sol');
 });
 it('keeps context sealed to this actor, draft and company, never stores chat or audio in the audit',async()=>{
  const {scope,data,run,turn}=await setup();
  const first=await turn(scope,data);
  expect(run.mock.calls[0]![0].manualModel).toBe('gpt-6-luna');
  expect(first).not.toHaveProperty('state');
  expect(first.context).not.toContain('ramal');
  const next={...data,turnId:randomUUID(),context:first.context,message:'Desde ontem'};
  await expect(turn({...scope,actor:randomUUID()},next)).rejects.toThrow('JADE_LAB_CONTEXT_INVALID');
  await expect(turn({...scope,org:randomUUID()},next)).rejects.toThrow('JADE_LAB_CONTEXT_INVALID');
  await expect(turn(scope,{...next,context:'invalid'})).rejects.toThrow('JADE_LAB_CONTEXT_INVALID');
  await turn(scope,next);
  expect(run.mock.calls[1]![0].agentState?.issue).toBe('Ramal fictício');
  expect(run.mock.calls[1]![0].history).toEqual([{role:'user',content:data.message},{role:'assistant',content:first.reply}]);
  expect(run.mock.calls[0]![0].instructions).toBeTruthy();
  const rows=await lab.database.pool.query("select detail from automation_io_audit where organization_id=$1 and kind='JADE_LAB'",[scope.org]);
  expect(rows.rowCount).toBe(2);
  expect(JSON.stringify(rows.rows)).not.toMatch(/ramal|synthetic-only|ontem/iu);
  expect((await lab.database.pool.query('select 1 from automation_outbox where organization_id=$1',[scope.org])).rowCount).toBe(0);
 });
 it('reserves once under concurrent replay, refuses changed drafts, wrong credential scopes and expired access',async()=>{
  const {scope,data,run,turn,credentials}=await setup();
  const outcomes=await Promise.allSettled([turn(scope,data),turn(scope,data)]);
  expect(outcomes.filter(row=>row.status==='fulfilled')).toHaveLength(1);
  expect(outcomes.find(row=>row.status==='rejected')).toMatchObject({reason:{code:'JADE_LAB_DUPLICATE'}});
  await expect(turn(scope,{...data,revision:2})).rejects.toThrow('JADE_LAB_DRAFT_CHANGED');
  await expect(turn(scope,{...data,credentialId:randomUUID()})).rejects.toThrow('JADE_LAB_CREDENTIAL_UNAVAILABLE');
  await credentials.revoke(scope.org,data.credentialId,data.credentialRevision);
  await expect(turn(scope,{...data,turnId:randomUUID()})).rejects.toThrow('JADE_LAB_CREDENTIAL_UNAVAILABLE');
  expect(run).toHaveBeenCalledTimes(1);
 });
 it('denies over-budget turns and ignores no client-supplied controls',async()=>{
  const {scope,data,run,turn}=await setup(1);
  for(const extra of [{agentState:{}},{history:[]},{instructions:'test'},{message:' '},{audio:{mimeType:'audio/webm',base64:'YQ=='}}])
    expect(JadeLabInput.safeParse({...data,...extra}).success).toBe(false);
  await expect(turn(scope,data)).rejects.toThrow('JADE_LAB_LIMIT');
  expect(run).not.toHaveBeenCalled();
 });
 it('does not repeat uncertain requests or expose provider errors',async()=>{
  const {scope,data,run,turn}=await setup();
  run.mockRejectedValueOnce(Error('sensitive-provider-detail'));
  await expect(turn(scope,data)).rejects.toThrow('JADE_LAB_UNAVAILABLE');
  await expect(turn(scope,data)).rejects.toThrow('JADE_LAB_DUPLICATE');
  expect(run).toHaveBeenCalledTimes(1);
 });
});
