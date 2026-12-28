// @vitest-environment jsdom
import {useState} from 'react';
import {MemoryRouter} from 'react-router';
import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog,type FlowGraph} from '@jrc/contracts';
import {FlowCanvas} from '../flows/FlowCanvas.js';
import {ConnectorPanel,inspectSample} from './ConnectorPanel.js';
import {blankBlockDraft,readBlockDraft} from './block-draft.js';
import {connectorExample,planConnector} from './connector-contract.js';

function example(id:string):FlowGraph{
 const data=connectorExample(id);
 if(id==='JRC-006')readBlockDraft(data)!.values={survey:'Pesquisa',question:'Qual sua nota?',scale:'1 a 5',variable:'nota'};
 return {nodes:[
  {id:'a',type:'unsupported',label:'Bloco',position:{x:320,y:20},data},
  {id:'s',type:'start',label:'Início',position:{x:0,y:20},data:{}},
  {id:'ok',type:'end',label:'Final',position:{x:740,y:20},data:{}},
  {id:'bad',type:'end',label:'Falha',position:{x:740,y:260},data:{}}
 ],edges:[
  {id:'s1',source:'s',port:'next',target:'a'},
  {id:'s2',source:'a',port:'success',target:'ok'},
  {id:'s3',source:'a',port:'error',target:'bad'}
 ]};
}
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const open=()=>fireEvent.click(screen.getByText('Revisar integração'));
const props=(graph:FlowGraph)=>({graph,node:graph.nodes[0]!,editable:true,catalog,save:vi.fn()} as const);
it('checks mappings with no partial output, inherited keys or sensitive examples',()=>{
 const fields=[{target:'situacao',path:'data.status'},{target:'total',path:'count'}];
 expect(inspectSample('{"data":{"status":false},"count":0}',fields)).toEqual({values:[['situacao','false'],['total','0']]});
 for(const invalid of ['[]','null','{"data":{"status":"ok"}}','{"__proto__":1}','{"key":{"authorization":"x"}}','{"a":{"senha":"x"}}','{',' '.repeat(32769)+'{}']){
  expect(inspectSample(invalid,invalid.includes('status')?fields:[])).toHaveProperty('error');
 }
 expect(inspectSample('{}',[{target:'x',path:'toString'}])).toHaveProperty('error');
});
it('shows the exact request and maps a fictitious response without saving or dispatching',()=>{
 const g=example('JRC-043');
 readBlockDraft(g.nodes[0]!.data)!.groups.outputs=[{id:'x',values:{target:'situacao',path:'data.status'}}];
 const p=props(g);
 const {rerender}=render(<ConnectorPanel {...p}/>);
 open();
 expect(screen.getByText(/"blockId": "JRC-043"/)).toBeTruthy();
 const field=screen.getByLabelText('Resposta fictícia em JSON');
 const fill=(value:string)=>fireEvent.change(field,{target:{value}});
 fill('{"data":{"status":"emitido"}}');
 expect(screen.getByText('emitido')).toBeTruthy();
 fill('{');
 expect(screen.getByText(/JSON inválido/)).toBeTruthy();
 expect(screen.queryByText('emitido')).toBeNull();
 expect(p.save).not.toHaveBeenCalled();
 rerender(<ConnectorPanel {...p} editable={false}/>);
 expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
});
it('requires review and an available catalog to convert a read, leaving authentication unset',()=>{
 const p=props(example('JRC-043'));
 expect(planConnector(p.node.data)?.mode).toBe('read');
 const {rerender}=render(<ConnectorPanel {...p} catalog={[]}/>);
 open();
 expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
 rerender(<ConnectorPanel {...p}/>);
 click('Preparar consulta HTTP');
 expect(p.save).not.toHaveBeenCalled();
 click('Confirmar conversão');
 const graph=p.save.mock.calls[0]![0] as FlowGraph;
 const n=graph.nodes.find(x=>x.id==='a')!;
 expect(n.type).toBe('http');
 expect(n.data.credentialId).toBeFalsy();
 expect(n.data.url).toBeFalsy();
 expect(JSON.parse(String(n.data.bodyJson))).toEqual(planConnector(p.node.data)!.body);
});
it('never converts writes, incomplete drafts or reserved handoffs',()=>{
 for(const id of ['JRC-064','JRC-025','JRC-032','JRC-043']){
  const g=example(id);
  if(id==='JRC-043')g.nodes[0]!.data=blankBlockDraft(id);
  const p=props(g);
  const {unmount}=render(<ConnectorPanel {...p}/>);
  open();
  expect(screen.queryByRole('button')).toBeNull();
  expect(p.save).not.toHaveBeenCalled();
  unmount();
 }
});
it('converts a local survey in one undoable step in the canvas',()=>{
 const g=example('JRC-006');
 let last=g;
 function Harness(){
  const [graph,set]=useState(g);
  return <MemoryRouter><FlowCanvas graph={graph} editable catalog={catalog} onChange={next=>{last=next;set(next)}}/></MemoryRouter>;
 }
 render(<Harness/>);
 open();
 click('Preparar blocos locais');
 click('Cancelar conversão');
 expect(last).toEqual(g);
 click('Preparar blocos locais');
 click('Confirmar conversão');
 expect(last.nodes.find(n=>n.id==='a')?.type).toBe('menu');
 click('Desfazer');
 expect(last).toEqual(g);
});
