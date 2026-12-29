// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {AUTOMATION_NODE_CATALOG_V1 as catalog,type FlowGraph} from '@jrc/contracts';
import {ConnectorPanel} from './ConnectorPanel.js';
import {readBlockDraft} from './block-draft.js';
import {connectorExample,planConnector} from './connector-contract.js';

const change=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
function editor(number:number,editable=true,setup?:(data:Record<string,unknown>)=>void){
  const data=connectorExample('JRC-0'+number);
  setup?.(data);
  const initial:FlowGraph={nodes:[
    {id:'one',type:'unsupported',data,label:'Operação',position:{x:320,y:0}},
    {id:'start',type:'start',data:{},label:'Início',position:{x:0,y:0}},
    {id:'yes',type:'end',data:{},label:'Sucesso',position:{x:620,y:0}},
    {id:'no',type:'end',data:{},label:'Erro',position:{x:620,y:220}},
    {id:'other',type:'unsupported',data:structuredClone(data),label:'Outra',position:{x:320,y:240}},
  ],edges:[
    {id:'start-next',source:'start',port:'next',target:'one'},
    {id:'ok',source:'one',port:'success',target:'yes'},
    {id:'bad',source:'one',port:'error',target:'no'},
  ]};
  let current=initial;
  const save=vi.fn((next:FlowGraph)=>{current=next});
  function View(){
    const [graph,set]=useState(initial);
    return <ConnectorPanel graph={graph} node={graph.nodes[0]!} catalog={catalog} editable={editable} save={next=>{save(next);set(next)}}/>;
  }
  const view=render(<View/>);
  fireEvent.click(screen.getByText('Revisar integração'));
  return {...view,initial,save,current:()=>current};
}
it('keeps the example and the API v2 selection local until explicit edits, then converts just the chosen instance',()=>{
  const {initial,current,save}=editor(46);
  const before=structuredClone(initial);
  change('Retorno da consulta','selected');
  expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
  change('Cenário do adaptador','success');
  expect((screen.getByLabelText('Resposta fictícia em JSON') as HTMLTextAreaElement).value).toContain('LAB-046');
  const fields=within(screen.getByLabelText('Campo do retorno')).getAllByRole('option') as HTMLOptionElement[];
  expect(fields.map(o=>o.value)).toEqual(['','data.reference','data.status','count']);
  change('Campo do retorno','data.status');
  change('Salvar campo em','situacao');
  expect(save).not.toHaveBeenCalled();
  click('Adicionar ao mapeamento');
  expect(save).toHaveBeenCalledTimes(1);
  expect(planConnector(current().nodes[0]!.data)?.mappings).toEqual([{path:'data.status',target:'situacao'}]);
  expect(JSON.stringify(current())).not.toContain('LAB-046');
  change('Tempo limite da consulta (ms)','30001');
  expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
  change('Tempo limite da consulta (ms)','3500');
  click('Preparar consulta HTTP');
  expect(save).toHaveBeenCalledTimes(1);
  change('Tempo limite da consulta (ms)','4500');
  expect(screen.queryByRole('button',{name:'Confirmar conversão'})).toBeNull();
  click('Preparar consulta HTTP');
  click('Confirmar conversão');
  expect(save).toHaveBeenCalledTimes(2);
  expect(current().nodes[0]).toMatchObject({type:'http',data:{
    responseMode:'selected',responseFields:[{path:'data.status',target:'situacao'}],timeoutMs:4500,
    target:'resultado',url:'',credentialId:'',retryAttempts:0,
  }});
  expect(current().nodes.find(n=>n.id==='other')).toEqual(before.nodes[4]);
  expect(initial).toEqual(before);
  expect(JSON.stringify(current())).not.toContain('LAB-046');
});
it('resets the temporary response mode and timeout when the same node changes operation',()=>{
  const save=vi.fn();
  function panel(id:string){
    const node={id:'one',type:'unsupported',data:connectorExample(id),label:'Consulta',position:{x:0,y:0}};
    return <ConnectorPanel node={node} graph={{nodes:[node],edges:[]}} catalog={catalog} editable save={save}/>;
  }
  const view=render(panel('JRC-046'));
  fireEvent.click(screen.getByText('Revisar integração'));
  change('Retorno da consulta','selected');
  change('Tempo limite da consulta (ms)','3500');
  view.rerender(panel('JRC-046'));
  expect(screen.getByLabelText('Tempo limite da consulta (ms)')).toHaveValue(3500);
  view.rerender(panel('JRC-056'));
  expect(screen.getByLabelText('Retorno da consulta')).toHaveValue('body');
  expect(screen.queryByLabelText('Tempo limite da consulta (ms)')).toBeNull();
  change('Retorno da consulta','selected');
  expect(screen.getByLabelText('Tempo limite da consulta (ms)')).toHaveValue(15000);
  expect(save).not.toHaveBeenCalled();
});
it('stores an optional requester only on the intended operation and refuses untrusted references',()=>{
  const {initial,current,save}=editor(66);
  fireEvent.click(screen.getByText(/Parâmetro opcional/));
  change('Solicitante para conferência','{{token}}');
  expect(screen.queryByRole('button',{name:'Incluir nos campos adicionais'})).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  change('Solicitante para conferência','{{solicitante}}');
  click('Incluir nos campos adicionais');
  const data=current().nodes[0]!.data;
  expect(planConnector(data)?.body).toMatchObject({operation:'glpi.ticket.get',extra:{requester:'{{solicitante}}'}});
  expect(current().nodes[4]).toEqual(initial.nodes[4]);
  expect(screen.queryByLabelText('Solicitante para conferência')).toBeNull();
  expect(initial.nodes[0]!.data).toEqual(initial.nodes[4]!.data);
});
it('checks the actual scalar type, handles empty pages, and keeps denied samples out of the mapping',()=>{
  const {save}=editor(45,true,data=>{
    readBlockDraft(data)!.groups.outputs=[{id:'count',values:{path:'count',target:'total'}}];
  });
  change('Retorno da consulta','selected');
  change('Cenário do adaptador','empty');
  expect(screen.getByText('0')).toBeVisible();
  change('Resposta fictícia em JSON','{"count":[1]}');
  expect(screen.getByText(/quantidade e a referência/i)).toBeVisible();
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
  change('Cenário do adaptador','manual');
  change('Resposta fictícia em JSON','{"count":[1]}');
  expect(screen.getByText(/valor simples.*count/i)).toBeVisible();
  change('Cenário do adaptador','failure');
  expect(screen.getByText(/HTTP 403.*falha/i)).toBeVisible();
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
  change('Cenário do adaptador','pending');
  expect(screen.getByText(/sem reenvio/i)).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});
