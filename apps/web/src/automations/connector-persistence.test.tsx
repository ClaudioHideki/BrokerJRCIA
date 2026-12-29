// @vitest-environment jsdom
import {useState} from 'react';
import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it} from 'vitest';
import {
  AUTOMATION_NODE_CATALOG_V1 as catalog,FlowDraftSaveSchema,validateAutomationGraph,
  type AutomationDefinitionV1,type FlowGraph,
} from '@jrc/contracts';
import type {ApiClient} from '../api/client.js';
import {FlowCanvas} from '../flows/FlowCanvas.js';
import {createNativeEditorTransport} from '../native-flow/transport.js';
import {getAutomation,saveAutomation} from './api.js';
import {blankBlockDraft,draftOptionFields,getDraftDefinition} from './block-draft.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {planLocalDraft} from './local-draft-activation.js';

// Expected operation, input names and optional parameter come from the supplier matrix.
// A change to the editor must not silently remove an input or put it on another operation.
const adapters=[
  ['JRC-036','write','vtex.cart.add','cart sku seller quantity','variant'],
  ['JRC-037','write','vtex.cart.remove','cart item','variant'],
  ['JRC-038','read','vtex.category.list','parent depth','catalog'],
  ['JRC-039','write','vtex.cart.update','cart item quantity seller','expectedRevision'],
  ['JRC-040','read','vtex.cart.items','cart query page size','customer'],
  ['JRC-041','read','vtex.catalog.list','category query page size','brand'],
  ['JRC-042','write','vtex.cart.checkout','cart customer address shipping','expectedRevision'],
  ['JRC-043','read','vtex.product.search','sku product query','seller'],
  ['JRC-044','write','zendesk.ticket.create','requester subject description priority team','category'],
  ['JRC-045','read','zendesk.ticket.list','requester status query page size','since'],
  ['JRC-046','read','zendesk.ticket.get','ticket','requester'],
  ['JRC-047','read','zendesk.comment.list','ticket page size','order'],
  ['JRC-048','write','zendesk.comment.create','ticket comment visibility','author'],
  ['JRC-049','write','zendesk.attachment.add','ticket file comment','fileName'],
  ['JRC-050','write','zendesk.ticket.close','ticket resolution status','expectedRevision'],
  ['JRC-051','write','jira.ticket.create','project issueType subject description priority','requester'],
  ['JRC-052','read','jira.project.list','query page size','category'],
  ['JRC-053','read','jira.issue_type.list','project','query'],
  ['JRC-054','read','jira.status.list','project issueType','ticket'],
  ['JRC-055','read','jira.ticket.list','project jql page size','issueType'],
  ['JRC-056','read','jira.ticket.get','ticket','project'],
  ['JRC-057','read','jira.priority.list','project query','issueType'],
  ['JRC-058','read','jira.comment.list','ticket page size','project'],
  ['JRC-059','write','jira.comment.create','ticket comment visibility','role'],
  ['JRC-060','write','jira.attachment.add','ticket file','project'],
  ['JRC-061','write','jira.ticket.close','ticket transition resolution','expectedRevision'],
  ['JRC-063','write','rdstation.lead.create','lead email name event consent','campaign'],
  ['JRC-064','write','glpi.ticket.create','entity requester subject description category priority team','type'],
  ['JRC-065','read','glpi.ticket.list','entity requester status query page size','since'],
  ['JRC-066','read','glpi.ticket.get','entity ticket','requester'],
  ['JRC-067','read','glpi.comment.list','entity ticket page size','order'],
  ['JRC-068','write','glpi.comment.create','entity ticket comment visibility','author'],
  ['JRC-069','write','glpi.attachment.add','entity ticket file','fileName'],
  ['JRC-070','read','glpi.group.list','entity query page size','parent'],
  ['JRC-071','write','glpi.ticket.close','entity ticket resolution status','expectedRevision'],
  ['JRC-072','write','topdesk.ticket.create','branch requester subject description category team','priority'],
  ['JRC-073','read','topdesk.ticket.get','ticket','requester'],
  ['JRC-074','read','topdesk.ticket.list','requester status branch query page size','since'],
  ['JRC-075','read','topdesk.category.list','category query page size','branch'],
  ['JRC-076','read','topdesk.group.list','branch query page size','service'],
  ['JRC-077','write','topdesk.request.add','ticket requester request','expectedRevision'],
  ['JRC-078','write','topdesk.attachment.add','ticket file visibility','fileName'],
  ['JRC-079','read','topdesk.interaction.list','ticket page size','order'],
  ['JRC-080','read','topdesk.attachment.list','ticket page size','requester'],
  ['JRC-081','write','topdesk.ticket.update_status','ticket status comment','expectedRevision'],
  ['JRC-082','read','topdesk.requester.validate','requester email branch','reference'],
] as const;

