// @vitest-environment jsdom
import {useState} from 'react';
import {act,fireEvent,render,screen} from '@testing-library/react';
import {beforeAll,describe,expect,it} from 'vitest';
import {
  AUTOMATION_NODE_CATALOG_V1 as catalog,AutomationDefinitionV1Schema,AutomationGraphV1Schema,
  AutomationMediaAssetSchema,FlowScriptSchema,getNodeDefinition,runFlowScript,validateAutomationGraph,type FlowGraph,type FlowNode,
} from '@jrc/contracts';
import type {ApiClient} from '../api/client.js';
import {FlowCanvas} from '../flows/FlowCanvas.js';
import {getAutomation,saveAutomation} from './api.js';
import {readBlockDraft} from './block-draft.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {runChatbotTrial} from './chatbot-trial.js';
import type {ConversationActionTransport} from './conversation-api.js';

const organizationId='11111111-2222-4333-8444-555555555555';
const rootAutomationId='22222222-2222-4333-8444-555555555555';
const scope={organizationId,rootAutomationId};
const rootPath='/v1/automations/'+rootAutomationId;

// Only the HTTP boundary is local. Use the editor request, JSON wire image,
// contract and GET parser so reopening cannot reuse a reference to the canvas.
async function reload(graph:FlowGraph,revision=7){
  const definition=AutomationDefinitionV1Schema.parse({
    schemaVersion:1,id:rootAutomationId,organizationId,name:'Ensaio',description:'Teste local',
    lifecycleStatus:'DRAFT',draft:{revision,graph},activeVersion:null,updatedAt:'2026-12-28T12:00:00Z',
  });
  let stored='';
  const client={request:async(path:string,init?:RequestInit)=>{
    expect(path).toBe(rootPath);
    if(init?.method==='PUT'){
      const body=JSON.parse(String(init.body));
      expect(body).toEqual({name:'Ensaio',description:'Teste local',graph,revision});
      stored=JSON.stringify({...definition,draft:{revision:revision+1,graph:AutomationGraphV1Schema.parse(body.graph)}});
    }else expect(init?.method??'GET').toBe('GET');
    return JSON.parse(stored);
  }} as ApiClient;
  const saved=await saveAutomation(client,definition);
  expect(saved.draft.revision).toBe(revision+1);
  const reopened=await getAutomation(client,saved.id);
  expect(reopened).toEqual(saved);
  expect(reopened.draft.graph).toEqual(graph);
  return reopened.draft.graph;
}

const change=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const click=(label:string)=>fireEvent.click(screen.queryByLabelText(label)??screen.getByRole('button',{name:label}));
const routes=[
  {routeKey:'suporte',labels:{pt:'Suporte',en:'Support'},mode:'TEAM'},
  {routeKey:'comercial',labels:{pt:'Comercial',en:'Sales'},mode:'AGENT'},
];
const initial=(node:FlowNode):FlowGraph=>({
  nodes:[
    node,
    {id:'start',type:'start',label:'Entrada',data:{boxRoutes:routes},position:{x:0,y:0}},
    {id:'ok',type:'end',label:'Final',data:{},position:{x:940,y:0}},
    {id:'bad',type:'end',label:'Falha',data:{},position:{x:940,y:240}},
  ],
  edges:[{id:'start-next',source:'start',port:'next',target:node.id}],
});

function mount(first:FlowGraph){
  let latest=first;
  function Editor(){
    const [graph,set]=useState(first);
    return <FlowCanvas graph={graph} catalog={catalog} editable onChange={next=>{latest=next;set(next)}}
      handoffContext={context} subflowContext={context} aiContext={context} httpContext={context} actionContext={{transport}}/>;
  }
  return {...render(<Editor/>),current:()=>latest};
}

