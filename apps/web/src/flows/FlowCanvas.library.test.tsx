// @vitest-environment jsdom
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { validateAutomationGraph, AUTOMATION_NODE_CATALOG_V1 as catalog, type FlowGraph, type AutomationDefinitionV1, getNodeDefinition } from '@jrc/contracts';
import { FlowCanvas } from './FlowCanvas.js';
import { references } from '../automations/ligo-palette.js';

const start: FlowGraph = {nodes:[{id:'start',type:'start',label:'Início',data:{},position:{x:80,y:80}}],edges:[]};
function mount(editable=true, full=false) {
  const change=vi.fn();
  function Editor(){
    const [graph, setGraph]=useState(start);
    const item={id:'one',organizationId:'org',name:'Biblioteca municipal',draft:{graph,revision:1}} as AutomationDefinitionV1;
    return <FlowCanvas catalog={catalog} editable={editable} graph={graph} onChange={next=>{change(next);setGraph(next)}}
      studio={full?{item,branches:[{item,depth:0}],dirty:false,close:vi.fn(),suffix:''}:undefined}/>;
  }
  render(<MemoryRouter><Editor/></MemoryRouter>);
  if(full)fireEvent.click(screen.getByRole('button',{name:'Blocos'}));
  const region=screen.getByRole('region',{name:'Biblioteca de blocos'});
  fireEvent.click(within(region).getByRole('button',{name:'Abrir categorias'}));
  const search=(value:string)=>fireEvent.change(within(region).getByLabelText('Buscar bloco'),{target:{value}});
  const block=(name:string)=>within(region).getByRole('button',{name});
  const last=()=> (change.mock.lastCall?.[0] as FlowGraph).nodes.at(-1)!;
  return {change,region,search,block,last};
}

it('oferece os 82 nomes em ordem, filtra sem acento e mantém as referências sem execução',()=>{
  const {region,search,block,change}=mount();
  const names=()=>Array.from(region.querySelectorAll('[data-block-id^="JRC-"]'),b=>b.querySelector('span')?.textContent);
  const all=references.filter(r=>r[1]==='Chatbot');
  expect(names()).toEqual(all.map(r=>r[3]));
  expect(names()).toHaveLength(82);
  expect(new Set(all.map(r=>r[2])).size).toBe(12);
  expect(region).not.toHaveTextContent(/Construtora|Samaritano|HOYA|Operadora|OIA\b/);
  fireEvent.click(block('Texto e menu'));
  expect(within(region).queryByRole('button',{name:'Texto'})).toBeNull();
  search('formulario');expect(names()).toEqual(['Formulário']);
  search('sc');expect(names()).toEqual(['Script','Buscar produtos do carrinho','Buscar produto']);
  expect(block('Buscar produto')).toBeEnabled();
  search('api');expect(names()).toEqual(['API','API v2']);
  search('xyz999');expect(region).toHaveTextContent('Nenhum bloco encontrado');
  fireEvent.keyDown(within(region).getByLabelText('Buscar bloco'),{key:'Escape'});
  expect(within(region).getByLabelText('Buscar bloco')).toHaveValue('');
  expect(change).not.toHaveBeenCalled();
});

it('edita instâncias independentes no mapa sem alterar os nomes da biblioteca',()=>{
  const {block,search,last,change}=mount(true,true);
  search('texto');fireEvent.click(block('Texto'));
  expect(last()).toMatchObject({type:'message',label:'Texto'});
  expect(change.mock.lastCall![0].edges).toEqual([expect.objectContaining({source:'start',port:'next',target:last().id})]);
  const field=screen.getByLabelText('Nome do bloco');
  fireEvent.change(field,{target:{value:'Horário da biblioteca'}});
  fireEvent.change(screen.getByLabelText('Mensagem'),{target:{value:'Aberta até as 18h'}});
  fireEvent.click(screen.getByRole('button',{name:'Blocos'}));
  search('texto');fireEvent.click(block('Texto'));
  const graph=change.mock.lastCall![0] as FlowGraph;
  expect(graph.nodes[1]).toMatchObject({label:'Horário da biblioteca',data:{text:'Aberta até as 18h'}});
  expect(last()).toMatchObject({type:'message',label:'Texto'});
  expect(last().id).not.toBe(graph.nodes[1]!.id);
  expect(last().data.text).not.toBe('Aberta até as 18h');
});