function initialGraph(id:string):FlowGraph{
  return {nodes:[
    {id:'one',type:'unsupported',data:blankBlockDraft(id),label:'Original',position:{x:300,y:0}},
    {id:'start',type:'start',data:{},label:'Início',position:{x:0,y:0}},
    {id:'ok',type:'end',data:{},label:'Fim',position:{x:900,y:0}},
    {id:'fail',type:'end',data:{},label:'Erro',position:{x:900,y:220}},
  ],edges:[
    {id:'first',source:'start',port:'next',target:'one'},
    {id:'yes',source:'one',port:'success',target:'ok'},
    {id:'no',source:'one',port:'error',target:'fail'},
  ]};
}

function mount(initial:FlowGraph){
  let current=initial;
  function Editor(){
    const [graph,set]=useState(initial);
    return <FlowCanvas graph={graph} catalog={catalog} editable onChange={next=>{current=next;set(next)}}/>;
  }
  const view=render(<Editor/>);
  fireEvent.click(screen.getByLabelText('Blocos'));
  return {graph:()=>current,unmount:view.unmount};
}

// Use the same serializer, scoped editor transport and response parser as the studio.
// The only substitute is an in-memory draft store. It cannot publish or call a provider.
async function reopen(view:ReturnType<typeof mount>,initial:FlowGraph){
  const graph=view.graph();
  view.unmount();
  const id='10000000-0000-4000-8000-000000000001';
  const item:AutomationDefinitionV1={
    schemaVersion:1,id,name:'Laboratório',organizationId:'10000000-0000-4000-8000-000000000002',
    lifecycleStatus:'DRAFT',draft:{graph:initial,revision:3},activeVersion:null,updatedAt:'2030-01-01T00:00:00Z',
  };
  let stored=JSON.stringify({...item,scopeRevision:7});
  const client=createNativeEditorTransport({
    accountId:1,handleId:'10000000-0000-4000-8000-000000000003',rootAutomationId:id,
    integrationIds:['10000000-0000-4000-8000-000000000004'],
    async request(method,path,body){
      if(!path.endsWith('/flows/'+id)||!['get','put'].includes(method))throw Error('Unexpected editor request');
      if(method==='put'){
        const update=FlowDraftSaveSchema.parse(body);
        expect(update).toMatchObject({revision:3,expectedScopeRevision:7});
        stored=JSON.stringify({...item,name:update.name,draft:{graph:update.graph,revision:4},scopeRevision:7});
      }
      return JSON.parse(stored);
    },
  }) as ApiClient;
  const loaded=await getAutomation(client,id);
  await saveAutomation(client,{...loaded,draft:{...loaded.draft,graph}});
  const restored=await getAutomation(client,id);
  expect(restored.draft).toEqual({revision:4,graph});
  expect(restored.lifecycleStatus).toBe('DRAFT');
  expect(restored.activeVersion).toBeNull();
  return mount(restored.draft.graph);
}

const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const click=(text:string)=>fireEvent.click(screen.getByText(text));
function duplicate(){
  fireEvent.click(screen.getByLabelText('Duplicar bloco selecionado'));
  change('Nome do bloco','Cópia');
}
function requestBody(){
  const details=screen.getByText('Dados da requisição').parentElement!;
  return JSON.parse(details.querySelector('pre')!.textContent!);
}

function inputs(keys:string,copy:boolean){
  const values:Record<string,string|number>={
    item:copy?2:0,quantity:copy?5:3,page:copy?4:1,size:copy?25:10,depth:copy?3:2,
    visibility:copy?'Interna':'Pública',email:copy?'copia@example.invalid':'original@example.invalid',
  };
  return Object.fromEntries(keys.split(' ').map(k=>[k,values[k]??'{{'+k+(copy?'B':'A')+'}}']));
}

