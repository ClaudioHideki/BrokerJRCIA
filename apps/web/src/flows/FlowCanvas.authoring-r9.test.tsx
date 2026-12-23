// @vitest-environment jsdom
import {render,screen,fireEvent,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {useState} from 'react';
import {AutomationGraphV1Schema,validateAutomationGraph,AUTOMATION_NODE_CATALOG_V1 as catalog,type FlowGraph} from '@jrc/contracts';
import {references} from '../automations/ligo-palette.js';
import {FlowCanvas} from './FlowCanvas.js';
const entry={id:'root',type:'start',data:{},label:'Entrada',position:{x:0,y:0}};
const message={id:'message',type:'message',data:{text:'Consultar {{pedido}}'},label:'Consulta',position:{x:300,y:0}};
const graph={nodes:[entry,message],edges:[{id:'first',source:'root',port:'next',target:'message'}]};
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
function mount(initial:FlowGraph=graph,editable=true){
 let last=initial;
 function Editor(){
  const [model,change]=useState(initial);
  return <FlowCanvas catalog={catalog} graph={model} editable={editable} onChange={next=>{last=next;change(next)}}/>;
 }
 render(<Editor/>);
 const library=within(screen.getByRole('region',{name:'Biblioteca de blocos'}));
 const insert=(name:string)=>{fireEvent.change(library.getByLabelText('Buscar bloco'),{target:{value:name}});fireEvent.click(library.getByRole('button',{name}))};
 return {current:()=>last,insert,library};
}
it('keeps a copied block independent and disconnected, including interpolations',()=>{
 const {current}=mount();
 click('Configurar Consulta');click('Duplicar bloco selecionado');
 expect(current().nodes.at(-1)?.data.text).toBe('Consultar {{pedido}}');
 const copy=current().nodes.at(-1)!;
 expect(Math.abs(copy.position.x-message.position.x)>=230||Math.abs(copy.position.y-message.position.y)>=150).toBe(true);
 fill('Nome do bloco','Atendimento');fill('Mensagem','Acompanhar {{protocolo}}');
 expect(current().nodes.at(-1)).toMatchObject({label:'Atendimento',data:{text:'Acompanhar {{protocolo}}'}});
 expect(current().edges).toEqual(graph.edges);
 expect(current().nodes.slice(0,-1)).toEqual(graph.nodes);
});
it('selects a different function, retaining compatible values, original incoming edges and undo',()=>{
 const {current}=mount();
 click('Configurar Consulta');click('Trocar função do bloco');
 fill('Nova função','JRC-004');click('Aplicar nova função');
 expect(current().nodes[1]).toMatchObject({id:'message',type:'input',label:'Consulta',data:{text:message.data.text}});
 expect(current().edges).toEqual(graph.edges);
 click('Desfazer');expect(current()).toEqual(graph);
});
it('keeps ambiguous routes pending until remapped and can reset the same type',()=>{
 const {current}=mount({nodes:[entry,message,{...message,id:'other',label:'Fim'}],edges:[...graph.edges,{id:'e',source:'message',target:'other',port:'next'}]});
 click('Configurar Consulta');click('Trocar função do bloco');fill('Nova função','JRC-034');click('Aplicar nova função');
 expect(current().edges[1]?.port).toMatch(/^review-/);
 fill('Associar à saída','yes');expect(current().edges[1]).toMatchObject({port:'yes',target:'other'});
 click('Trocar função do bloco');fill('Nova função','JRC-001');fireEvent.click(screen.getByLabelText('Usar campos vazios'));click('Aplicar nova função');
 expect(current().nodes[1]?.data.text).toBe('');
});
it('creates and reopens editable voice settings, per-digit links and safe drafts',()=>{
 const {current,insert}=mount();click('URA');insert('Menu - TTS');
 fill('Texto falado','Escolha {{opcao}}');click('Adicionar tecla');fill('Tecla 1','2');fill('Descrição 1','Vendas');
 fill('Destino Tecla 2 · Vendas','message');
 const n=current().nodes.at(-1)!;expect(n.type).toBe('unsupported');
 expect(current().edges.at(-1)).toMatchObject({source:n.id,target:'message'});
 expect(AutomationGraphV1Schema.safeParse(current()).success).toBe(true);
 expect(validateAutomationGraph(current()).length).toBeGreaterThan(0);
 click('Configurar Consulta');click('Configurar Menu - TTS');
 expect(screen.getByLabelText('Texto falado')).toHaveValue('Escolha {{opcao}}');
 expect(screen.getByLabelText('Destino Tecla 2 · Vendas')).toHaveValue('message');
 click('Trocar função do bloco');fill('Nova função','JRC-110');click('Aplicar nova função');
 expect(screen.getByLabelText('Destino Tecla 2 · Vendas')).toHaveValue('message');
 click('Remover tecla 1');expect(current().edges.at(-1)?.port).toMatch(/^review-/);
});
it('keeps advanced rules isolated and supports changing their outputs',()=>{
 const {current,insert}=mount();insert('Regra avançada');
 expect(current().nodes.at(-1)?.data.reviewProgram).toBeTruthy();
 fill('Destino Próximo','message');expect(current().edges.at(-1)?.port).toBe('next');
 expect(validateAutomationGraph(current()).length).toBeGreaterThan(0);
});
it('keeps configuration in the draft, exposes link controls and prevents dispatch',()=>{
 const {current,insert}=mount();insert('Buscar produto');
 const n=current().nodes.at(-1)!;
 expect(n.data).toMatchObject({trial:{op:'blocked'},blockDraftV1:{id:'JRC-043'}});
 fill('Destino Sucesso','message');
 expect(current().edges.at(-1)).toMatchObject({source:n.id,target:'message',port:'success'});
 expect(AutomationGraphV1Schema.safeParse(current()).success).toBe(true);
 expect(validateAutomationGraph(current()).length).toBeGreaterThan(0);
});
it('adds each voice design independently as a blocked draft with no active provider',()=>{
 const save=vi.fn();
 const {container}=render(<FlowCanvas catalog={catalog} graph={graph} editable onChange={save}/>);
 click('URA');
 click('Abrir categorias');
 for(const [id,area,,label] of references){
  if(area!=='URA')continue;
  const button=container.querySelector<HTMLButtonElement>('[data-block-id="'+id+'"]')!;
  expect(button,id).toBeEnabled();fireEvent.click(button);
  const result=save.mock.lastCall![0] as FlowGraph;
  expect(result.nodes.at(-1),id).toMatchObject({type:'unsupported',label,data:{voiceV1:{id,values:{},keys:[]},trial:{op:'blocked'}}});
  expect(AutomationGraphV1Schema.safeParse(result).success,id).toBe(true);
  expect(validateAutomationGraph(result).length,id).toBeGreaterThan(0);
 }
 expect(save).toHaveBeenCalledTimes(60);
});
it('adapts an imported form in one edit and preserves answers, continuation and undo',()=>{
 const data={sourceType:'Form',trial:{op:'blocked'},reviewFixture:{kind:'fields',fields:[
  {prompt:'Qual pedido?',variable:'pedido',format:'text'},{prompt:'Qual contato?',variable:'nome',format:'text'}
 ]}};
 const imported={nodes:[entry,{...message,type:'unsupported',data},{...message,id:'fim',label:'Final'}],
  edges:[...graph.edges,{source:'message',port:'next',target:'fim',id:'e'}]};
 const {current}=mount(imported);
 click('Configurar Consulta');expect(screen.queryByLabelText('Adaptar bloco importado')).toBeNull();
 click('Configurar ou trocar função');click('Aplicar nova função');
 const inputs=current().nodes.filter(n=>n.type==='input');
 expect(inputs.map(n=>n.data.variable)).toEqual(['pedido','nome']);
 expect(current().edges).toContainEqual(expect.objectContaining({source:inputs[1]!.id,port:'next',target:'fim'}));
 click('Desfazer');expect(current()).toEqual(imported);
});
it('preserves all imported criteria but requires explicit destination choices',()=>{
 const data={sourceType:'Conditional',trial:{op:'blocked'},reviewFixture:{kind:'decision',
   cases:[['etapa','==','a','x'],['opcao','!=','b','y']],otherwise:'z'}};
 const {current}=mount({nodes:[entry,{...message,type:'unsupported',data}],edges:graph.edges});
 click('Configurar Consulta');click('Configurar ou trocar função');
 expect(screen.getByLabelText('Nova função')).toHaveValue('native-review-branches');
 click('Aplicar nova função');
 expect(current().nodes[1]?.data.reviewBranches).toMatchObject({cases:[['etapa','==','a','regra-1'],['opcao','!=','b','regra-2']]});
 expect(current().edges).toEqual(graph.edges);
});
it('refuses a new node and type changes in read-only mode',()=>{
 const {current,insert}=mount(graph,false);
 click('Configurar Consulta');insert('Buscar produto');
 expect(screen.queryByRole('button',{name:'Aplicar nova função'})).toBeNull();
 expect(current()).toEqual(graph);
});
