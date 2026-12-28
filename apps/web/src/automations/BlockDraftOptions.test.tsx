// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import type {FlowNode} from '@jrc/contracts';
import {BlockDraftEditor} from './BlockDraftEditor.js';
import {blankBlockDraft,draftPorts,readBlockDraft,getDraftDefinition,draftOptionFields} from './block-draft.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {planLocalDraft} from './local-draft-activation.js';

function mount(initial:FlowNode['data'],editable=true){
 const change=vi.fn();
 let latest=initial;
 function Editor(){
  const [data,set]=useState(initial);
  const node:FlowNode={id:'test',label:'Bloco',type:'unsupported',position:{x:0,y:0},data};
  return <BlockDraftEditor node={node} nodes={[node,{...node,id:'other',label:'Outro'}]}
   names={['produto','cliente','apiKey']} editable={editable} onChange={d=>{change(d);latest=d;set(d)}}/>;
 }
 return {...render(<Editor/>),change,data:()=>latest};
}
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const write=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});

it('keeps the ID of a moved intent and assigns an independent route to its clone',()=>{
 const original=connectorExample('JRC-003'),view=mount(original);
 const ports=draftPorts(original);
 click('Mover intenção 2 para cima');
 expect(draftPorts(view.data())).toEqual(['success','error',ports[3],ports[2]]);
 click('Duplicar intenção 1');
 write('Nome da intenção 2','Outra');
 const copy=readBlockDraft(view.data())!;
 expect(copy.groups.intents?.map(r=>r.values.name)).toEqual(['LAB B','Outra','LAB A']);
 expect(new Set(draftPorts(view.data())).size).toBe(5);
 expect(readBlockDraft(original)?.groups.intents?.map(r=>r.values.name)).toEqual(['LAB A','LAB B']);
});

it('keeps optional fields out of the adapter until explicitly cleared, including after reopening',()=>{
 const original=connectorExample('JRC-003'),view=mount(original);
 expect(view.change).not.toHaveBeenCalled();
 expect(screen.getByLabelText('Taxa de confiança')).toHaveValue('');
 write('Taxa de confiança','0,75');
 const saved=structuredClone(view.data());
 expect(planConnector(saved)).toBeNull();
 expect(readBlockDraft(saved)).toEqual(readBlockDraft(original));
 view.unmount();
 const reopened=mount(saved);
 expect(screen.getByLabelText('Taxa de confiança')).toHaveValue('0,75');
 write('Taxa de confiança','');
 expect(reopened.data()).toEqual(original);
 expect(planConnector(reopened.data())?.errors).toEqual([]);
});

it('keeps button destinations with their card, including four buttons per card',()=>{
 const original=connectorExample('JRC-005'),view=mount(original);
 write('Texto do botão 1','Ver');
 write('Tipo do botão 1 do cartão 1','Bloco');
 write('Bloco de destino 1 do cartão 1','other');
 for(let i=2;i<=4;i++)click('Adicionar botão ao cartão 1');
 expect(screen.getByRole('button',{name:'Adicionar botão ao cartão 1'})).toBeDisabled();
 click('Mover cartão 1 para baixo');
 expect(screen.getByLabelText('Bloco de destino 1 do cartão 2')).toHaveValue('other');
 click('Duplicar cartão 2');
 click('Remover cartão 2');
 expect(screen.getByLabelText('Bloco de destino 1 do cartão 2')).toHaveValue('other');
 click('Remover cartão 2');
 expect(view.data()).not.toHaveProperty('draftOptionsV1');
});

it('offers only documented card actions and clears the old target when type changes',()=>{
 const view=mount(connectorExample('JRC-008'));
 const select=screen.getByLabelText('Tipo do botão 1');
 expect(within(select).getAllByRole('option').map(o=>o.textContent)).toEqual(['Selecione','URL','Bloco','Copiar']);
 write('Tipo do botão 1','Copiar');
 write('Conteúdo para copiar 1','cupom');
 write('Tipo do botão 1','URL');
 expect(JSON.stringify(view.data())).not.toContain('cupom');
 expect(screen.getByLabelText('URL de destino 1')).toHaveValue('');
});

it('filters variables and inserts a single template in a numeric field without embedding a literal',()=>{
 const view=mount(blankBlockDraft('JRC-036'));
 const input=screen.getByLabelText('Quantidade');
 expect(input).toHaveAttribute('inputmode','numeric');
 fireEvent.focus(input);
 write('Filtrar variáveis','prod');
 const options=within(screen.getByLabelText('Inserir variável')).getAllByRole('option');
 expect(options.slice(1).map(o=>o.textContent)).toEqual(['produto']);
 write('Inserir variável','produto');
 expect(readBlockDraft(view.data())?.values.quantity).toBe('{{produto}}');
});

it('keeps drafts empty, blocks secrets and never renders HTML',()=>{
 const view=mount(blankBlockDraft('JRC-020'));
 write('Remetente','Bearer exemplo');
 expect(view.change).not.toHaveBeenCalled();
 write('Remetente','{{remetente}}');
 write('Formato da mensagem','HTML');
 write('Corpo do e-mail','<b>Exemplo</b>');
 expect(view.container.querySelector('b')).toBeNull();
 const invalid={...view.data(),draftOptionsV1:{id:'JRC-020',values:{from:'Bearer exemplo'},groups:{}}};
 expect(readBlockDraft(invalid)).toBeNull();
 view.unmount();
 const locked=mount(view.data(),false);
 expect(screen.getByLabelText('Remetente')).toBeDisabled();
 write('Remetente','ignorar');
 expect(locked.change).not.toHaveBeenCalled();
});