it.each(adapters)('reopens two independently edited %s instances with the %s contract for %s',
  async(id,mode,operation,keys,extraKey)=>{
    const initial=initialGraph(id),view=mount(initial);
    const label=(key:string)=>getDraftDefinition(id)!.fields.find(f=>f.key===key)!.label;
    const first=inputs(keys,false),second=inputs(keys,true);
    const path=mode==='write'?'receipt':'data';
    const expected=(copy:boolean)=>({
      schemaVersion:1,blockId:id,operation,inputs:copy?second:first,extra:{[extraKey]:copy?'{{filtroB}}':'{{filtroA}}'},
    });
    for(const [key,value] of Object.entries(first))change(label(key),String(value));
    change('Salvar resultado em','retornoA');
    click('Revisar integração');
    const optional=screen.getByText(/^Parâmetro opcional/);
    fireEvent.click(optional);
    fireEvent.change(within(optional.parentElement!).getByRole('textbox'),{target:{value:'{{filtroA}}'}});
    click('Incluir nos campos adicionais');
    expect(requestBody()).toEqual(expected(false));
    change('Cenário do adaptador','success');
    change('Campo do retorno',path+'.reference');
    change('Salvar campo em','campoA');
    click('Adicionar ao mapeamento');

    const original=structuredClone(view.graph().nodes[0]!);
    duplicate();
    expect(screen.getByLabelText('Variável de destino 1')).toHaveValue('campoA');
    for(const [key,value] of Object.entries(second))change(label(key),String(value));
    change('Salvar resultado em','retornoB');
    change('Valor 1','{{filtroB}}');
    change('Campo de resposta 1',path+'.status');
    change('Variável de destino 1','campoB');
    click('Revisar integração');
    expect(requestBody()).toEqual(expected(true));
    expect(view.graph().nodes[0]).toEqual(original);
    expect(view.graph().edges).toEqual(initial.edges);
    expect(JSON.stringify(view.graph())).not.toContain('LAB-'+id.slice(4));
    const copy=view.graph().nodes.at(-1)!;
    expect(copy.id).not.toBe(original.id);
    const reopened=await reopen(view,initial);
    for(const [isCopy,node] of [[false,original],[true,copy]] as const){
      if(isCopy)fireEvent.click(screen.getByLabelText('Configurar Cópia'));
      const suffix=isCopy?'B':'A';
      const mapping={path:path+(isCopy?'.status':'.reference'),target:'campo'+suffix};
      expect(screen.getByLabelText('Salvar resultado em')).toHaveValue('retorno'+suffix);
      for(const [k,value] of Object.entries(isCopy?second:first))expect(screen.getByLabelText(label(k))).toHaveValue(String(value));
      expect(screen.getByLabelText('Nome do campo 1')).toHaveValue(extraKey);
      expect(screen.getByLabelText('Valor 1')).toHaveValue(isCopy?'{{filtroB}}':'{{filtroA}}');
      expect(screen.getByLabelText('Campo de resposta 1')).toHaveValue(mapping.path);
      expect(screen.getByLabelText('Variável de destino 1')).toHaveValue(mapping.target);
      click('Revisar integração');
      expect(screen.getByLabelText('Resposta fictícia em JSON')).toHaveValue('');
      expect(requestBody()).toEqual(expected(isCopy));
      const saved=reopened.graph().nodes.find(n=>n.id===node.id)!;
      expect(saved).toMatchObject({type:'unsupported',data:{trial:{op:'blocked'}}});
      expect(planConnector(saved.data)).toMatchObject({
        id,mode,operation,errors:[],target:'retorno'+suffix,body:expected(isCopy),mappings:[mapping],
      });
      if(mode==='write')expect(screen.queryByText('Preparar consulta HTTP')).toBeNull();
    }
    const blocked=validateAutomationGraph(reopened.graph()).filter(d=>d.code==='UNKNOWN_NODE_TYPE');
    expect(blocked.map(d=>d.nodeId)).toEqual(['one',copy.id]);
  });