type Values=Record<string,string>;
type DraftCase={
  id:string;
  fields:Values;
  variable?:string;
  input:Values;
  result:string;
  choice?:string;
  setup?:()=>void;
};
const drafts:DraftCase[]=[
  {id:'JRC-003',variable:'Salvar intenção em',fields:{'Nome da intenção 1':'Suporte','Frases de exemplo 1':'ajuda','Taxa de confiança':'0,8'},
    input:{answer:'Preciso de ajuda',confidence:'0.95'},result:'Suporte',choice:'Suporte'},
  {id:'JRC-005',variable:'Salvar cartão escolhido em',fields:{'Título do cartão 1':'Guia','Texto do botão 1':'Ler',
    'Tipo do botão 1 do cartão 1':'Bloco','Bloco de destino 1 do cartão 1':'ok'},
    input:{choice:'1'},result:'1',choice:'Guia'},
  {id:'JRC-006',fields:{'Pergunta':'Qual foi sua nota?','Escala':'0 a 10','Limite de tentativas':'4'},
    input:{answer:'0',attempt:'4'},result:'0'},
  {id:'JRC-008',variable:'Salvar botão escolhido em',fields:{'Texto do botão 1':'Escolher','Valor 1':'aceito','Valor 2':'recusado','Aguardar e salvar resposta':'Sim'},
    input:{choice:'1'},result:'aceito',choice:'Escolher'},
  {id:'JRC-009',fields:{'Tipo de mídia':'Documento','Referência do arquivo':'{{arquivo}}','Legenda':'Resumo de {{assunto}}'},
    input:{'var:arquivo':'teste.pdf','var:assunto':'amostra',mime:'application/pdf'},result:'Confirmado'},
  {id:'JRC-015',fields:{'Nome do modelo':'modelo-lab','Instruções':'Resuma {{pedido}}','Direcionar pela intenção reconhecida':'Sim'},
    input:{'var:pedido':'amostra',intent:'prazo',allowedIntent:'prazo',answer:'Retorno fictício'},result:'Retorno fictício'},
  {id:'JRC-017',fields:{'Operação':'Indexar','Coleção de arquivos':'Manual','Referência do arquivo':'manual.pdf'},
    input:{collection:'Manual'},result:'Indexação simulada'},
  {id:'JRC-018',fields:{'Identificador da sessão':'sessaoB','Mensagem':'Responda a {{nome}}'},
    input:{session:'sessaoB','var:nome':'Visitante',answer:'Retorno fictício'},result:'Retorno fictício'},
  {id:'JRC-019',fields:{'Remetente':'Exemplo','Destinatário':'{{numero}}','Mensagem':'Status {{estado}}'},
    input:{'var:numero':'+'+'1'.repeat(9),'var:estado':'amostra'},result:'Confirmado'},
  {id:'JRC-020',fields:{'Destinatário':'{{destino}}','Assunto':'Aviso','Formato da mensagem':'HTML','Corpo do e-mail':'<b>{{nome}}</b>'},
    input:{'var:destino':'destino@example.invalid','var:nome':'Visitante'},result:'Confirmado'},
  {id:'JRC-022',fields:{'Identificador do Webchat':'web-lab','Contato da conversa':'contatoB','Permitir retomada da sessão identificada':'Sim'},
    input:{source:'web-lab',contact:'contatoB'},result:'contatoB'},
  {id:'JRC-023',fields:{'Endereço da página':'{{pagina}}','Exibir botão de fechar':'Não','Mensagem de envio do link':'Veja seu pedido'},
    input:{'var:pagina':'https://portal.example.invalid/lab',navigation:'Voltar'},result:'Voltar'},
  {id:'JRC-025',fields:{'Identificador da sessão':'sessaoB','Tempo limite em segundos':'25','Resumo do atendimento':'Revisar {{pedido}}'},
    input:{session:'sessaoB','var:pedido':'amostra',receipt:'Retorno recebido'},result:'Retorno recebido'},
  {id:'JRC-026',fields:{'Identificador do WhatsApp':'contato-opaco','Contato da conversa':'contatoB'},
    input:{source:'contato-opaco',contact:'contatoB'},result:'contatoB'},
  {id:'JRC-030',fields:{'Canal':'Webchat','Modelo de mensagem':'pedido','Mensagem':'Veja {{codigo}}'},
    input:{channel:'Webchat',template:'pedido','var:codigo':'amostra'},result:'Confirmado'},
  {id:'JRC-032',fields:{'Bot de destino':'Laboratório','Ponto de entrada':'iniciar','Exportar variáveis':'Sim',
    'Nome do campo 1':'protocolo','Valor 1':'{{pedido}}'},setup:()=>click('Adicionar campo'),
    input:{bot:'Laboratório',entry:'iniciar',allowed:'pedido','var:pedido':'amostra'},result:'Aceito'},
];

