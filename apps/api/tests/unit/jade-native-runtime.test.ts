import {randomUUID} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {readJadeConfig,jadeAction,assertJadeScope} from '../../src/modules/automations/jade-native-runtime.js';
import {createJadePackage} from '../../src/modules/automations/jade-native-package.js';
import type {SubflowSnapshot} from '../../src/modules/automations/subflow-dependencies.js';
const org=randomUUID(),channelId=randomUUID(),automationId=randomUUID(),integrationId=randomUUID();
const policy={organizationId:org,channelId,automationId,integrationId,version:1,accountId:1,inboxId:7,destinationRevision:3,
 publicOrigin:'https://example.org',profiles:{}};
const env={JADE_NATIVE_CONFIG_JSON:JSON.stringify(policy),JADE_IDENTITY_KEY:'x'.repeat(48)};
const identity={verified:true as const,customerRef:'opaque'};
const scope={organizationId:org,channelId,conversationId:randomUUID(),cycleId:randomUUID(),executionId:randomUUID(),waitId:randomUUID(),sender:'',purpose:'BILLING' as const};
describe('Jade runtime boundaries',()=>{
 it('never enables a draft implicitly or accepts credentials in the public origin',()=>{
  expect(readJadeConfig({})).toBeNull();
  expect(readJadeConfig({...env,JADE_IDENTITY_KEY:''})).toBeNull();
  expect(readJadeConfig({...env,JADE_NATIVE_CONFIG_JSON:JSON.stringify({...policy,publicOrigin:'https://u:p@example.org'})})).toBeNull();
  expect(readJadeConfig(env)?.automationId).toBe(automationId);
 });
 it('rejects a simulation or a different tenant, version or channel on activation',()=>{
  const versions=createJadePackage().flows.map((flow,i)=>({graph:flow.graph,automationId:i===0?automationId:randomUUID(),version:1}));
  const snapshot={root:versions[0],versions} as SubflowSnapshot;
  for(const [tenant,version,id] of [[org,1,channelId],[randomUUID(),1,channelId],[org,2,channelId],[org,1,randomUUID()]] as const)
   expect(()=>assertJadeScope(tenant,snapshot,version,id,env)).toThrow();
 });
 it('checks every destination and the same native voice scope before binding',()=>{
  const versions=createJadePackage().flows.map((flow,i)=>({graph:flow.graph,automationId:i===0?automationId:randomUUID(),version:1}));
  const snapshot={root:versions[0],versions} as SubflowSnapshot;
  const profiles=Object.fromEntries(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
   'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET'].map(key=>[key,
   {credentialId:randomUUID(),credentialRevision:1,url:'https://erp.example.test/'+key}]));
  const teams:Record<string,number>={team_billing:12,team_support:18,team_sales:29};
  for(const node of versions.flatMap(flow=>flow.graph.nodes)){
   if(node.type==='handoff')Object.assign(node.data,{destination:{integrationId,accountId:1,inboxId:7,destinationRevision:3,credentialRevision:1},target:{agentId:null,teamId:teams[node.id]}});
   if(node.type==='ai-generate')node.data.knowledge={automationId};
  }
  const scoped={...env,JADE_NATIVE_CONFIG_JSON:JSON.stringify({...policy,profiles,teams,documentOrigin:'https://documents.example.test'})};
  expect(()=>assertJadeScope(org,snapshot,1,channelId,scoped)).toThrow();
  const voice={organizationId:org,channelId,automationId,version:1,credentialId:randomUUID(),credentialRevision:1,
    inputNodes:['clarify','continue','menu','support_detail','sales_detail'],replyNodes:['answer'],maxMonthlyCalls:10};
  const legacy=structuredClone(snapshot);
  const graph=legacy.root.graph;
  graph.nodes=graph.nodes.filter(n=>!n.id.startsWith('help')&&!n.id.startsWith('ask_'));
  graph.edges=graph.edges.filter(e=>graph.nodes.some(n=>n.id===e.source));
  graph.edges.find(e=>e.source==='by_sector'&&e.port==='yes')!.target='support_flow';
  expect(()=>assertJadeScope(org,legacy,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify(voice)})).not.toThrow();
  expect(()=>assertJadeScope(org,snapshot,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify(voice)})).toThrow();
  voice.inputNodes.push('help_question');
  expect(()=>assertJadeScope(org,snapshot,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify(voice)})).toThrow();
  voice.replyNodes.push('help_question');
  expect(()=>assertJadeScope(org,snapshot,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify(voice)})).toThrow();
  voice.replyNodes.push('menu','clarify','continue','sales_detail','support_detail');
  expect(()=>assertJadeScope(org,snapshot,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify(voice)})).not.toThrow();
  expect(()=>assertJadeScope(org,snapshot,1,channelId,{...scoped,JADE_VOICE_SCOPE_JSON:JSON.stringify({...voice,version:2})})).toThrow();
 });
 it('uses the original symptom for KSYS duplicate detection and keeps the Help conversation in the description',async()=>{
   const run=vi.fn().mockResolvedValueOnce({kind:'SUCCESS',customerRef:'opaque',duplicate:false})
     .mockResolvedValueOnce({kind:'CONFIRMED',reference:'123'});
   const subject='Meu ramal não faz ligações';
   const description=subject+'\nHelp perguntou — Isso acontece em um ramal ou em vários?\nCliente respondeu — Todos.';
   const base={scope:{...scope,purpose:'SUPPORT' as const},identity,subject:description,run,driver:'CORE_V1' as const};
   await jadeAction({...base,step:'CHECK_TICKET'});
   await jadeAction({...base,step:'CREATE_TICKET',confirmationId:randomUUID()});
   expect(run.mock.calls[0]?.[2]).toMatchObject({kind:'KSYS_CHECK_TICKET_DUPLICATE',subject});
   expect(run.mock.calls[1]?.[2]).toMatchObject({kind:'KSYS_CREATE_TICKET',subject,description});
 });
 it('does not offer an ambiguous invoice or issue it without a corresponding confirmation',async()=>{
   const run=vi.fn().mockResolvedValue({kind:'SUCCESS',customerRef:'opaque',chargeRefs:['a','b']});
   expect((await jadeAction({scope,identity,step:'CHECK_BILLING',subject:'boleto',run})).outcome).toBe('client_error');
   run.mockClear();
   expect((await jadeAction({scope,identity,step:'SECOND_COPY',subject:'boleto',run})).outcome).toBe('client_error');
   expect(run).not.toHaveBeenCalled();
 });
 it('keeps the original report while sending a single-line ticket subject',async()=>{
   const run=vi.fn().mockResolvedValue({kind:'CONFIRMED',reference:'123'});
   const text='Ramal sem sinal\r\n  desde cedo';
   await jadeAction({scope:{...scope,purpose:'SUPPORT'},identity,step:'CREATE_TICKET',subject:text,confirmationId:randomUUID(),run});
   expect(run.mock.calls[0]?.[2]).toMatchObject({subject:'Ramal sem sinal desde cedo',description:text});
 });
 it('relies on the direct driver ownership check once and keeps the separate lookup for normalized profiles',async()=>{
   const run=vi.fn().mockResolvedValue({kind:'SUCCESS',customerRef:'opaque',duplicate:false,chargeRefs:['open']});
   for(const support of [true,false]){
     const args:Parameters<typeof jadeAction>[0]={scope:{...scope,purpose:support?'SUPPORT':'BILLING'},identity,
       step:support?'CHECK_TICKET':'CHECK_BILLING',subject:'ajuda',run};
     const check=support?'KSYS_CHECK_TICKET_DUPLICATE':'BTV_GET_CLIENT_CONTEXT';
     run.mockClear();
     expect((await jadeAction({...args,driver:'CORE_V1'})).outcome).toBe('success');
     expect(run.mock.calls.map(c=>c[2].kind)).toEqual([check]);
     run.mockClear();
     expect((await jadeAction(args)).outcome).toBe('success');
     expect(run.mock.calls.map(c=>c[2].kind)).toEqual([support?'KSYS_FIND_CLIENT':'BTV_FIND_CLIENT',check]);
   }
 });
 it('never reports an uncertain ticket as opened or calls the supplier twice',async()=>{
   const run=vi.fn().mockResolvedValue({kind:'UNKNOWN'});
   const result=await jadeAction({scope:{...scope,purpose:'SUPPORT'},identity,step:'CREATE_TICKET',subject:'sem sinal',confirmationId:randomUUID(),run});
   expect(result.outcome).toBe('unknown');
   expect(run).toHaveBeenCalledOnce();
 });
 it('does not confuse an existing ticket with a negative duplicate result',async()=>{
   const run=vi.fn().mockResolvedValue({kind:'SUCCESS',customerRef:'opaque',duplicate:true});
   expect((await jadeAction({scope:{...scope,purpose:'SUPPORT'},identity,step:'CHECK_TICKET',subject:'sem sinal',run})).outcome).toBe('client_error');
 });
});
