import {expect,it,vi} from 'vitest';
import {AutomationHandoffConfigSchema,AutomationHandoffConfigV1Schema,AutomationHandoffDispatchV1Schema,
  humanTargetSchema,validateAutomationGraph,importFlow} from '@jrc/contracts';
import {executeAutomation} from '../apps/api/src/modules/automations/engine.js';
import {createNativeHandoffService} from '../apps/api/src/modules/attendance/handoff-service.js';
import {prepareBotJson} from '../apps/web/src/automations/bot-json.js';

const destination={integrationId:'00000000-0000-4000-8000-000000000020',destinationRevision:2,
  credentialRevision:3,accountId:900001,inboxId:900062};
const data={handoffVersion:4,destination,target:{kind:'INBOX_QUEUE'}};
const nulls={teamId:null,agentId:null};
const scope={organizationId:'00000000-0000-4000-8000-000000000001',
  channelId:'00000000-0000-4000-8000-000000000002',
  integrationId:destination.integrationId,destinationRevision:2,accountId:destination.accountId,inboxId:destination.inboxId};
const graph={nodes:[{id:'start',type:'start',data:{},label:'Início',position:{x:0,y:0}},
  {id:'human',type:'handoff',data,label:'Fila geral da caixa',position:{x:0,y:300}}],
  edges:[{id:'next',source:'start',target:'human',port:'next'}]};