it.each(drafts)('$id reopens an independent copy with its own settings, destination and local result',async test=>{
  const source=initial({id:'original',type:'unsupported',label:'Original',position:{x:300,y:0},data:connectorExample(test.id)});
  const before=structuredClone(source);
  const view=mount(source);
  change('Destino Sucesso','bad');
  click('Duplicar bloco selecionado');
  const id=view.current().nodes.at(-1)!.id;
  expect(view.current().edges.some(edge=>edge.source===id)).toBe(false);
  test.setup?.();
  const fields={...test.fields,[test.variable??'Salvar resultado em']:'resultado_copia'};
  for(const [label,value] of Object.entries(fields))change(label,value);
  const destination='Destino '+(test.choice??'Sucesso');
  change(destination,'ok');
  const edited=view.current();
  view.unmount();

  const graph=await reload(edited);
  expect(source).toEqual(before);
  expect(graph.nodes.slice(0,-1)).toEqual(before.nodes);
  expect(graph.edges).toContainEqual(expect.objectContaining({source:'original',port:'success',target:'bad'}));
  const copy=graph.nodes.find(node=>node.id===id)!;
  expect(readBlockDraft(copy.data)).toMatchObject({id:test.id,values:{variable:'resultado_copia'}});
  expect(validateAutomationGraph(graph)).toContainEqual(expect.objectContaining({nodeId:id,code:'UNKNOWN_NODE_TYPE'}));

  const reopened=mount(graph);
  expect(screen.getByLabelText(test.variable??'Salvar resultado em')).toHaveValue('resultado');
  click('Configurar Original (cópia)');
  for(const [label,value] of Object.entries(fields))expect(screen.getByLabelText(label),label).toHaveValue(value);
  expect(screen.getByLabelText(destination)).toHaveValue('ok');
  const result=runChatbotTrial(copy.data,test.input);
  expect(result.details,result.message).toMatchObject({resultado_copia:test.result});
  expect(graph.edges).toContainEqual(expect.objectContaining({source:id,port:result.port,target:'ok'}));
  expect(reopened.current()).toEqual(edited);
  reopened.unmount();
});

it('JRC-003 resolves the same intent ID by source node after reordering one copy across two revisions',async()=>{
  const source=initial({id:'original',type:'unsupported',label:'Original',position:{x:300,y:0},data:connectorExample('JRC-003')});
  const first=mount(source);
  change('Destino LAB A','bad');
  click('Duplicar bloco selecionado');
  change('Destino LAB A','ok');
  change('Salvar intenção em','grupo');
  const copyId=first.current().nodes.at(-1)!.id;
  first.unmount();

  const previous=await reload(first.current());
  const second=mount(previous);
  click('Configurar Original (cópia)');
  click('Mover intenção 1 para baixo');
  change('Nome da intenção 2','Vendas');
  change('Frases de exemplo 2','cotação');
  fireEvent.click(screen.getByText('Testar bloco localmente'));
  change('Frase de teste','Preciso de uma cotação para a amostra');
  click('Simular bloco');
  expect(screen.getByText('Destino simulado · Final')).toBeVisible();
  click('Configurar Original');
  expect(screen.getByLabelText('Frase de teste')).toHaveValue('');
  expect(screen.getByLabelText('Destino LAB A')).toHaveValue('bad');
  expect(screen.getByLabelText('Nome da intenção 1')).toHaveValue('LAB A');
  second.unmount();

  const latest=await reload(second.current(),8);
  expect(JSON.stringify(latest)).not.toContain('para a amostra');
  expect(latest.nodes[0]).toEqual(source.nodes[0]);
  expect(latest.edges).toEqual(previous.edges);
  expect(latest.edges).toContainEqual(expect.objectContaining({source:copyId,port:'draft-lab-A',target:'ok'}));
  const reopened=mount(latest);
  click('Configurar Original (cópia)');
  expect(screen.getByLabelText('Nome da intenção 2')).toHaveValue('Vendas');
  expect(screen.getByLabelText('Destino Vendas')).toHaveValue('ok');
  expect(screen.getByLabelText('Frase de teste')).toHaveValue('');
  expect(runChatbotTrial(latest.nodes.at(-1)!.data,{answer:'cotação'})).toMatchObject({port:'draft-lab-A',details:{grupo:'Vendas'}});
  reopened.unmount();
});

