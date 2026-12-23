import {expect,it} from 'vitest';
import {getNodeDefinition,validateAutomationGraph,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {blankBlockDraft,type DraftConfig} from './block-draft.js';
import {planLocalDraft} from './local-draft-activation.js';

const node=(id:string,type:string,data:FlowNode['data']={}):FlowNode=>({id,type,label:id,data,position:{x:0,y:0}});
const edge=(source:string,target:string,port='next')=>({id:source+'-'+port,source,target,port});
const row=(id:string,values:Record<string,string>)=>({id,values});
function draft(id:string,values:DraftConfig['values'],groups:DraftConfig['groups']={}):FlowGraph{
 const config={...blankBlockDraft(id),blockDraftV1:{id,values:{variable:'resposta',...values},groups}};
 return {
  nodes:[node('start','start'),node('a','unsupported',config),node('ok','message',{text:'OK'}),node('bad','message',{text:'Erro'}),node('end','end')],
  edges:[edge('start','a'),edge('a','ok','success'),edge('a','bad','error'),edge('ok','end'),edge('bad','end')],
 };
}
const survey=(scale:string)=>draft('JRC-006',{survey:'Qualidade',question:'Avalie o serviço',scale});
const plan=(g:FlowGraph)=>planLocalDraft(g,'a')!;
function ready(g:FlowGraph){
 const before=structuredClone(g);
 const next=plan(g).next!;
 expect(g).toEqual(before);
 expect(next,plan(g).warnings.join(' ')).toBeTruthy();
 expect(validateAutomationGraph(next)).toEqual([]);
 for(const n of next.nodes){
  const def=getNodeDefinition(n.type,1);
  expect(def?.runtimeSupported).toBe(true);
  expect(def?.schema.safeParse(n.data).success).toBe(true);
 }
 expect(next.edges.find(e=>e.source==='start')).toEqual(g.edges[0]);
 expect(next.nodes.find(n=>n.id==='a')).toMatchObject({position:{x:0,y:0},label:'a'});
 return next;
}

// Import the canonical runtime only from the test runner. No HTTP service, queue or database.
async function play(graph:FlowGraph,...answers:string[]){
 const path='../../../api/src/modules/automations/engine.ts';
 const {executeAutomation}=await import(/* @vite-ignore */ path);
 const resolve=async()=>{throw Error('NO_EXTERNAL_ACTIONS')};
 let prior: {waiting?:{waitId?:string}}|undefined, result;
 for(const text of ['Olá',...answers]){
  const now=new Date('2030-01-01T00:00:00Z'), waitId:string|undefined=prior?.waiting?.waitId;
  result=await executeAutomation({automationId:'synthetic',version:1,runtimeStateVersion:2,graph},
     {text,now,eventType:'MESSAGE',...(waitId?{inputWait:{waitId,admittedAt:now.getTime()}}:{})},resolve,prior);
  prior=result.state;
 }
 return result;
}
it('keeps every 0–10 score including zero and refuses scores outside the range without saving them as answers',async()=>{
 const g=ready(survey('0 a 10'));
 for(let score=0;score<=10;score++){
  const result=await play(g,String(score));
  expect(result.state.variables.resposta).toBe(String(score));
  expect(result.effects.at(-1)?.payload.text).toBe('OK');
 }
 for(const invalid of ['11','-1','01','x']){
  const bad=await play(g,invalid);
  expect(bad.effects.at(-1)?.payload.text).toBe('Erro');
  expect(bad.state.variables.resposta).toBeUndefined();
 }
});
it('supports numeric ratings, labelled yes/no and free answers using only native waits',async()=>{
 for(const [scale,answer,expected] of [['1 a 5','5','5'],['Sim ou não','1','Sim'],['Sim ou não','2','Não'],['Texto livre','Muito bom','Muito bom']] as const){
  const g=ready(survey(scale));
  const ok=await play(g,answer);
  expect(ok.state.variables.resposta).toBe(expected);
  expect(ok.effects.at(-1)?.payload.text).toBe('OK');
  const bad=await play(g,'','','');
  expect(bad.effects.at(-1)?.payload.text).toBe('Erro');
 }
});
it('captures RD questions with typed validation, keeps the local answer and never includes lead mapping data',async()=>{
 const g=draft('JRC-062',{prompt:'Informe {nome}',format:'email',remote:'remoteOnly'},{inputs:[row('a1',{key:'setor',value:'omitted'})]});
 const n=ready(g), outputs=JSON.stringify(n);
 expect(outputs).not.toMatch(/omitted|remoteOnly|blockDraftV1/);
 expect(plan(g).warnings.join(' ')).toContain('RD Station');
 expect(n.nodes.find(item=>item.id==='a')!.data.text).toBe('Informe {{nome}}');
 expect((await play(n,'lab@example.invalid')).state.variables.resposta).toBe('lab@example.invalid');
 expect((await play(n,'x','x','x')).effects.at(-1)?.payload.text).toBe('Erro');
 for(const format of ['text','cpf','cnpj','phone']){
  const graph=ready(draft('JRC-062',{prompt:'Identificação',format}));
  expect(graph.nodes.find(item=>item.id==='a')!.data.inputType).toBe(format);
 }
});
it('converts cards explicitly to a numbered text menu without carrying image references or swapping routes',async()=>{
 const g=draft('JRC-005',{header:'Escolha'},{cards:[
   row('first',{title:'Meus pedidos',body:'Opção A',media:'image-ref',action:'Abrir'}),row('second',{title:'Suporte'}),
 ]});
 g.edges.push(edge('a','end','draft-second'));
 const result=plan(g);
 expect(result.label).toMatch(/text/i);
 expect(result.warnings.join(' ')).toMatch(/imagem|mídia/i);
 const n=ready(g);
 expect(JSON.stringify(n)).not.toContain('image-ref');
 expect((await play(n,'1')).effects.at(-1)?.payload.text).toBe('OK');
 const second=await play(n,'2');
 expect(second.state.variables.resposta).toBe('2');
 expect(second.effects).toHaveLength(0);
 expect((await play(n,'5','5','5')).effects.at(-1)?.payload.text).toBe('Erro');
});
it('preserves configured button values separately from their labels and allows explicit targets without a generic success',async()=>{
 const g=draft('JRC-008',{title:'Escolha',description:'Uma opção'},{buttons:[
   row('x',{name:'Acompanhar',value:'pedido'}),row('y',{name:'Assinar',value:'vendas'}),
 ]});
 g.edges=g.edges.filter(e=>e.port!=='success');
 g.edges.push(edge('a','end','draft-x'),edge('a','ok','draft-y'));
 const n=ready(g);
 const first=await play(n,'1'),last=await play(n,'2');
 expect(first.state.variables.resposta).toBe('pedido');
 expect(first.effects).toHaveLength(0);
 expect(last.state.variables.resposta).toBe('vendas');
 expect(last.effects.at(-1)?.payload.text).toBe('OK');
});
it('blocks partial or ambiguous routes, bad variables, unsupported mapping and malformed fields',()=>{
 expect(planLocalDraft(draft('JRC-063',{}),'a')).toBeNull();
 expect(planLocalDraft(survey('1 a 5'),'start')).toBeNull();
 const duplicate=survey('1 a 5'),missing=survey('0 a 10'),stale=survey('Texto livre');
 duplicate.edges.push({...edge('a','end','success'),id:'different'});
 missing.edges=missing.edges.filter(e=>e.port!=='error');
 stale.edges.push(edge('a','end','review-1'));
 const conflict=draft('JRC-005',{header:'Menu'},{cards:[row('x',{title:'A'}),row('y',{title:'B'})]});
 conflict.edges.push(edge('a','end','draft-x'),edge('a','end','draft-y'));
 const full=survey('0 a 10');
 full.nodes.push(...Array.from({length:145},(_,i)=>node('note-'+i,'annotation',{text:'Visual'})));
 for(const g of [duplicate,missing,stale,conflict,full,survey(''),survey('unknown'),draft('JRC-062',{prompt:'E-mail'}),
    draft('JRC-062',{prompt:'{{token}}',format:'email'}),draft('JRC-062',{prompt:'Texto',format:'text',variable:'message'}),
    draft('JRC-005',{header:'Menu'},{cards:[row('x',{title:'A'}),row('y',{title:'A'})]}),
    draft('JRC-008',{title:'Menu'},{buttons:[row('x',{name:'A',value:'valor'}),row('y',{name:'B'})]}),
    draft('JRC-006',{scale:'Texto livre',question:'Resposta'},{outputs:[row('x',{path:'x',target:'y'})]})]){
  expect(plan(g)?.next).toBeNull();
  expect(plan(g)?.warnings.length).toBeGreaterThan(0);
 }
});
it('keeps unrelated drafts blocked and cannot introduce a new graph error',()=>{
 const g=survey('1 a 5');
 g.nodes.push(node('pending','unsupported',blankBlockDraft('JRC-063')));
 const next=plan(g).next!;
 expect(next.nodes.find(n=>n.id==='pending')).toEqual(g.nodes.at(-1));
 expect(validateAutomationGraph(next).every(issue=>issue.nodeId==='pending')).toBe(true);
});
