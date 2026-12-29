import {expect,it} from 'vitest';
import {AiNodeConfigSchema,validateAiOutput,validateAutomationGraph,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {blankBlockDraft,readBlockDraft} from './block-draft.js';
import {planLocalDraft} from './local-draft-activation.js';

const block=(id:string,type:string,data:FlowNode['data']={}):FlowNode=>({id,type,label:id,position:{x:0,y:0},data});
const link=(source:string,port:string,target:string)=>({id:source+'-'+port,source,port,target});
function example(id='JRC-003'):FlowGraph{
 const data=blankBlockDraft(id),draft=readBlockDraft(data)!;
 const graph={
  nodes:[block('start','start'),block('draft','unsupported',data),block('ok','message',{text:'OK'}),
   block('bad','message',{text:'Falha'}),block('end','end')],
  edges:[link('start','next','draft'),link('draft','success','ok'),link('draft','error','bad'),
   link('ok','next','end'),link('bad','next','end')],
 };
 if(id==='JRC-003'){
  draft.values={question:'Qual é o assunto?',policy:'Use o setor pelo assunto.',variable:'setor'};
  draft.groups.intents=[
   {id:'finance',values:{name:'Financeiro',examples:'Fatura\nCobrança'}},
   {id:'help',values:{name:'Suporte',examples:'Falha no acesso'}},
  ];
  graph.edges.push(link('draft','draft-help','end'));
 }else draft.values={model:'modelo-lab',prompt:'Use duas frases.',body:'{{message}}',context:'Pedido {{pedido}}',variable:'resposta'};
 return graph;
}
const plan=(graph:FlowGraph)=>planLocalDraft(graph,'draft','ai');

async function prepare(graph:FlowGraph){
 const original=structuredClone(graph);
 const result=plan(graph);
 expect(result?.next,result?.warnings.join(' ')).toBeTruthy();
 expect(graph).toEqual(original);
 const next=result!.next!;
 expect(next.nodes[1]).toMatchObject({id:'draft',label:'draft',position:{x:0,y:0}});
 expect(next.edges[0]).toEqual(graph.edges[0]);
 const ai=next.nodes.find(n=>n.type.startsWith('ai-'))!;
 expect(ai.data.credentialId).toBe('');
 expect(ai.data).not.toHaveProperty('credentialRevision');
 expect(validateAutomationGraph(next).map(d=>d.field)).toContain('data.credentialId');
 // Only the test graph gets a synthetic catalog selection. No provider is loaded.
 Object.assign(ai.data,{credentialId:'00000000-0000-4000-8000-000000000001',credentialRevision:1,model:ai.data.model||'modelo-lab'});
 expect(validateAutomationGraph(next)).toEqual([]);
 const config=AiNodeConfigSchema.parse(ai.data);
 const path='../../../api/src/modules/automations/engine.ts';
 const {executeAutomation}=await import(/* @vite-ignore */ path);
 const root={automationId:'lab',version:1,runtimeStateVersion:2,graph:next};
 const now=new Date('2030-01-01T00:00:00Z');
 const resolve=async()=>{throw Error('NO_EXTERNAL_CALL')};
 const start=await executeAutomation(root,{eventType:'MESSAGE',text:'Olá',now},resolve);
 const reply=(state:{waiting:{waitId:string}},text:string)=>executeAutomation(root,
  {eventType:'MESSAGE',text,now,inputWait:{waitId:state.waiting.waitId,admittedAt:now.getTime()}},resolve,state);
 const pending=config.operation==='classify'?await reply(start.state,'Preciso de ajuda'):start;
 expect(pending.effects).toMatchObject([{kind:'IO_AI',nodeId:ai.id}]);
 const resume=(output:string,outcome='success')=>executeAutomation(root,{eventType:'RESUME',text:'',now,
  payload:{outcome,output:outcome==='success'?validateAiOutput(config,output):null}},resolve,structuredClone(pending.state));
 return {next,start,config,resume,reply};
}
it('binds intent names and examples to their own exits after reordering',async()=>{
 const graph=example();
 readBlockDraft(graph.nodes[1]!.data)!.groups.intents!.reverse();
 const {start,config,resume}=await prepare(graph);
 expect(start.effects).toMatchObject([{kind:'SEND_TEXT',payload:{text:'Qual é o assunto?'}}]);
 expect(config).toMatchObject({operation:'classify',categories:['Suporte','Financeiro','Dúvida']});
 for(const part of ['Use o setor pelo assunto.','Fatura','Falha no acesso','{{'])expect(config.content).toContain(part);
 const finance=await resume('Financeiro');
 expect(finance.effects).toMatchObject([{payload:{text:'OK'}}]);
 expect(finance.state.variables.setor).toBe('Financeiro');
 const help=await resume('Suporte');
 expect(help.effects).toEqual([]);
 expect(help.state.variables.setor).toBe('Suporte');
 expect(()=>validateAiOutput(config,'Outro')).toThrow();
});
it('asks for clarification on ambiguity and waits for an explicit choice without a second AI call',async()=>{
 const {resume,reply}=await prepare(example());
 const pending=await resume('Dúvida');
 expect(pending.status).toBe('WAITING');
 expect(pending.state.variables.setor).toBeUndefined();
 expect(pending.effects).toMatchObject([{kind:'SEND_TEXT',payload:{text:expect.stringContaining('2 - Suporte')}}]);
 const answer=await reply(pending.state,'2');
 expect(answer.effects).toEqual([]);
 expect(answer.state.variables.setor).toBe('Suporte');
 expect(answer.status).toBe('COMPLETED');
});
it('keeps the requested model, prompt, context, body and output in the bounded text generator',async()=>{
 const {config,resume}=await prepare(example('JRC-015'));
 expect(config).toMatchObject({operation:'generate',model:'modelo-lab',target:'resposta'});
 for(const part of ['Use duas frases.','Pedido {{pedido}}','{{message}}'])expect(config.content).toContain(part);
 const answer=await resume('Duas frases. Sem ferramentas.');
 expect(answer.state.variables.resposta).toBe('Duas frases. Sem ferramentas.');
 expect(answer.effects).toMatchObject([{payload:{text:'OK'}}]);
});
it.each(['JRC-003','JRC-015'])('routes failures without automatically retrying uncertain AI operations in %s',async id=>{
 const {resume}=await prepare(example(id));
 for(const outcome of ['error','timeout']){
  expect((await resume('',outcome)).effects).toMatchObject([{payload:{text:'Falha'}}]);
 }
 const uncertain=await resume('','unknown');
 expect(uncertain.effects).toEqual([]);
 expect(uncertain.status).toBe('COMPLETED');
});
it('requires an explicit AI plan and blocks unsupported thresholds, ambiguous routes, extra fields and model references',()=>{
 const ordinary=example();
 expect(planLocalDraft(ordinary,'draft')).toBeNull();
 expect(plan(example('JRC-019'))).toBeNull();
 const threshold=example(),extra=example('JRC-015'),stale=example(),ambiguous=example(),duplicate=example(),dynamic=example('JRC-015');
 threshold.nodes[1]!.data.draftOptionsV1={id:'JRC-003',values:{confidence:'0.75'},groups:{}};
 readBlockDraft(extra.nodes[1]!.data)!.groups.inputs=[{id:'x',values:{key:'cor',value:'azul'}}];
 stale.edges.push(link('draft','draft-missing','end'));
 readBlockDraft(ambiguous.nodes[1]!.data)!.groups.intents![1]!.values.name='Dúvida';
 duplicate.edges.push(link('draft','draft-finance','end'));
 readBlockDraft(dynamic.nodes[1]!.data)!.values.model='{{modelo}}';
 for(const graph of [threshold,extra,stale,ambiguous,duplicate,dynamic]){
  const result=plan(graph);
  expect(result?.next).toBeNull();
  expect(result?.warnings.length).toBeGreaterThan(0);
 }
});