it('JRC-017 saves distinct projections and drops only the removed mapping on the next revision',async()=>{
  const source=initial({id:'original',type:'unsupported',label:'Original',position:{x:300,y:0},data:connectorExample('JRC-017')});
  const first=mount(source);
  click('Adicionar mapeamento');
  change('Campo de resposta 1','dados.titulo');
  change('Variável de destino 1','titulo');
  click('Duplicar bloco selecionado');
  change('Campo de resposta 1','dados.resumo');
  change('Variável de destino 1','resumo');
  first.unmount();
  const previous=await reload(first.current());
  const mappings=(node:FlowNode)=>planConnector(node.data)?.mappings;
  expect(mappings(previous.nodes[0]!)).toEqual([{path:'dados.titulo',target:'titulo'}]);
  expect(mappings(previous.nodes.at(-1)!)).toEqual([{path:'dados.resumo',target:'resumo'}]);
  const second=mount(previous);
  click('Configurar Original (cópia)');
  expect(screen.getByLabelText('Variável de destino 1')).toHaveValue('resumo');
  click('Remover mapeamento 1');
  second.unmount();
  const latest=await reload(second.current(),8);
  expect(mappings(latest.nodes.at(-1)!)).toEqual([]);
  expect(mappings(latest.nodes[0]!)).toEqual([{path:'dados.titulo',target:'titulo'}]);
  expect(mappings(previous.nodes.at(-1)!)).toEqual([{path:'dados.resumo',target:'resumo'}]);
});

// Catalogs contain only synthetic references. No transport for writes, files,
// workflow execution or publication is registered.
const child='33333333-3333-4333-8444-555555555555';
const channel='44444444-4444-4333-8444-555555555555';
const context={...scope,client:{request:async(path:string)=>{
  const page={schemaVersion:1,scope,nextCursor:null};
  if(path==='/v1/meta-onboarding')return {connections:[]};
  if(path.startsWith(rootPath+'/subflow-catalog?'))return {...page,data:[2,3].map(version=>({
    automationId:child,name:'Grupo de teste',version,checksum:'d'.repeat(64),runtimeStateVersion:2,
  }))};
  if(path.startsWith(rootPath+'/ai-credentials?')||path.startsWith(rootPath+'/http-credentials?'))
    return {...page,data:[]};
  throw Error('Unexpected catalog request '+path);
}} as ApiClient};
const assets=[
  ['image','image/png','imagem.png'],['video','video/mp4','video.mp4'],
  ['audio','audio/ogg','voz.ogg'],['document','application/pdf','guia.pdf'],
].map(([kind,mimeType,name],index)=>AutomationMediaAssetSchema.parse({
  schemaVersion:1,scope:{...scope,channelId:channel},id:'55555555-5555-4333-8444-55555555555'+index,
  revision:index+2,status:'READY',name,kind,mimeType,byteSize:5,
}));
const supported={state:'SUPPORTED' as const,reason:null};
const refuse=async()=>{throw Error('Unexpected media write')};
const transport:ConversationActionTransport={
  ...scope,listChannels:async()=>[{id:channel,name:'Caixa de teste'}],
  actionCatalog:async channelId=>({
    schemaVersion:1,scope:{...scope,channelId},profile:'STANDALONE',data:[],nextCursor:null,
    capabilities:{tag:supported,attribute:supported,note:supported,resolve:supported,media:supported},
  }),
  mediaCatalog:async()=>assets,saveResource:refuse,uploadMedia:refuse,revokeMedia:refuse,
};

