// @vitest-environment jsdom
import {useState} from 'react';
import {describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor,act} from '@testing-library/react';
import type {FlowNode} from '@jrc/contracts';
import type {ApiClient} from '../../api/client.js';
import {HttpQueryEditor} from './HttpQueryEditor.js';
import {HttpSimulationControl} from '../HttpSimulationControl.js';
const org='11111111-1111-4111-8111-111111111111',root='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const row={id,name:'ERP da empresa',type:'BEARER',revision:3,allowedOrigins:['https://api.example.test']};
const page=(data=[row],nextCursor:string|null=null)=>({schemaVersion:1,scope:{organizationId:org,rootAutomationId:root},data,nextCursor});
const config={httpConfigVersion:1,method:'GET',url:'https://api.example.test/lookup',queryParameters:{},credentialId:'',target:'result',timeoutMs:5000,maxResponseBytes:32768,retryAttempts:0};
const node=(data:Record<string,unknown>):FlowNode=>({id:'query',type:'http',label:'Consulta',position:{x:0,y:0},data});
function harness(request:ReturnType<typeof vi.fn>,initial:Record<string,unknown>=config,editable=true){const changed=vi.fn(),client={request} as unknown as ApiClient;
 function Harness(){const [data,setData]=useState(initial);return <HttpQueryEditor node={node(data)} editable={editable} client={client} organizationId={org} rootAutomationId={root} onChange={next=>{changed(next);setData(next);}}/>;}return{...render(<Harness/>),changed};}
