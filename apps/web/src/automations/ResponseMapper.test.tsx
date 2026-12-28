// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog, type FlowGraph,type FlowNode} from '@jrc/contracts';
import {ConnectorPanel} from './ConnectorPanel.js';
import {StudioOptions,encodeStudio} from './StudioOptions.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {readBlockDraft} from './block-draft.js';

const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const write=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const sample='{"data":{"status":"VALOR_FICTICIO","count":0,"online":false},"items":[{"n":1}]}';
function mount(tech=false,editable=true){
 const initial:FlowNode={id:'a',type:tech?'http':'unsupported',label:'Consulta',position:{x:0,y:0},
  data:tech?{target:'retorno'}:connectorExample('JRC-046')};
 let current:FlowGraph={nodes:[initial],edges:[]};
 const change=vi.fn();
 function View(){
  const [graph,set]=useState(current);
  const update=(v:FlowGraph)=>{change(v);current=v;set(v)};
  const node=graph.nodes[0]!;
  return tech?<StudioOptions node={node} graph={graph} names={[]} editable={editable} onChange={data=>update({...graph,nodes:[{...node,data}]})}/>
   :<ConnectorPanel graph={graph} node={node} editable={editable} catalog={catalog} save={update}/>;
 }
 render(<View/>);
 if(tech){
  fireEvent.click(screen.getByText(/Opções avançadas/));
  write('Formato do retorno','API v2');
 }else fireEvent.click(screen.getByText('Revisar integração'));
 return {change,current:()=>current};
}

it('maps a nested field into the saved draft and only stores names, then uses it in HTTP conversion',()=>{
 const {change,current}=mount();
 write('Resposta fictícia em JSON',sample);
 expect(change).not.toHaveBeenCalled();
 const choices=within(screen.getByLabelText('Campo do retorno')).getAllByRole('option') as HTMLOptionElement[];
 expect(choices.map(o=>o.value)).toEqual(['','data','data.status','data.count','data.online','items']);
 write('Campo do retorno','data.status');
 write('Salvar campo em','situacao');
 click('Adicionar ao mapeamento');
 const graph=current();
 expect(planConnector(graph.nodes[0]!.data)?.mappings).toEqual([{path:'data.status',target:'situacao'}]);
 expect(JSON.stringify(graph)).not.toContain('VALOR_FICTICIO');
 write('Campo do retorno','data.online');
 write('Salvar campo em','situacao');
 expect(screen.getByRole('button',{name:'Adicionar ao mapeamento'})).toBeDisabled();
 write('Salvar campo em','ativo');
 click('Adicionar ao mapeamento');
 expect(screen.getByText('false')).toBeVisible();
 click('Preparar consulta HTTP');
 click('Confirmar conversão');
 expect(current().nodes.some(n=>n.type==='expression'&&n.data.field==='data.status'&&n.data.target==='situacao')).toBe(true);
 expect(JSON.stringify(current())).not.toContain('VALOR_FICTICIO');
});
it('rejects sensitive fields and stale choices and never saves example data',()=>{
 const {change,current}=mount();
 for(const invalid of ['{"auth":{"token":"t"}}','{"v":"Bearer exemplo"}','{"a.b":1}','{"constructor":3}','[]']){
  write('Resposta fictícia em JSON',invalid);
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
 }
 write('Resposta fictícia em JSON',sample);
 write('Campo do retorno','data.count');
 write('Salvar campo em','senha');
 expect(screen.getByRole('button',{name:'Adicionar ao mapeamento'})).toBeDisabled();
 write('Resposta fictícia em JSON','{"outro":0}');
 expect(screen.getByLabelText('Campo do retorno')).toHaveValue('');
 expect(change).not.toHaveBeenCalled();
 expect(readBlockDraft(current().nodes[0]!.data)?.groups.outputs).toBeUndefined();
});
it('keeps visual mapping read-only when the user cannot edit the graph',()=>{
 mount(false,false);
 write('Resposta fictícia em JSON',sample);
 expect(screen.queryByRole('button',{name:'Adicionar ao mapeamento'})).toBeNull();
});
it('appends a reviewed path to API v2 without overwriting manual mappings or activating them',()=>{
 const {current}=mount(true);
 const output='Mapeamento das saídas, um caminho e variável por linha';
 write(output,'manual = outra');
 write('Resposta fictícia em JSON',sample);
 write('Campo do retorno','data.count');
 write('Salvar campo em','contador');
 click('Adicionar ao mapeamento');
 expect(screen.getByLabelText(output)).toHaveValue('manual = outra\ndata.count = contador');
 expect(encodeStudio(current()).nodes[0]?.type).toBe('unsupported');
 expect(JSON.stringify(current())).not.toContain('VALOR_FICTICIO');
});