it('reopens both JRC-062 captures with their own prompts, retry rules, destinations and no sample contact',async()=>{
  const initial=initialGraph('JRC-062'),view=mount(initial);
  const first={
    prompt:'Informe seu e-mail.',format:'email',variable:'emailA',remote:'enderecoA',
    attempts:'2',error:'Confira o e-mail.',
  };
  const second={
    prompt:'Como deseja ser chamado?',format:'text',variable:'nomeB',remote:'nomeContatoB',
    attempts:'4',error:'Digite seu nome.',
  };
  const fields={
    prompt:'Pergunta',format:'Formato da resposta',variable:'Salvar resposta em',remote:'Campo no RD Station',
    attempts:'Limite de tentativas',error:'Mensagem de resposta inválida',
  };
  const keys=Object.keys(fields) as Array<keyof typeof fields>;
  for(const key of keys)change(fields[key],first[key]);
  click('Revisar integração');
  change('Resposta fictícia do contato','amostra@example.invalid');
  expect(screen.getByText('amostra@example.invalid')).toBeInTheDocument();
  const original=structuredClone(view.graph().nodes[0]!);
  duplicate();
  for(const key of keys)change(fields[key],second[key]);
  const copy=view.graph().nodes.at(-1)!;
  expect(view.graph().nodes[0]).toEqual(original);
  expect(copy.id).not.toBe(original.id);
  for(const [source,port,target] of [
    ['Original','Sucesso','Cópia'],['Cópia','Sucesso','Fim'],['Cópia','Falha','Erro'],
  ]){
    fireEvent.click(screen.getByLabelText('Conectar '+source+' '+port));
    fireEvent.click(screen.getByLabelText('Configurar '+target));
  }
  const reopened=await reopen(view,initial);
  const graph=reopened.graph();
  expect(JSON.stringify(graph)).not.toContain('amostra@example.invalid');
  for(const [node,values,success] of [[original,first,copy.id],[copy,second,'ok']] as const){
    if(node.id===copy.id)fireEvent.click(screen.getByLabelText('Configurar Cópia'));
    for(const key of keys)expect(screen.getByLabelText(fields[key])).toHaveValue(values[key]);
    click('Revisar integração');
    expect(screen.getByLabelText('Resposta fictícia do contato')).toHaveValue('');
    expect(screen.queryByText('Dados da requisição')).toBeNull();
    expect(graph.nodes.find(n=>n.id===node.id)).toMatchObject({type:'unsupported',data:{trial:{op:'blocked'}}});
    const next=planLocalDraft(graph,node.id)!.next!;
    expect(next.nodes.find(n=>n.id===node.id)).toMatchObject({type:'input',data:{
      text:values.prompt,inputType:values.format,variable:values.variable,
      maxAttempts:Number(values.attempts),errorMessage:values.error,
    }});
    expect(next.edges.filter(e=>e.source===node.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({port:'next',target:success}),expect.objectContaining({port:'exhausted',target:'fail'}),
    ]));
  }
  expect(reopened.graph()).toBe(graph);
});

// These fields live outside blockDraftV1. Reopening must not drop them,
// inherit them on the other instance or silently send the menu text.
const storeOptions:Record<string,Record<string,string>>={
  'JRC-036':{product:'{{produto}}'},
  'JRC-037':{product:'PRODUTO-B'},
  'JRC-038':{menu:'Escolha uma categoria',all:'Todas as categorias',back:'Categorias anteriores'},
  'JRC-040':{product:'{{itemSelecionado}}'},
  'JRC-041':{menu:'Confira o catálogo',details:'Sim'},
  'JRC-042':{checkout:'checkoutB',total:'totalB'},
  'JRC-043':{message:'Consulte um produto',heading:'Produtos disponíveis',next:'Mais itens',back:'Página anterior',details:'Não'},
};
it.each(Object.entries(storeOptions))('isolates %s store options and blocks requests with unapplied menu text',async(id,options)=>{
  const initial=initialGraph(id);
  initial.nodes[0]!.data=connectorExample(id);
  const view=mount(initial);
  duplicate();
  const label=(key:string)=>draftOptionFields(id).find(f=>f.key===key)!.label;
  for(const [key,value] of Object.entries(options))change(label(key),value);
  const reopened=await reopen(view,initial);
  expect(reopened.graph().nodes[0]).toEqual(initial.nodes[0]);
  for(const key of Object.keys(options))expect(screen.getByLabelText(label(key))).toHaveValue('');
  fireEvent.click(screen.getByLabelText('Configurar Cópia'));
  for(const [key,value] of Object.entries(options))expect(screen.getByLabelText(label(key))).toHaveValue(value);
  click('Revisar integração');
  const copy=()=>reopened.graph().nodes.at(-1)!.data;
  const presentation=Object.entries(options).filter(([key])=>['menu','all','back','message','heading','next'].includes(key));
  if(presentation.length){
    expect(planConnector(copy())).toBeNull();
    expect(screen.queryByText('Dados da requisição')).toBeNull();
    expect(screen.queryByText('Preparar consulta HTTP')).toBeNull();
    const preview=screen.getByLabelText('Prévia dos textos da loja');
    for(const [,text] of presentation)expect(preview).toHaveTextContent(text);
    for(const [key] of presentation)change(label(key),'');
  }
  const request=requestBody();
  if(options.details)expect(request.inputs.details).toBe(id==='JRC-041');
  if(options.product)expect(request.inputs.product).toBe(options.product);
  for(const [key] of presentation)expect(request.inputs).not.toHaveProperty(key);
  if(id==='JRC-042'){
    expect(planConnector(copy())?.mappings).toEqual([
      {path:'data.checkout',target:'checkoutB'},{path:'data.total',target:'totalB'},
    ]);
    expect(JSON.stringify(request)).not.toMatch(/checkoutB|totalB/);
  }
  expect(reopened.graph().nodes[0]).toEqual(initial.nodes[0]);
});
