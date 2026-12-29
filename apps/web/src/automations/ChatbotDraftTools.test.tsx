// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {expect,it} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog,validateAutomationGraph,type FlowGraph} from '@jrc/contracts';
import {FlowCanvas} from '../flows/FlowCanvas.js';
import {connectorExample} from './connector-contract.js';
import {readBlockDraft} from './block-draft.js';

function example(id:string):FlowGraph{
 const data=connectorExample(id);
 return {
  nodes:[
   {id:'a',type:'unsupported',label:'Rascunho',position:{x:320,y:20},data},
   {id:'s',type:'start',label:'Início',position:{x:0,y:20},data:{}},
   {id:'ok',type:'end',label:'Final',position:{x:740,y:20},data:{}},
   {id:'bad',type:'end',label:'Recusa',position:{x:740,y:260},data:{}},
  ],edges:[
   {id:'s1',source:'s',port:'next',target:'a'},
   {id:'s2',source:'a',port:'success',target:'ok'},
   {id:'s3',source:'a',port:'error',target:'bad'},
  ],
 };
}
function mount(initial:FlowGraph,editable=true,entries=catalog){
 let latest=initial;
 function Editor(){
  const [graph,set]=useState(initial);
  return <FlowCanvas graph={graph} editable={editable} catalog={entries} onChange={next=>{latest=next;set(next)}}/>;
 }
 return {...render(<Editor/>),current:()=>latest};
}
const open=()=>fireEvent.click(screen.getByText('Converter para blocos de IA'));
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
it('requires an explicit AI conversion against the latest revision and undoes the whole change',()=>{
 const initial=example('JRC-003');
 const {current}=mount(initial);
 open();
 click('Preparar blocos de IA');
 expect(current()).toEqual(initial);
 fill('Nome da intenção 1','Comercial');
 expect(screen.queryByRole('button',{name:'Confirmar conversão de IA'})).toBeNull();
 const edited=current();
 click('Preparar blocos de IA');
 click('Cancelar conversão de IA');
 expect(current()).toEqual(edited);
 click('Preparar blocos de IA');
 click('Confirmar conversão de IA');
 expect(current().nodes.find(n=>n.id==='a')?.type).toBe('input');
 expect(current().nodes.find(n=>n.type==='ai-classify')?.data.categories).toContain('Comercial');
 expect(validateAutomationGraph(current()).map(d=>d.field)).toContain('data.credentialId');
 click('Desfazer');
 expect(current()).toEqual(edited);
});
it('does not allow conversion with a disabled destination type, advanced options or a read-only role',()=>{
 const initial=example('JRC-015');
 const missing=mount(initial,true,catalog.filter(item=>item.type!=='ai-generate'));
 open();
 expect(screen.getByText(/catálogo desta empresa/i)).toBeVisible();
 expect(screen.queryByRole('button',{name:'Preparar blocos de IA'})).toBeNull();
 missing.unmount();
 const locked=mount(initial,false);
 expect(screen.queryByText('Converter para blocos de IA')).toBeNull();
 locked.unmount();
 mount(initial);
 open();
 fill('Direcionar pela intenção reconhecida','Sim');
 expect(screen.queryByRole('button',{name:'Preparar blocos de IA'})).toBeNull();
 fill('Direcionar pela intenção reconhecida','');
 click('Preparar blocos de IA');
 click('Confirmar conversão de IA');
 expect(screen.getByText(/selecionar uma credencial e modelo/i)).toBeVisible();
});
it('describes the supported conversion for each draft with local options',()=>{
 for(const [id,pattern] of [
  ['JRC-005',/menu de texto/i],['JRC-008',/menu de texto/i],['JRC-006',/1 a 100 tentativas/i],
  ['JRC-062',/1 a 100 tentativas.*mensagem de erro.*lead/i],
 ] as const){
  const view=mount(example(id));
  expect(screen.getByText(pattern)).toBeVisible();
  view.unmount();
 }
});

it('previews email substitutions as text, checks the target and never writes the sample to the drawing',()=>{
 const graph=example('JRC-020');
 const data=graph.nodes[0]!.data;
 readBlockDraft(data)!.values={destination:'{{email}}',body:'<b>{{produto}}</b>',subject:'Pedido',variable:'recibo'};
 data.draftOptionsV1={id:'JRC-020',values:{format:'HTML'},groups:{}};
 const {current,container}=mount(graph);
 fireEvent.click(screen.getByText('Testar bloco localmente'));
 fill('Exemplo de email','inválido');
 fill('Exemplo de produto','Livro');
 click('Simular bloco');
 expect(screen.getByText(/Destino simulado · Recusa/)).toBeVisible();
 fill('Exemplo de email','teste@example.invalid');
 expect(screen.queryByText(/Destino simulado · Recusa/)).toBeNull();
 click('Simular bloco');
 expect(screen.getByText(/Destino simulado · Final/)).toBeVisible();
 expect(screen.getByText('<b>Livro</b>')).toBeVisible();
 expect(container.querySelector('.chatbot-trial b')).toBeNull();
 expect(current()).toEqual(graph);
 expect(JSON.stringify(current())).not.toContain('Livro');
 fill('Assunto','Alterado');
 expect(screen.queryByText('<b>Livro</b>')).toBeNull();
});
it('keeps transfers pending until receipt and return refer to the same session',()=>{
 const graph=example('JRC-025');
 readBlockDraft(graph.nodes[0]!.data)!.values={service:'Parceiro',queue:'Atendimento',session:'lab',timeout:'30',variable:'status'};
 const {current}=mount(graph);
 fireEvent.click(screen.getByText('Testar bloco localmente'));
 fill('Sessão do recibo','lab');
 fill('Recibo fictício','Sem confirmação');
 click('Simular bloco');
 expect(screen.getByText(/conciliar antes de repetir/i)).toBeVisible();
 expect(screen.queryByText(/Destino simulado/)).toBeNull();
 fill('Recibo fictício','Aceite recebido');
 click('Simular bloco');
 expect(screen.getByText(/Aguardando retorno/i)).toBeVisible();
 expect(screen.queryByText(/Destino simulado/)).toBeNull();
 fill('Recibo fictício','Retorno recebido');
 click('Simular bloco');
 expect(screen.getByText(/Destino simulado · Final/)).toBeVisible();
 expect(current()).toEqual(graph);
});
it('does not offer the chatbot trial on unrelated connector drafts',()=>{
 const view=mount(example('JRC-036'));
 expect(screen.queryByText('Testar bloco localmente')).toBeNull();
 view.unmount();
 mount(example('JRC-020'),false);
 expect(screen.queryByText('Testar bloco localmente')).toBeNull();
});
it('previews the generic intent fallback and routes a card action only to an existing destination',()=>{
 const graph=example('JRC-003');
 const view=mount(graph);
 fireEvent.click(screen.getByText('Testar bloco localmente'));
 fill('Frase de teste','EXEMPLO A');
 click('Simular bloco');
 expect(screen.getByText(/Destino simulado · Final/)).toBeVisible();
 view.unmount();
 const cards=example('JRC-008');
 const data=cards.nodes[0]!.data;
 const row=readBlockDraft(data)!.groups.buttons![0]!;
 data.draftOptionsV1={id:'JRC-008',values:{},groups:{[row.id]:[{type:'Bloco',block:'bad'}]}};
 mount(cards);
 fireEvent.click(screen.getByText('Testar bloco localmente'));
 fill('Número do botão','1');
 click('Simular bloco');
 expect(screen.getByText(/Destino simulado · Recusa/)).toBeVisible();
});