type NativeCase={
  id:string;
  type:string;
  fields:Values;
  expected:Record<string,unknown>;
  route?:[string,string];
};
function media(id:string,index:number):NativeCase{
  const asset=assets[index]!;
  const voice=asset.kind==='audio';
  return {id,type:'media',fields:{
    'Caixa da ação':channel,'Arquivo privado':asset.id,
    [voice?'Resposta alternativa em texto':'Legenda']:asset.name+' {{referencia}}','Variável de resultado':'entrega',
  },expected:{mediaId:asset.id,mediaRevision:index+2,channelId:channel,target:'entrega',...(voice?{voice:true}:{})}};
}
const natives:NativeCase[]=[
  {id:'JRC-001',type:'message',fields:{Mensagem:'Olá, {{nome}}!'},expected:{text:'Olá, {{nome}}!'}},
  {id:'JRC-002',type:'menu',fields:{'Mensagem do menu':'Escolha, {{nome}}','Variável':'opcao','Texto da opção 1':'Sim','Texto da opção 2':'Não','Destino Opção 2':'bad'},
    expected:{variable:'opcao',options:[{value:'1',label:'Sim'},{value:'2',label:'Não'}]},route:['option-2','bad']},
  {id:'JRC-004',type:'input',fields:{'Pergunta':'Como se chama?','Variável':'pessoa'},
    expected:{variable:'pessoa',text:'Como se chama?'}},
  {id:'JRC-007',type:'delay',fields:{'Segundos':'35','Mensagem durante a espera':'Aguarde, {{nome}}'},
    expected:{seconds:35,timerMessagesV1:{waiting:'Aguarde, {{nome}}'}}},
  {id:'JRC-010',type:'input',fields:{'Tipo de resposta':'image','Variável':'foto','Tentativas máximas':'4'},
    expected:{inputConfigVersion:3,inputType:'image',variable:'foto',maxAttempts:4}},
  media('JRC-011',0),media('JRC-012',1),media('JRC-013',2),media('JRC-014',3),
  {id:'JRC-016',type:'ai-generate',fields:{'Conteúdo de IA':'Resuma {{pedido}}','Guardar resposta na variável':'resumo'},
    expected:{content:'Resuma {{pedido}}',target:'resumo',credentialId:''}},
  {id:'JRC-021',type:'handoff',fields:{'Departamento deste encaminhamento':'comercial'},
    expected:{handoffVersion:3,routeKey:'comercial'}},
  {id:'JRC-024',type:'whatsapp-flow',fields:{'ID do Flow':'42','Tela inicial':'ENTRADA','Mensagem de abertura':'Veja o formulário',
    'Campo recebido':'pedido','Salvar na variável':'pedidoRecebido'},expected:{flowId:'42',screen:'ENTRADA',responseField:'pedido',variable:'pedidoRecebido',connectionId:''}},
  {id:'JRC-027',type:'http',fields:{'Endereço HTTPS da consulta':'https://api.example.invalid/pedidos',
    'Conteúdo da resposta em caso de sucesso':'body','Guardar resposta na variável':'dados','Tempo limite da consulta (ms)':'4900'},
    expected:{method:'GET',responseMode:'body',target:'dados',timeoutMs:4900}},
  {id:'JRC-028',type:'http',fields:{'Método HTTP':'POST','Conteúdo da resposta em caso de sucesso':'selected','Guardar código HTTP na variável':'codigo'},
    expected:{method:'POST',httpConfigVersion:2,responseMode:'selected',target:'codigo',responseFields:[{path:'data.estado',target:'situacao'}],retryAttempts:0}},
  {id:'JRC-029',type:'variable',fields:{'Operação':'translate','Resposta da opção 1':'Manhã','Salvar resultado em':'periodo'},
    expected:{variable:'periodo',scriptV1:{op:'translate',values:['Manhã'],variable:'periodo'}}},
  {id:'JRC-031',type:'redirect',fields:{'Bloco de destino':'ok'},expected:{},route:['next','ok']},
  {id:'JRC-033',type:'subflow',fields:{'Automação publicada do subfluxo':child,'Versão publicada do subfluxo':'2','Tempo limite do subfluxo (ms)':'5100'},
    expected:{automationId:child,version:2,timeoutMs:5100}},
  {id:'JRC-034',type:'condition',fields:{'Nome do campo personalizado':'total','Comparação':'gte','Valor':'0'},
    expected:{field:'total',operator:'gte',value:'0'}},
  {id:'JRC-035',type:'annotation',fields:{'Texto da anotação':'Revisar retorno','Cor da anotação':'#4a8fdd','Referência visual':'ok'},
    expected:{text:'Revisar retorno',color:'#4a8fdd',linkedNodeId:'ok'}},
];