describe('HTTP query configuration and simulation controls',()=>{
 it('selects credentials by name and pins revision without token, UUID input or invented defaults',async()=>{
  const request=vi.fn().mockResolvedValue(page()),{changed}=harness(request);expect(screen.getByRole('combobox',{name:'Credencial da consulta'})).toBeDisabled();
  await waitFor(()=>expect(screen.getByRole('combobox',{name:'Credencial da consulta'})).toBeEnabled());fireEvent.change(screen.getByRole('combobox',{name:'Credencial da consulta'}),{target:{value:id}});
  expect(changed.mock.lastCall?.[0]).toEqual({...config,credentialId:id,credentialRevision:3});expect(screen.queryByLabelText(/UUID|token|ID da credencial/i)).not.toBeInTheDocument();expect(screen.getByText(/https:\/\/api.example.test/)).toBeVisible();
  expect(request.mock.calls[0]![0]).toBe(`/v1/automations/${root}/http-credentials?pageSize=200`);
 });
 it('pages and reloads metadata without truncation or rewriting stale selected revisions',async()=>{
  const request=vi.fn().mockResolvedValueOnce(page([row],'next')).mockResolvedValueOnce(page([{...row,id:root,name:'Outro ERP'}])).mockResolvedValueOnce(page([{...row,revision:4}]));
  const {changed}=harness(request,{...config,credentialId:id,credentialRevision:3});fireEvent.click(await screen.findByRole('button',{name:'Carregar mais credenciais'}));await screen.findByRole('option',{name:/Outro ERP/});
  fireEvent.click(screen.getByRole('button',{name:'Atualizar credenciais'}));expect(await screen.findByRole('alert')).toHaveTextContent('desatualizada');expect(changed).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox',{name:'Credencial da consulta'}),{target:{value:id}});expect(changed.mock.lastCall?.[0].credentialRevision).toBe(4);
 });
 it('rejects a catalog from another organization',async()=>{
  harness(vi.fn().mockResolvedValue({...page(),scope:{organizationId:root,rootAutomationId:root}}));expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
 });
 it('explains how to configure a credential whose allowed origins are missing',async()=>{
  harness(vi.fn().mockResolvedValue(page([{...row,allowedOrigins:[]} ])),{...config,credentialId:id,credentialRevision:3});expect(await screen.findByRole('alert')).toHaveTextContent('em Credenciais e atualize este catálogo');
 });
 it('ignores a late response after organization/root context changes',async()=>{
  let finish!:(data:unknown)=>void;const request=vi.fn().mockImplementation(()=>new Promise(resolve=>{finish=resolve;})),changed=vi.fn(),client={request} as unknown as ApiClient;
  const view=render(<HttpQueryEditor node={node(config)} editable={true} client={client} organizationId={org} rootAutomationId={root} onChange={changed}/>);
  view.rerender(<HttpQueryEditor node={node(config)} editable={false} client={client} organizationId={root} rootAutomationId={id} onChange={changed}/>);
  await act(async()=>{finish(page());});expect(screen.queryByRole('option',{name:/ERP da empresa/})).not.toBeInTheDocument();expect(changed).not.toHaveBeenCalled();
 });
 it('preserves historical mutations and read-only configuration until explicit conversion',()=>{
  const request=vi.fn(),{changed}=harness(request,{method:'POST',url:'https://api.example.test/legacy',body:{value:1}},false);expect(request).not.toHaveBeenCalled();expect(changed).not.toHaveBeenCalled();expect(screen.getByText(/configuração histórica/)).toBeVisible();expect(screen.getByRole('button',{name:'Configurar consulta HTTPS'})).toBeDisabled();
 });
 it('edits query values separately from the static URL and explains a disallowed destination',async()=>{
  const {changed}=harness(vi.fn().mockResolvedValue(page()),{...config,credentialId:id,credentialRevision:3});await waitFor(()=>expect(screen.getByRole('button',{name:'Adicionar parâmetro de consulta'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Adicionar parâmetro de consulta'}));fireEvent.change(screen.getByLabelText('Valor do parâmetro 1'),{target:{value:'{{message}}'}});expect(changed.mock.lastCall?.[0].queryParameters).toEqual({parametro1:'{{message}}'});
  fireEvent.change(screen.getByLabelText('Endereço HTTPS da consulta'),{target:{value:'https://other.test/lookup'}});expect(screen.getByRole('alert')).toHaveTextContent('destino não está permitido');
 });
 it('emits an explicit bounded synthetic result for the exact node without requesting a service',()=>{
  const respond=vi.fn();render(<HttpSimulationControl nodeId="query" disabled={false} onResponse={respond}/>);
  fireEvent.change(screen.getByLabelText('Corpo da resposta fictícia'),{target:{value:'{"ok":true}'}});fireEvent.click(screen.getByRole('button',{name:'Usar resposta fictícia no teste'}));
  expect(respond).toHaveBeenCalledWith({type:'HTTP_RESPONSE',nodeId:'query',outcome:'success',status:200,body:'{"ok":true}'});expect(screen.getByText(/Nenhuma requisição/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Corpo da resposta fictícia'),{target:{value:'é'.repeat(16385)}});expect(screen.getByRole('button',{name:'Usar resposta fictícia no teste'})).toBeDisabled();
 });
 it('does not require status/body for synthetic timeout or unknown outcomes',()=>{
  const respond=vi.fn();render(<HttpSimulationControl nodeId="query" disabled={false} onResponse={respond}/>);fireEvent.change(screen.getByLabelText('Resultado fictício'),{target:{value:'timeout'}});fireEvent.click(screen.getByRole('button',{name:'Usar resposta fictícia no teste'}));expect(respond).toHaveBeenCalledWith({type:'HTTP_RESPONSE',nodeId:'query',outcome:'timeout'});
 });
});

describe('API v2 · conexão por credencial',()=>{
 const base={...row,baseUrl:'https://api.example.test/erp/v1'};
 const other={...row,id:root,name:'Outra API',baseUrl:'https://other.test/v2',allowedOrigins:['https://other.test']};
 const endpoint=base.baseUrl+'/pedidos';
 const initial={...config,url:endpoint,credentialId:id,credentialRevision:3,method:'POST',httpConfigVersion:2,
  queryParameters:{page:'1'},headers:{'accept-language':'pt-BR'},bodyJson:'{"ref":"{{pedido}}"}',responseMode:'body'};
 const catalog=(...rows:(typeof row&{baseUrl?:string})[])=>vi.fn().mockResolvedValue({...page(),data:rows});
 const select=(credentialId:string)=>fireEvent.change(screen.getByLabelText('Credencial da consulta'),{target:{value:credentialId}});
 const url=()=>screen.getByLabelText('Endereço HTTPS da consulta');
 it('preenche a base com caminho só após a escolha explícita e orienta sobre a operação',async()=>{
  const request=catalog(base),{changed}=harness(request,{...config,url:''});
  await screen.findByRole('option',{name:/ERP da empresa/});
  expect(changed).not.toHaveBeenCalled();
  expect(screen.queryByText(/KSYS|Bem-te-vi|n8n|CPF|TenantId|Usar destino e contato/i)).toBeNull();
  expect([...screen.getByLabelText<HTMLSelectElement>('Método HTTP').options].map(o=>o.value)).toEqual(['GET','POST','PUT','PATCH']);
  select(id);
  expect(changed).toHaveBeenCalledExactlyOnceWith({...config,url:base.baseUrl,credentialId:id,credentialRevision:3});
  expect(url()).toHaveValue(base.baseUrl);
  fireEvent.change(url(),{target:{value:endpoint}});
  select(id);
  expect(changed.mock.lastCall?.[0].url).toBe(endpoint);
  expect(request).toHaveBeenCalledOnce();
 });
 it('preserva a operação e os dados ao recarregar e atualizar a revisão da mesma credencial',async()=>{
  const {changed}=harness(catalog({...base,revision:4}),initial);
  await screen.findByRole('option',{name:/ERP da empresa/});
  expect(changed).not.toHaveBeenCalled();
  expect(url()).toHaveValue(endpoint);
  fireEvent.click(screen.getByRole('button',{name:'Usar revisão atual'}));
  expect(changed).toHaveBeenCalledExactlyOnceWith({...initial,credentialRevision:4});
 });
 it.each([other,{...base,id:root,name:'Outra API',baseUrl:base.baseUrl+'0'}])('confirma a troca de destino para $baseUrl e mantém o restante do bloco',async next=>{
  const {changed}=harness(catalog(base,next),initial);
  await screen.findByRole('option',{name:/Outra API/});
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try{
   select(root);
   expect(changed).not.toHaveBeenCalled();
   expect(url()).toHaveValue(endpoint);
   select(root);
   expect(changed).toHaveBeenCalledExactlyOnceWith({...initial,credentialId:root,url:next.baseUrl});
  }finally{confirm.mockRestore()}
 });
 it('limpa a URL anterior com confirmação quando o próximo destino não tem base',async()=>{
  const {changed}=harness(catalog(base,{...row,id:root,name:'Outra API',allowedOrigins:other.allowedOrigins}),initial);
  await screen.findByRole('option',{name:/Outra API/});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{select(root);expect(confirm).toHaveBeenCalledOnce();expect(changed.mock.lastCall?.[0].url).toBe('')}
  finally{confirm.mockRestore()}
 });
 it('confere o caminho autorizado e omite a prévia fora da base',async()=>{
  harness(catalog(base),initial);
  await screen.findByRole('option',{name:/ERP da empresa/});
  for(const invalid of [base.baseUrl+'0',base.baseUrl+'/../admin',base.baseUrl+'/clientes?q=1',base.baseUrl.replace('https:','http:')]){
   fireEvent.change(url(),{target:{value:invalid}});
   expect(screen.getByRole('alert')).toHaveTextContent(/HTTPS|permitid|URL base/);
   expect(screen.queryByLabelText('Prévia da URL')).not.toBeInTheDocument();
  }
 });
 it('monta uma prévia fictícia sem consultar a API, persistir dados de teste ou exibir os valores do parâmetro',async()=>{
  const request=catalog(base),{changed}=harness(request,{...config,url:endpoint,credentialId:id,credentialRevision:3,
   queryParameters:{q:'{{busca}}',ref:'FICTICIO_NAO_COPIAR'}});
  await screen.findByRole('option',{name:/ERP da empresa/});
  fireEvent.click(screen.getByText('Prévia da requisição'));
  expect(screen.getByLabelText('Prévia da URL')).toHaveTextContent('GET '+endpoint+'?q=exemplo&ref=exemplo');
  expect(request).toHaveBeenCalledOnce();
  expect(changed).not.toHaveBeenCalled();
 });
 it('aceita planos Basic Plus em parâmetros e JSON sem liberar credenciais Basic',async()=>{
  const {changed}=harness(catalog(base),initial);
  await screen.findByRole('option',{name:/ERP da empresa/});
  const value='Basic Plus',bodyJson=JSON.stringify({plano:value});
  fireEvent.change(screen.getByLabelText('Valor do parâmetro 1'),{target:{value}});
  fireEvent.change(screen.getByLabelText('Corpo JSON'),{target:{value:bodyJson}});
  expect(changed.mock.lastCall?.[0]).toMatchObject({queryParameters:{page:value},bodyJson});
  changed.mockClear();
  const authorization='Basic '+btoa('usuario:exemplo');
  fireEvent.change(screen.getByLabelText('Valor do parâmetro 1'),{target:{value:authorization}});
  fireEvent.change(screen.getByLabelText('Corpo JSON'),{target:{value:JSON.stringify({plano:authorization})}});
  expect(screen.getByRole('alert')).toHaveTextContent(/Credenciais/);
  expect(changed).not.toHaveBeenCalled();
 });
 it('evita salvar autenticação em parâmetros, URL ou corpo do bloco',async()=>{
  const {changed}=harness(catalog(base),initial);
  await screen.findByRole('option',{name:/ERP da empresa/});
  for(const [field,value] of [['Nome do parâmetro 1','api_key'],['Valor do parâmetro 1','Bearer valor-falso'],
    ['Endereço HTTPS da consulta','https://nome:senha@api.example.test/erp/v1'],
    ['Corpo JSON','{"headers":{"Authorization":"Bearer valor-falso"}}']] as const){
   fireEvent.change(screen.getByLabelText(field),{target:{value}});
   expect(screen.getByRole('alert')).toHaveTextContent(/Credenciais/);
  }
  expect(changed).not.toHaveBeenCalled();
 });
 it('mantém perfis anteriores em POST sem sugerir um fornecedor em novas gravações',async()=>{
  const {changed}=harness(catalog(base),{...initial,requestProfile:'DOCUMENT'});
  await screen.findByRole('option',{name:/ERP da empresa/});
  expect(screen.getByText(/DOCUMENT/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Guardar resposta na variável'),{target:{value:'dados'}});
  expect(changed.mock.lastCall?.[0]).toEqual({...initial,requestProfile:'DOCUMENT',target:'dados'});
 });
 it.each(['POST','PUT','PATCH'])('usa um corpo JSON genérico em %s sem perfis nem repetição',async method=>{
  const {changed}=harness(catalog(base),{...config,url:endpoint,credentialId:id,credentialRevision:3,retryAttempts:2});
  await screen.findByRole('option',{name:/ERP da empresa/});
  fireEvent.change(screen.getByLabelText('Método HTTP'),{target:{value:method}});
  expect(changed.mock.lastCall?.[0]).toMatchObject({method,url:endpoint,httpConfigVersion:2,bodyJson:'{}',headers:{},retryAttempts:0});
  expect(changed.mock.lastCall?.[0]).not.toHaveProperty('requestProfile');
  expect(screen.queryByText(/KSYS|Bem-te-vi|n8n|CPF|TenantId|Usar destino e contato/i)).toBeNull();
 });
});

it('edits the API v2 JSON profile and disables automatic mutation retries',async()=>{
 const {changed}=harness(vi.fn().mockResolvedValue(page()))
 await screen.findByText(/ERP da empresa/)
 fireEvent.change(screen.getByLabelText('Método HTTP'),{target:{value:'POST'}})
 fireEvent.change(screen.getByLabelText('Corpo JSON'),{target:{value:'{"text":"{{message}}"}'}})
 fireEvent.change(screen.getByLabelText('Accept-Language'),{target:{value:'pt-BR'}})
 expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({httpConfigVersion:2,method:'POST',bodyJson:'{"text":"{{message}}"}',headers:{'accept-language':'pt-BR'},retryAttempts:0}))
 expect(screen.getByLabelText('Novas tentativas de consulta')).toBeDisabled()
})
describe('API v2 · corpo e prévia com valores fictícios',()=>{
 const post={...config,method:'POST',httpConfigVersion:2,headers:{},bodyJson:'{}'};
 const edit=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
 const preview=()=>fireEvent.click(screen.getByRole('button',{name:'Visualizar payload'}));
 const open=()=>fireEvent.click(screen.getByText('Testar corpo JSON'));
 it('insere uma variável no objeto vazio e no cursor e mantém POST, cabeçalhos e versão',async()=>{
  const {changed}=harness(vi.fn().mockResolvedValue(page()),post);
  await screen.findByText(/ERP da empresa/);
  const insert=screen.getByRole('button',{name:'Inserir variável'});
  edit('Variável do corpo','cliente.nome');
  fireEvent.click(insert);
  const body=screen.getByLabelText('Corpo JSON') as HTMLTextAreaElement;
  expect(JSON.parse(body.value)).toEqual({'cliente.nome':'{{cliente.nome}}'});
  edit('Corpo JSON','{"texto":"Olá, !"}');
  body.setSelectionRange(15,15);
  edit('Variável do corpo','message');
  fireEvent.click(insert);
  expect(JSON.parse(body.value)).toEqual({texto:'Olá, {{message}}!'});
  expect(changed.mock.lastCall?.[0]).toEqual({...post,bodyJson:body.value});
  body.setSelectionRange(2,4);
  edit('Variável do corpo','novo');
  const edits=changed.mock.calls.length;
  fireEvent.click(insert);
  expect(screen.getByRole('status')).toHaveTextContent('As chaves são fixas');
  expect(changed).toHaveBeenCalledTimes(edits);
  edit('Variável do corpo','__proto__');
  expect(insert).toBeDisabled();
 });
 it('respeita tipos, listas e aspas sem avaliar uma segunda vez nem gravar os dados de teste',async()=>{
  const request=vi.fn().mockResolvedValue(page());
  const {changed}=harness(request,{...post,bodyJson:'{"itens":["{{qtd}}", "{{ cliente.nome }}"],"aviso":"Nome {{cliente.nome}} · {{qtd}}","detalhes":"{{detalhes}}"}'});
  await screen.findByText(/ERP da empresa/);open();
  fireEvent.click(screen.getByRole('button',{name:'Preencher nomes das variáveis'}));
  expect(JSON.parse((screen.getByLabelText('Valores fictícios em JSON') as HTMLTextAreaElement).value)).toEqual({'cliente.nome':'',qtd:'',detalhes:''});
  edit('Valores fictícios em JSON',JSON.stringify({'cliente.nome':'Exemplo "A" {{qtd}}',qtd:3,detalhes:{ok:true}}));
  preview();
  expect(JSON.parse(screen.getByLabelText('Prévia do corpo JSON').textContent!)).toEqual({itens:[3,'Exemplo "A" {{qtd}}'],aviso:'Nome Exemplo "A" {{qtd}} · 3',detalhes:{ok:true}});
  expect(request).toHaveBeenCalledTimes(1);
  expect(changed).not.toHaveBeenCalled();
  edit('Corpo JSON','{"novo":"{{novo}}"}');
  expect(screen.queryByLabelText('Prévia do corpo JSON')).not.toBeInTheDocument();
  preview();expect(screen.getByText(/Faltam valores fictícios para novo/)).toBeVisible();
 });
 it('orienta sobre chave dinâmica, dados protegidos, JSON inválido e limite de bytes mesmo sem credencial',async()=>{
  harness(vi.fn().mockResolvedValue(page()),post);
  await screen.findByText(/ERP da empresa/);open();
  for(const invalid of ['{"{{x}}":1}','{"teste":{"token":"oculto"}}','{"a":','[]','{"a":"'+'é'.repeat(17000)+'"}']){
    edit('Corpo JSON',invalid);
    expect(screen.getByRole('button',{name:'Visualizar payload'})).toBeDisabled();
  }
  edit('Corpo JSON','{"texto":"{{x}}","outra":"{{x}}"}');
  for(const sample of ['invalid','{"x":{"password":"oculto"}}',JSON.stringify({x:'a'.repeat(17000)})]){
   edit('Valores fictícios em JSON',sample);preview();
   expect(screen.queryByLabelText('Prévia do corpo JSON')).not.toBeInTheDocument();
   // A pessoa ainda vê o que digitou no campo, mas o alerta e a prévia não reproduzem o conteúdo.
   expect(screen.queryByText(/oculto/,{ignore:'textarea,script,style'})).not.toBeInTheDocument();
   expect(screen.getAllByRole('alert').some(el=>/fictícios|32 KiB/.test(el.textContent??''))).toBe(true);
  }
 });
 it('não mantém valores fictícios ao mudar de organização e respeita o modo de leitura',async()=>{
  const request=vi.fn().mockResolvedValue(page()),client={request} as unknown as ApiClient;
  const form=(organizationId:string,editable:boolean)=><HttpQueryEditor node={node({...post,bodyJson:'{"dado":"{{message}}"}'})} editable={editable} organizationId={organizationId} rootAutomationId={root} client={client} onChange={vi.fn()}/>;
  const view=render(form(org,true));
  await screen.findByText(/ERP da empresa/);open();
  edit('Valores fictícios em JSON','{"message":"fictício"}');preview();
  view.rerender(form(root,false));
  expect(screen.queryByLabelText('Prévia do corpo JSON')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue(/fictício/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Corpo JSON')).toBeDisabled();
  expect(screen.getByRole('button',{name:'Inserir variável'})).toBeDisabled();
 });
});
it('usa uma resposta de exemplo sem salvar os valores ou repetir a chamada',async()=>{
 const request=vi.fn().mockResolvedValue(page());
 const {changed}=harness(request,{...config,credentialId:id,credentialRevision:3});
 await screen.findByRole('option',{name:/ERP da empresa/});
 const choose=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
 choose('Conteúdo da resposta em caso de sucesso','selected');
 choose('Resposta fictícia em JSON','{"pedido":{"status":"VALOR_PRIVADO"}}');
 choose('Campo do retorno','pedido.status');
 choose('Salvar campo em','situacao');
 fireEvent.click(screen.getByRole('button',{name:'Adicionar ao mapeamento'}));
 expect(changed.mock.lastCall?.[0]).toMatchObject({responseMode:'selected',responseFields:[{path:'pedido.status',target:'situacao'}]});
 expect(JSON.stringify(changed.mock.calls)).not.toContain('VALOR_PRIVADO');
 expect(request).toHaveBeenCalledOnce();
 fireEvent.click(screen.getByRole('button',{name:'Remover situacao'}));
 expect(changed.mock.lastCall?.[0]).toMatchObject({responseFields:[]});
});