it('exige opção explícita para a fila, mantém V1/V2/V3 e não admite intake ou IDs nesta opção',()=>{
  expect(AutomationHandoffConfigSchema.safeParse(data).success).toBe(true);
  expect(AutomationHandoffDispatchV1Schema.safeParse(data).success).toBe(false);
  expect(AutomationHandoffConfigV1Schema.safeParse({...data,handoffVersion:1,target:nulls}).success).toBe(false);
  expect(humanTargetSchema.safeParse(nulls).success).toBe(false);
  for(const invalid of [{...data,handoffVersion:1},{...data,handoffVersion:2},{...data,handoffVersion:3},
    {...data,target:nulls},{...data,target:{kind:'INBOX_QUEUE',teamId:5}},{...data,target:{kind:'QUEUE'}},
    {...data,target:{kind:'INBOX_QUEUE',agentId:5}},{...data,intake:{}},{...data,intakeRequest:{}},
    {...data,destination:{...destination,inboxId:0}},{...data,destination:{...destination,destinationRevision:undefined}}]){
    expect(AutomationHandoffConfigSchema.safeParse(invalid).success).toBe(false);
  }
});
it('lê o JSON no editor e emite um efeito de fila sem alegar entrega',async()=>{
  const body=JSON.stringify({format:'jrc-broker-flows/1',flow:{name:'Ensaio de fila',graph}});
  const read=importFlow(prepareBotJson(body)).graph;
  expect(validateAutomationGraph(read)).toEqual([]);
  const result=await executeAutomation({graph:read,version:1,automationId:scope.channelId,runtimeStateVersion:2},
    {text:'Ensaio',eventType:'MESSAGE',now:new Date('2026-12-28T12:00Z')},async()=>{throw Error('Sem integrações')});
  expect(result.status).toBe('HANDOFF');
  expect(result.effects).toEqual([{kind:'HANDOFF',payload:data,nodeId:'human',ordinal:0}]);
});
function fixture(){
  const item={kind:'HANDOFF',organizationId:scope.organizationId,payload:data,conversationId:'conv',channelId:scope.channelId};
  const operation:any={id:'op',...item,state:'PENDING',phase:'PREPARED',snapshot:{
    scope,credentialRevision:3,target:nulls,inboxQueue:true,remoteConversationId:900100}};
  const canonical:any={id:900100,account_id:scope.accountId,inbox_id:scope.inboxId,status:'pending',
    meta:{team:null,assignee:null,assignee_type:null}};
  const catalog:any={scope,credentialRevision:3,teams:[],agents:[{id:900400,inboxMember:true}],remoteBot:null,
    inboxPolicy:{greetingEnabled:false,autoAssignmentEnabled:false},
    capabilities:{agentBot:'SUPPORTED',agents:'SUPPORTED',inboxMembership:'SUPPORTED'}};
  let busy=false,fresh=true;
  const offline=()=>{expect(busy).toBe(false)};
  const remote={
    attendanceConversation:vi.fn(async()=>{offline();return structuredClone(canonical)}),
    handoffFlowConversation:vi.fn(async()=>{offline();canonical.status='open'}),
    assignAttendanceConversation:vi.fn(async()=>{throw Error('Escrita extra indevida')}),
    handoffIntakeConversation:vi.fn(async()=>{throw Error('Intake indevido')}),
  };
  const attendanceService={
    validateTarget:vi.fn(async()=>{throw Error('Alvo individual indevido')}),
    catalog:vi.fn(async()=>{offline();return structuredClone(catalog)}),
  };
  const repository={
    async prepare(){const state={operation:structuredClone(operation),fresh};fresh=false;return state},
    guard:vi.fn(async()=>({})),
    stage:vi.fn(async(tx,op,phase)=>{operation.state='UNKNOWN';operation.phase=phase;return structuredClone(operation)}),
    fail:vi.fn(async(tx,op,error,uncertain)=>{operation.error=error;operation.state=uncertain?'UNKNOWN':'ACTION_REQUIRED'}),
    confirm:vi.fn(async(tx,op,evidence)=>{
      expect(op.settlementTarget).toEqual(nulls);operation.state='APPLIED';operation.phase='CONFIRMED';operation.evidence=evidence;
    }),
    async next(){return operation.state==='UNKNOWN'?structuredClone(operation):null},
  };
  const service=createNativeHandoffService({repository:repository as never,client:()=>remote as never,attendanceService,
    transact:async(org,work)=>{expect(org).toBe(scope.organizationId);busy=true;try{return await work({} as never)}finally{busy=false}}});
  return {operation,remote,catalog,canonical,repository,attendanceService,dispatch:()=>service.dispatch(item as never),
    reconcile:()=>service.reconcileOnce(scope.organizationId)};
}
it('abre uma única vez, valida e pausa sem atribuição, inclusive na duplicata',async()=>{
  const f=fixture();
  expect((await f.dispatch()).kind).toBe('SENT');
  expect((await f.dispatch()).kind).toBe('SENT');
  expect(f.remote.handoffFlowConversation).toHaveBeenCalledExactlyOnceWith(scope.accountId,900100);
  expect(f.remote.attendanceConversation).toHaveBeenCalledTimes(2);
  expect(f.remote.assignAttendanceConversation).not.toHaveBeenCalled();
  expect(f.remote.handoffIntakeConversation).not.toHaveBeenCalled();
  expect(f.attendanceService.validateTarget).not.toHaveBeenCalled();
  expect(f.repository.stage.mock.calls.map(c=>c[2])).toEqual(['OPEN_DISPATCHED']);
  expect(f.repository.confirm).toHaveBeenCalledOnce();
});
it.each(['sem membros','membros desconhecidos','saudação','atribuição automática','outro robô','conta alheia',
  'caixa alheia','revisão alterada','já aberta','equipe anterior','agente anterior','rota de diretório','intake','snapshot misto'])(
  'não abre em caso de %s',async reason=>{
  const f=fixture();
  if(reason==='sem membros')f.catalog.agents[0].inboxMember=false;
  if(reason==='membros desconhecidos')f.catalog.capabilities.inboxMembership='UNSUPPORTED';
  if(reason==='saudação')f.catalog.inboxPolicy.greetingEnabled=true;
  if(reason==='atribuição automática')f.catalog.inboxPolicy.autoAssignmentEnabled=true;
  if(reason==='outro robô')f.catalog.remoteBot={id:88};
  if(reason==='conta alheia')f.canonical.account_id++;
  if(reason==='caixa alheia')f.canonical.inbox_id++;
  if(reason==='revisão alterada')f.catalog.credentialRevision++;
  if(reason==='já aberta')f.canonical.status='open';
  if(reason==='equipe anterior')f.canonical.meta.team={id:88};
  if(reason==='agente anterior')f.canonical.meta.assignee={id:88};
  if(reason==='rota de diretório')f.operation.snapshot.routeTeamId=88;
  if(reason==='intake')f.operation.snapshot.intakeRequest={};
  if(reason==='snapshot misto')f.operation.snapshot.target={teamId:null,agentId:88};
  expect((await f.dispatch()).kind).toBe('FAILED');
  expect(f.operation.state).toBe('ACTION_REQUIRED');
  expect(f.remote.handoffFlowConversation).not.toHaveBeenCalled();
  expect(f.remote.assignAttendanceConversation).not.toHaveBeenCalled();
  expect(f.repository.confirm).not.toHaveBeenCalled();
});
it.each(['equipe','agente','bot','outra caixa','outro protocolo','pendente','resolvida','sem membro','política alterada'])(
  'não confirma abertura divergente em caso de %s e só relê',async reason=>{
  const f=fixture();
  f.remote.handoffFlowConversation.mockImplementationOnce(async()=>{
    f.canonical.status='open';
    if(reason==='equipe')f.canonical.meta.team={id:23};
    if(reason==='agente')f.canonical.meta.assignee={id:24,type:'user'};
    if(reason==='bot')f.canonical.meta.assignee_type='AgentBot';
    if(reason==='outra caixa')f.canonical.inbox_id++;
    if(reason==='outro protocolo')f.canonical.id++;
    if(reason==='pendente')f.canonical.status='pending';
    if(reason==='resolvida')f.canonical.status='resolved';
    if(reason==='sem membro')f.catalog.agents=[];
    if(reason==='política alterada')f.catalog.inboxPolicy.autoAssignmentEnabled=true;
  });
  await expect(f.dispatch()).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
  expect((await f.reconcile()).state).toBe('UNKNOWN');
  expect(f.remote.handoffFlowConversation).toHaveBeenCalledOnce();
  expect(f.remote.assignAttendanceConversation).not.toHaveBeenCalled();
  expect(f.repository.confirm).not.toHaveBeenCalled();
});
it('recupera resposta perdida apenas por leitura, sem novo POST',async()=>{
  const f=fixture();
  f.remote.handoffFlowConversation.mockImplementationOnce(async()=>{f.canonical.status='open';throw Error('interrupção sintética')});
  await expect(f.dispatch()).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
  expect((await f.reconcile()).state).toBe('APPLIED');
  expect(f.operation.evidence).toBe('CANONICAL_RECONCILIATION');
  expect(f.remote.handoffFlowConversation).toHaveBeenCalledOnce();
  expect(f.remote.assignAttendanceConversation).not.toHaveBeenCalled();
  expect(f.repository.confirm).toHaveBeenCalledOnce();
});