it('shows the configured local lead field, supports typed previews and honors the chosen attempt limit',()=>{
  const {save,current}=editor(62,true,data=>{
    Object.assign(readBlockDraft(data)!.values,{format:'email',remote:'endereco_de_teste'});
    data.draftOptionsV1={id:'JRC-062',values:{attempts:'2',error:'Use um e-mail.'},groups:{}};
  });
  change('Resposta fictícia do contato','inválido');
  expect(screen.getByText('Use um e-mail.')).toBeVisible();
  change('Resposta fictícia do contato',' teste@example.invalid ');
  expect(screen.getByText('teste@example.invalid')).toBeVisible();
  expect(screen.getByText('endereco_de_teste')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  click('Preparar blocos locais');
  click('Confirmar conversão');
  expect(current().nodes[0]).toMatchObject({type:'input',data:{inputType:'email',maxAttempts:2,errorMessage:'Use um e-mail.'}});
  expect(JSON.stringify(current())).not.toContain('teste@example.invalid');
});
it('shows the retry only while attempts remain and warns about literal lead error variables',()=>{
  const {save,unmount}=editor(62,true,data=>{
    readBlockDraft(data)!.values.format='email';
    data.draftOptionsV1={id:'JRC-062',values:{attempts:'2',error:'Confira {nome}.'},groups:{}};
  });
  change('Resposta fictícia do contato','inválido');
  expect(screen.getByText('Confira {{nome}}.')).toBeVisible();
  expect(screen.getByText(/sem substituir variáveis/i)).toBeVisible();
  change('Tentativa simulada','2');
  expect(screen.queryByText('Confira {{nome}}.')).toBeNull();
  expect(screen.getByText(/última tentativa.*Falha/i)).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  unmount();
  editor(62,true,data=>{
    readBlockDraft(data)!.values.format='email';
    data.draftOptionsV1={id:'JRC-062',values:{attempts:'1'},groups:{}};
  });
  change('Resposta fictícia do contato','inválido');
  expect(screen.getByText(/última tentativa.*Falha/i)).toBeVisible();
  expect(screen.queryByText(/Confira o formato e tente novamente/)).toBeNull();
});
it.each(['body','selected'])('requires a unique normalized TOPdesk requester and explicit adapter review in %s mode',mode=>{
  const {save,current}=editor(82,true,data=>{
    readBlockDraft(data)!.groups.outputs=[{id:'reference',values:{path:'data.reference',target:'identificado'}}];
  });
  change('Retorno da consulta',mode);
  const prepare=()=>screen.queryByRole('button',{name:'Preparar consulta HTTP'});
  expect(prepare()).toBeNull();
  expect(screen.getByText(/adaptador.*normalizar.*único solicitante/i)).toBeVisible();
  for(const body of ['{}','{"count":2,"data":{"status":true,"reference":"LAB"}}',
    '{"count":0,"data":{"status":false,"reference":""}}','{"count":1,"data":{"status":false,"reference":"LAB"}}']){
    change('Resposta fictícia em JSON',body);
    expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
    expect(prepare()).toBeNull();
  }
  change('Cenário do adaptador','success');
  const confirmation=()=>screen.getByRole('checkbox',{name:/Confirmo.*adaptador/i});
  expect(confirmation()).not.toBeChecked();
  expect(prepare()).toBeNull();
  fireEvent.click(confirmation());
  click('Preparar consulta HTTP');
  change('Cenário do adaptador','failure');
  expect(screen.queryByRole('button',{name:'Confirmar conversão'})).toBeNull();
  change('Cenário do adaptador','success');
  expect(confirmation()).not.toBeChecked();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(confirmation());
  click('Preparar consulta HTTP');
  click('Confirmar conversão');
  expect(current().nodes[0]).toMatchObject({type:'http',data:{responseMode:mode,url:'',credentialId:''}});
  expect(JSON.stringify(current())).not.toContain('LAB-082');
});
it('does not offer a filtered conversion for a read-only operator or a draft with unsupported settings',()=>{
  const locked=editor(56,false);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByLabelText('Retorno da consulta')).toBeNull();
  locked.unmount();
  const custom=editor(43,true,data=>{
    data.draftOptionsV1={id:'JRC-043',values:{next:'Mais'},groups:{}};
  });
  expect(screen.queryByRole('button')).toBeNull();
  expect(custom.save).not.toHaveBeenCalled();
});
it('shows the VTEX presentation labels as a static preview and keeps unsupported navigation out of the request',()=>{
  for(const [number,values,label] of [
    [38,{menu:'Categorias',all:'Todas as categorias',back:'Voltar'},'Todas as categorias'],
    [41,{menu:'Nosso catálogo',details:'Sim'},'Nosso catálogo'],
    [43,{message:'Olá',heading:'Produtos',next:'Avançar',back:'Anterior'},'Avançar'],
  ] as const){
    const {save,unmount}=editor(number,true,data=>{
      data.draftOptionsV1={id:'JRC-0'+number,values,groups:{}};
    });
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(save).not.toHaveBeenCalled();
    unmount();
  }
});
it('offers a fictitious reference and total for checkout without a purchase or a usable URL',()=>{
  const {save}=editor(42,true,data=>{
    data.draftOptionsV1={id:'JRC-042',values:{checkout:'checkout_teste',total:'total_teste'},groups:{}};
  });
  change('Cenário do adaptador','success');
  expect(screen.getByText('checkout_teste')).toBeVisible();
  expect(screen.getByText('total_teste')).toBeVisible();
  const sample=screen.getByLabelText('Resposta fictícia em JSON') as HTMLTextAreaElement;
  expect(sample.value).not.toMatch(/https?:|checkout_teste|total_teste/);
  expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
it('rejects an ambiguous TOPdesk requester and a ticket without a state in the guided example',()=>{
  for(const [number,body] of [[82,{data:{status:true,reference:'teste'},count:2}],
    [56,{data:{status:'',reference:'teste'},count:1}]] as const){
    const {unmount}=editor(number);
    change('Cenário do adaptador','success');
    expect(screen.getByLabelText('Campo do retorno')).toBeVisible();
    change('Resposta fictícia em JSON',JSON.stringify(body));
    expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
    unmount();
  }
});

const mutations=[
  [36,'vtex.cart.add'],[37,'vtex.cart.remove'],[39,'vtex.cart.update'],[42,'vtex.cart.checkout'],
  [44,'zendesk.ticket.create'],[48,'zendesk.comment.create'],[49,'zendesk.attachment.add'],[50,'zendesk.ticket.close'],
  [51,'jira.ticket.create'],[59,'jira.comment.create'],[60,'jira.attachment.add'],[61,'jira.ticket.close'],
  [63,'rdstation.lead.create'],[64,'glpi.ticket.create'],[68,'glpi.comment.create'],[69,'glpi.attachment.add'],
  [71,'glpi.ticket.close'],[72,'topdesk.ticket.create'],[77,'topdesk.request.add'],[78,'topdesk.attachment.add'],
  [81,'topdesk.ticket.update_status'],
] as const;
it.each(mutations)('only simulates the %i receipt for %s and never converts it', (number,operation)=>{
  const {save}=editor(number);
  expect(screen.queryByLabelText('Retorno da consulta')).toBeNull();
  change('Cenário do adaptador','success');
  const sample=screen.getByLabelText('Resposta fictícia em JSON') as HTMLTextAreaElement;
  expect(JSON.parse(sample.value)).toMatchObject({receipt:{operation,reference:'LAB-0'+number}});
  change('Resposta fictícia em JSON','{"receipt":{"operation":"other","reference":"teste","status":"CONFIRMED"}}');
  expect(screen.getByText(/operação do recibo/i)).toBeVisible();
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
  change('Resposta fictícia em JSON',JSON.stringify({receipt:{operation,reference:'',status:'CONFIRMED'}}));
  expect(screen.getByText(/recibo incompleto/i)).toBeVisible();
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
  change('Cenário do adaptador','failure');
  expect(screen.queryByLabelText('Campo do retorno')).toBeNull();
  change('Cenário do adaptador','pending');
  expect(screen.getByText(/sem reenvio/i)).toBeVisible();
  expect(screen.queryByRole('button',{name:'Preparar consulta HTTP'})).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