it('usa configurações genéricas para menu, coleta, pesquisa, script e API',()=>{
  const {block,last,search}=mount();
  for(const [name,type] of [['Menu','menu'],['Coleta','input'],['Avaliação de 1 a 5','menu'],['Script','variable'],['API v2','http']] as const){
    search(name);fireEvent.click(block(name));
    expect(last()).toMatchObject({type,label:name});
    if(name==='Script')expect(getNodeDefinition(type,1)!.schema.safeParse(last().data).success).toBe(false);
    expect(JSON.stringify(last())).not.toMatch(/Comercial|Suporte|Financeiro/);
    if(name==='Menu'||type==='input')expect(last().data).toMatchObject({text:'',variable:''});
    if(name==='Menu')expect(last().data.options).toMatchObject([{value:'1',label:''},{value:'2',label:''}]);
    if(name==='Script')expect(last().data.scriptV1).toMatchObject({op:'template'});
    if(name==='Avaliação de 1 a 5')expect(last().data.options).toHaveLength(5);
    if(name==='Coleta')expect(last().data).toMatchObject({inputConfigVersion:3,inputType:'file'});
    if(name==='API v2')expect(last().data).toMatchObject({method:'GET',url:'',credentialId:''});
  }
});

it('arrasta o bloco, preserva script e impede a inserção por tipo indisponível ou início duplicado',()=>{
  const {block,last,search,change}=mount();
  const target=screen.getByLabelText('Canvas do flow').querySelector('.flows-canvas-scroll')!;
  const payload=new Map<string,string>();
  const dataTransfer={setData:(k:string,v:string)=>payload.set(k,v),getData:(k:string)=>payload.get(k)??''};
  search('script');fireEvent.dragStart(block('Script'),{dataTransfer});
  fireEvent.drop(target,{dataTransfer,clientX:180,clientY:200});
  expect(last().data.scriptV1).toMatchObject({op:'template'});
  for(const value of ['start','code','JRC-040']){
    payload.clear();payload.set('application/x-jrc-node',value);
    fireEvent.drop(target,{dataTransfer,clientX:200,clientY:200});
  }
  expect(change).toHaveBeenCalledTimes(1);
});
it('não habilita inserção em leitura e oferece filtro de blocos configuráveis',()=>{
  const {block,region,change}=mount(false);
  fireEvent.click(within(region).getByLabelText('Só disponíveis'));
  expect(block('Texto')).toBeDisabled();
  expect(within(region).queryByRole('button',{name:'Buscar produto'})).toBeNull();
  expect(within(region).queryByRole('button',{name:'JavaScript isolado'})).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it('preserva os tipos de origem sem associar um checkpoint, um bot ou um menu de IA a outro comportamento',()=>{
  const {region,block,search}=mount();
  for(const name of ['Menu IA','Pesquisa','Transfer de bot','Execução de IA']){
    search(name);expect(block(name)).toBeEnabled();expect(block(name)).toHaveAttribute('data-node-type','unsupported');
  }
  search('sc');
  expect(Array.from(region.querySelectorAll('[data-block-id] span'),s=>s.textContent)).toEqual(['Script','Buscar produtos do carrinho','Buscar produto']);
  search('decidir');
  expect(block('Decidir por vários valores')).toBeEnabled();
});

it('mantém a busca pelo tipo e todas as opções de criação mesmo com rótulos de catálogo personalizados',()=>{
  const items=catalog.map(item=>({...item,label:'Nome de outro bot',description:'Texto específico'}));
  render(<FlowCanvas graph={start} catalog={items} editable onChange={vi.fn()}/>);
  const panel=screen.getByRole('region',{name:'Biblioteca de blocos'});
  fireEvent.click(within(panel).getByRole('button',{name:'Abrir categorias'}));
  expect(panel).not.toHaveTextContent('Nome de outro bot');
  expect(panel).not.toHaveTextContent('Texto específico');
  const types=new Set(Array.from(panel.querySelectorAll('[data-node-type]'),b=>b.getAttribute('data-node-type')));
  expect(types.delete('unsupported')).toBe(true);
  expect([...types].sort()).toEqual(catalog.filter(c=>c.availability==='AVAILABLE').map(c=>c.type).sort());
});

it('permite ligar uma saída escolhida a um novo bloco e validar o grafo depois de renomear o início',()=>{
  const {block,search,change,last}=mount();
  fireEvent.change(screen.getByLabelText('Nome do bloco'),{target:{value:'Abrir conversa'}});
  search('texto');fireEvent.click(block('Texto'));
  const middle=last().id;
  fireEvent.change(screen.getByLabelText('Mensagem'),{target:{value:'Bem-vindo'}});
  fireEvent.click(screen.getByRole('button',{name:'Conectar Texto Continuar'}));
  search('Encerrar');fireEvent.click(block('Encerrar'));
  const graph=change.mock.lastCall![0] as FlowGraph;
  expect(graph.edges).toMatchObject([{source:'start',target:middle},{source:middle,target:last().id}]);
  expect(validateAutomationGraph(graph)).toEqual([]);
  expect(screen.getByLabelText('Buscar bloco')).toHaveValue('');
});

it('verifica individualmente a inserção dos 82 itens de chatbot contra a lista autorizada',()=>{
  const expected:Record<number,string>={
    1:'message',2:'menu',4:'input',7:'delay',10:'input',11:'media',12:'media',
    13:'media',14:'media',16:'ai-generate',21:'handoff',27:'http',28:'http',
    29:'variable',31:'redirect',33:'subflow',34:'condition',35:'annotation',
  };
  const onChange=vi.fn();
  const harness=render(<FlowCanvas catalog={catalog} editable graph={start} onChange={onChange}/>);
  fireEvent.click(harness.getByRole('button',{name:'Abrir categorias'}));
  for(const [id,module,,label] of references){
    if(module!=='Chatbot')continue;
    const type=expected[Number(id.slice(4))]??(id==='JRC-024'?undefined:'unsupported');
    const button=harness.container.querySelector<HTMLButtonElement>('[data-block-id="'+id+'"]')!;
    expect(button,id).toHaveAccessibleName(label);
    expect(button.disabled,id).toBe(!type);
    onChange.mockClear();
    fireEvent.click(button);
    expect(onChange,id).toHaveBeenCalledTimes(type?1:0);
    if(!type)continue;
    const {nodes,edges}=onChange.mock.lastCall![0] as FlowGraph;
    expect(nodes[1],id).toMatchObject({type,label});
    if(type==='unsupported')expect(nodes[1]!.data).toMatchObject({trial:{op:'blocked'},blockDraftV1:{id}});
    if(type==='annotation')expect(edges,id).toHaveLength(0);
    else expect(edges[0],id).toMatchObject({source:'start',target:nodes[1]!.id,port:'next'});
    expect(JSON.stringify(nodes[1]!.data)).not.toMatch(/@|https?:\/\/|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  }
  expect(Object.keys(expected)).toHaveLength(18);
  const full={nodes:Array.from({length:150},(_,i)=>({...start.nodes[0]!,id:String(i)})),edges:[]};
  harness.rerender(<FlowCanvas graph={full} catalog={catalog} editable onChange={onChange}/>);
  expect(screen.getByText('Limite de 150')).toBeVisible();
  expect(screen.getByRole('button',{name:'Texto'})).toBeDisabled();
});