function openScript(){
  // jsdom does not implement the modal methods. Keep the shim on this dialog.
  const dialog=screen.getByLabelText('Editor de script') as HTMLDialogElement;
  dialog.showModal=()=>{dialog.open=true};
  dialog.close=()=>{dialog.open=false};
  click('Editar script');
}

describe('native chatbot and WhatsApp preview drafts',()=>{
  const seeds=new Map<string,FlowNode>();
  beforeAll(()=>{
    const graph=initial({id:'anchor',type:'message',label:'Texto base',data:{text:'Inicial'},position:{x:320,y:0}});
    let inserted:FlowNode|undefined;
    const view=render(<FlowCanvas graph={graph} catalog={catalog} editable handoffContext={context}
      onChange={value=>{inserted=value.nodes.at(-1)}}/>);
    click('Abrir categorias');
    for(const {id} of natives){
      const button=view.container.querySelector<HTMLButtonElement>('[data-block-id="'+id+'"]');
      expect(button,id).toBeEnabled();
      fireEvent.click(button!);
      if(inserted)seeds.set(id,inserted);
      inserted=undefined;
    }
    view.unmount();
  });

  it.each(natives)('$id isolates edits from the source and restores the saved controls',async test=>{
    const seed=seeds.get(test.id)!;
    expect(seed.type).toBe(test.type);
    const source=initial({...structuredClone(seed),id:'original',label:'Original'});
    const before=structuredClone(source);
    const view=mount(source);
    await act(async()=>{click('Duplicar bloco selecionado')});
    if(test.id==='JRC-029')openScript();
    for(const [label,value] of Object.entries(test.fields)){
      if(label==='Resposta alternativa em texto')fireEvent.click(screen.getByLabelText('Usar como resposta de voz'));
      expect(screen.getByLabelText(label),label).toBeEnabled();
      await act(async()=>{change(label,value)});
    }
    if(test.id==='JRC-028'){
      change('Resposta fictícia em JSON','{"data":{"estado":"somente na amostra"}}');
      change('Campo do retorno','data.estado');
      change('Salvar campo em','situacao');
      click('Adicionar ao mapeamento');
    }
    if(test.id==='JRC-029')click('Aplicar ao bloco');
    const edited=view.current();
    view.unmount();
    const graph=await reload(edited);
    expect(source).toEqual(before);
    expect(graph.nodes.slice(0,-1)).toEqual(before.nodes);
    expect(graph.nodes).toHaveLength(before.nodes.length+1);
    const copy=graph.nodes.at(-1)!;
    expect(copy.id).not.toBe('original');
    expect(copy.type).toBe(test.type);
    const data=copy.type==='delay'?getNodeDefinition('delay',1)!.schema.parse(copy.data):copy.data;
    expect(data).toMatchObject(test.expected);
    expect(graph.edges.filter(edge=>edge.source===copy.id)).toEqual(test.route?
      [expect.objectContaining({port:test.route[0],target:test.route[1]})]:[]);
    if(test.id==='JRC-004'){
      expect(copy.data).not.toHaveProperty('formGroupV1');
      expect(graph.nodes[0]!.data.formGroupV1).toBe('form-1');
    }
    const reopened=mount(graph);
    await act(async()=>{click('Configurar Original (cópia)')});
    if(test.id==='JRC-029'){
      expect(runFlowScript(FlowScriptSchema.parse(copy.data.scriptV1),'1','','')).toBe('Manhã');
      openScript();
    }
    for(const [label,value] of Object.entries(test.fields)){
      const input=screen.getByLabelText(label);
      expect(input,label).toHaveValue(input.getAttribute('type')==='number'?Number(value):value);
    }
    if(test.id==='JRC-028'){
      expect(JSON.stringify(graph)).not.toContain('somente na amostra');
      expect(screen.getByLabelText('Resposta fictícia em JSON')).toHaveValue('');
    }
    expect(reopened.current()).toEqual(edited);
    reopened.unmount();
  });
});
