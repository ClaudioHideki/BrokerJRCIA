import {expect,it} from 'vitest';
import {validateAutomationGraph,type FlowGraph} from '@jrc/contracts';
import {readBlockDraft} from './block-draft.js';
import {connectorExample} from './connector-contract.js';
import {planLocalDraft} from './local-draft-activation.js';

function lead(attempts:string,error:string){
  const data=connectorExample('JRC-062');
  Object.assign(readBlockDraft(data)!.values,{prompt:'Informe o e-mail.',format:'email',remote:'email_campanha'});
  data.draftOptionsV1={id:'JRC-062',values:{attempts,error},groups:{}};
  const graph:FlowGraph={
    nodes:[
      {id:'a',type:'start',label:'Início',data:{},position:{x:0,y:0}},
      {id:'lead',type:'unsupported',label:'Lead',data,position:{x:310,y:0}},
      {id:'ok',type:'end',label:'OK',data:{},position:{x:620,y:0}},
      {id:'fail',type:'end',label:'Falha',data:{},position:{x:620,y:310}},
    ],
    edges:[
      {id:'first',source:'a',port:'next',target:'lead'},
      {id:'next',source:'lead',port:'success',target:'ok'},
      {id:'error',source:'lead',port:'error',target:'fail'},
    ],
  };
  return graph;
}
it('converts attempts and retry text for JRC-062 to a typed wait without sending the lead',async()=>{
  const graph=lead('2','Confira o e-mail.');
  const before=structuredClone(graph);
  const plan=planLocalDraft(graph,'lead')!;
  expect(plan.next).not.toBeNull();
  expect(graph).toEqual(before);
  expect(validateAutomationGraph(plan.next)).toEqual([]);
  expect(plan.next!.nodes[1]?.data).toMatchObject({maxAttempts:2,errorMessage:'Confira o e-mail.',inputType:'email'});
  expect(JSON.stringify(plan.next)).not.toContain('email_campanha');
  const path='../../../api/src/modules/automations/simulation.ts';
  const {simulateConversation}=await import(/* @vite-ignore */ path);
  const play=(replies:string[])=>simulateConversation(
    {automationId:'local',version:1,runtimeStateVersion:2,graph:plan.next},
    {text:'Teste',replies},async()=>{throw Error('NO_SUBFLOW')});
  const success=await play(['inválido',' teste@example.invalid ']);
  expect(success.effects.map((e:{payload:{text:string}})=>e.payload.text)).toEqual(['Informe o e-mail.','Confira o e-mail.']);
  expect(success.trace.at(-1)?.nodeId).toBe('ok');
  expect(success.state.variables.resultado).toBe('teste@example.invalid');
  const rejected=await play(['inválido','inválido']);
  expect(rejected.trace.at(-1)?.nodeId).toBe('fail');
  expect(rejected.state.variables).not.toHaveProperty('resultado');
});
it('keeps retry variables literal and takes the failure route without a retry on the final attempt',async()=>{
  const path='../../../api/src/modules/automations/simulation.ts';
  const {simulateConversation}=await import(/* @vite-ignore */ path);
  for(const attempts of [1,2]){
    const graph=planLocalDraft(lead(String(attempts),'Confira {nome}.'),'lead')!.next!;
    const result=await simulateConversation({automationId:'local',version:1,runtimeStateVersion:2,graph},
      {text:'Teste',replies:Array(attempts).fill('inválido')},async()=>{throw Error('NO_SUBFLOW')});
    expect(result.trace.at(-1)?.nodeId).toBe('fail');
    expect(result.effects.map((e:{payload:{text:string}})=>e.payload.text)).toEqual(
      attempts===1?['Informe o e-mail.']:['Informe o e-mail.','Confira {{nome}}.']);
  }
});
it('blocks invalid attempt limits, unsafe templates and unsupported options in a local capture',()=>{
  for(const attempts of ['0','1.5','101','{{limite}}'])expect(planLocalDraft(lead(attempts,'Erro'),'lead')?.next).toBeNull();
  for(const message of ['{{token}}','{malformado',' '])expect(planLocalDraft(lead('2',message),'lead')?.next).toBeNull();
  const graph=lead('2','Erro');
  graph.nodes[1]!.data.studioOptionsV1={};
  expect(planLocalDraft(graph,'lead')?.next).toBeNull();
});