it.each([
 ['JRC-032','Exportar variáveis','Sim'],
 ['JRC-040','ID do produto','{{produto}}'],
 ['JRC-042','Variável do total do pedido','total'],
 ['JRC-043','Texto da próxima página','Avançar'],
] as const)('stores only the selected design field for %s', (id,label,value)=>{
 const initial=blankBlockDraft(id),view=mount(initial);
 write(label,value);
 expect(view.data().draftOptionsV1).toMatchObject({id});
 expect(screen.getByLabelText(label)).toHaveValue(value);
 expect(readBlockDraft(view.data())?.values).toEqual({});
 write(label,'');
 expect(view.data()).toEqual(initial);
});

it('suggests project names only from existing Jira blocks in this drawing, without selecting automatically',()=>{
 const other=connectorExample('JRC-055');
 readBlockDraft(other)!.values.project='PROJETO';
 const initial:FlowNode={type:'unsupported',id:'base',position:{x:0,y:0},label:'Teste',data:blankBlockDraft('JRC-051')};
 const change=vi.fn();
 render(<BlockDraftEditor node={initial} nodes={[initial,{...initial,id:'other',data:other}]} names={[]} editable onChange={change}/>);
 const project=screen.getByLabelText('Projeto') as HTMLInputElement;
 expect(project.list?.options[0]?.value).toEqual('PROJETO');
 expect(project).toHaveValue('');
 expect(change).not.toHaveBeenCalled();
});

it('allows typing a variable reference even on the first block without existing names',()=>{
 const node:FlowNode={type:'unsupported',id:'base',position:{x:0,y:0},label:'Teste',data:blankBlockDraft('JRC-069')};
 const change=vi.fn();
 render(<BlockDraftEditor node={node} nodes={[node]} names={[]} editable onChange={change}/>);
 fireEvent.focus(screen.getByLabelText('Referência do arquivo'));
 write('Filtrar variáveis','senha');
 expect(screen.getByRole('button',{name:'Usar nome digitado'})).toBeDisabled();
 write('Filtrar variáveis','meuArquivo');
 click('Usar nome digitado');
 expect(readBlockDraft(change.mock.calls[0]![0])?.values.file).toBe('{{meuArquivo}}');
});

it('renders the empty configuration of every draft without editing it',()=>{
 let count=0;
 for(let i=1;i<=82;i++){
  const id='JRC-'+String(i).padStart(3,'0');
  const spec=getDraftDefinition(id);
  if(!spec)continue;
  count++;
  const view=mount(blankBlockDraft(id));
  for(const f of [...spec.fields,...draftOptionFields(id)])expect(screen.getByLabelText(f.label)).toHaveValue('');
  expect(view.change).not.toHaveBeenCalled();
  view.unmount();
 }
 expect(count).toBe(63);
});

it('limits an explicitly selected single URL layout and refuses to discard other buttons',()=>{
 const view=mount(blankBlockDraft('JRC-008'));
 write('Formato dos botões','Um botão de URL');
 click('Adicionar botão');
 expect(screen.getByRole('button',{name:'Adicionar botão'})).toBeDisabled();
 expect(within(screen.getByLabelText('Tipo do botão 1')).getAllByRole('option').map(o=>o.textContent)).toEqual(['Selecione','URL']);
 write('Formato dos botões','Até três botões');
 click('Adicionar botão');
 write('Formato dos botões','Um botão de URL');
 expect(screen.getByRole('alert')).toHaveTextContent(/botão/i);
 expect(readBlockDraft(view.data())!.groups.buttons).toHaveLength(2);
 const node:FlowNode={id:'base',label:'Cartão',type:'unsupported',position:{x:0,y:0},data:view.data()};
 expect(planLocalDraft({nodes:[node],edges:[]},'base')?.next).toBeNull();
});

it('rejects invalid actions, credentials embedded in URLs and malformed option records before rendering',()=>{
 const initial=connectorExample('JRC-008');
 const id=readBlockDraft(initial)!.groups.buttons![0]!.id;
 for(const item of [{type:{toString:'x'}},{type:'URL',url:'javascript:alert(1)'},{type:'URL',url:'https://example.invalid/?token=test'},
    {type:'Telefone',phone:'test'},{type:'Bloco',copy:'exemplo'}]){
  expect(readBlockDraft({...initial,draftOptionsV1:{id:'JRC-008',values:{},groups:{[id]:[item]}}})).toBeNull();
 }
});

it('shows the requirements of the selected operation without losing fields when switching',()=>{
 const view=mount(blankBlockDraft('JRC-017'));
 write('Operação','Consultar');
 expect(screen.getByText(/A consulta exige uma pergunta/)).toBeVisible();
 write('Pergunta','Há disponibilidade?');
 write('Operação','Indexar');
 expect(screen.getByText(/A indexação exige uma referência de arquivo/)).toBeVisible();
 expect(readBlockDraft(view.data())?.values.question).toEqual('Há disponibilidade?');
});

it('warns about reference limits while preserving longer legacy labels and text',()=>{
 const initial=connectorExample('JRC-008');
 const saved=readBlockDraft(initial)!;
 saved.values.description='uma descrição para conferência do tamanho da descrição de uma versão anterior';
 saved.groups.buttons![0]!.values.name='Opção antiga de um cartão';
 const view=mount(initial);
 expect(screen.getByText(/Descrição acima de 60 caracteres/)).toBeVisible();
 expect(screen.getByText(/Texto do botão acima de 20 caracteres/)).toBeVisible();
 expect(view.change).not.toHaveBeenCalled();
});
