// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {CredentialsPage} from './Credentials.js';
import type {Credential} from './CredentialList.js';

const {client,org}=vi.hoisted(()=>({client:{request:vi.fn()},org:{id:'synthetic',role:'ADMIN'}}));
vi.mock('../auth/SessionProvider.js',()=>({useApiClient:()=>client,useSession:()=>({session:{activeOrganization:org}})}));
const ksys='https://api.ksys.net.br',other='https://api.example.test';
const saved:Credential={id:'pair',name:'KSYS · Helpdesk',type:'HTTP_HEADER',status:'ACTIVE',revision:7,
  keyVersion:1,fingerprint:'hidden',metadata:{customAuth:true,allowedOrigins:[ksys]},lastTestedAt:null,updatedAt:'2026-12-27T16:00:00Z'};
const external:Credential={...saved,id:'erp',name:'Meu ERP',metadata:{customAuth:true,allowedOrigins:[other]}};
const headers={authorization:'Bearer api-synthetic','authorization-bemtevi':'Bearer company-synthetic'};
const pairJson=JSON.stringify({headers:{Authorization:headers.authorization,'Authorization-Bemtevi':headers['authorization-bemtevi']}},null,2);
const erpJson=JSON.stringify({headers:{'X-API-Key':'key-synthetic','X-Tenant-ID':'tenant-synthetic'}});
const jsonLabel='JSON de autenticação';
const button=(name:string)=>screen.getByRole('button',{name});
const click=(name:string)=>fireEvent.click(button(name));
const fill=(name:string,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
function setup(initial:Credential[]=[],reply:Credential|Error=saved){
  let rows=initial;
  client.request.mockImplementation(async(_url:string,init?:RequestInit)=>{
    if(!init?.method)return {data:rows};
    if(reply instanceof Error)throw reply;
    rows=[reply];
    return reply;
  });
  return render(<CredentialsPage/>);
}
async function start(service='Personalizada'){
  await waitFor(()=>expect(button('Criar credencial')).toBeEnabled());
  click('Criar credencial');
  click(service);
}
beforeEach(()=>{client.request.mockReset();org.role='ADMIN';org.id='synthetic';});
afterEach(()=>{cleanup();vi.restoreAllMocks();});


function destination(name=external.name,baseUrl=other+'/v1'){
  fill('Nome da credencial',name);
  fill('URL base',baseUrl);
}
const simpleCases=[
  ['BEARER',{'Token da API':'Bearer key-synthetic'},{token:'key-synthetic'}],
  ['HTTP_HEADER',{'Nome do cabeçalho':'X-API-Key','Valor do cabeçalho':'key-synthetic'},{name:'X-API-Key',value:'key-synthetic'}],
  ['HTTP_HEADER',{'Nome do cabeçalho':'token','Valor do cabeçalho':'key-synthetic'},{name:'token',value:'key-synthetic'}],
  ['BASIC',{'Usuário':'test-account','Senha':'key-synthetic'},{username:'test-account',password:'key-synthetic'}],
] as const;
it.each(simpleCases)('creates a scoped %s API credential and rotates its secret without changing the endpoint %#',async(type,fields,secret)=>{
  const metadata={baseUrl:other+'/v1',allowedOrigins:[other]};
  const item={...external,type,metadata};
  setup([],item);
  await start('API HTTP');
  for(const label of ['Nome da credencial','URL base','Autenticação'])expect(screen.getByLabelText(label)).toHaveValue('');
  expect(screen.queryByLabelText('URL da OpenAI')).toBeNull();
  destination();
  fill('Autenticação',type);
  for(const [name,value] of Object.entries(fields))fill(name,value);
  expect(screen.getByLabelText(Object.keys(fields).at(-1)!)).toHaveAttribute('type','password');
  click('Salvar API');
  await screen.findByRole('dialog',{name:item.name});
  const [path,init]=client.request.mock.calls[1]!;
  expect(path).toBe('/v1/credentials');
  expect(init.method).toBe('POST');
  expect(init.headers['Idempotency-Key']).toBeTruthy();
  expect(JSON.parse(init.body)).toEqual({name:item.name,type,metadata,secret});
  expect(screen.getByRole('dialog')).toHaveTextContent(metadata.baseUrl);
  expect(screen.getByRole('dialog')).toHaveTextContent(/acesso.*não foi testado/i);
  expect(screen.queryByText('Destinos permitidos')).toBeNull();
  expect(document.body.innerHTML).not.toContain('key-synthetic');
  click('Atualizar credencial');
  expect(screen.queryByLabelText('URL base')).toBeNull();
  expect(screen.queryByLabelText('Autenticação')).toBeNull();
  for(const [name,value] of Object.entries(fields))fill(name,value);
  client.request.mockResolvedValueOnce({...item,revision:8});
  click('Salvar alterações');
  await screen.findByText(/Credencial atualizada/);
  expect(client.request.mock.calls[3]).toEqual(['/v1/credentials/erp',{method:'PUT',body:JSON.stringify({revision:7,secret})}]);
});
it('keeps the destination and clears secrets when changing HTTP authentication methods',async()=>{
  setup();
  await start('API HTTP');
  destination();
  fill('Autenticação','BEARER');
  const field=screen.getByLabelText('Token da API');
  fill('Token da API','private');
  fill('Autenticação','BASIC');
  expect(field).toHaveValue('');
  expect(screen.getByLabelText('Senha')).toHaveValue('');
  expect(screen.getByLabelText('URL base')).toHaveValue(other+'/v1');
  fill('Autenticação','HTTP_HEADER');
  expect(screen.getByLabelText('Nome do cabeçalho')).toHaveValue('');
  fill('Nome do cabeçalho','Host');
  fill('Valor do cabeçalho','private');
  click('Salvar API');
  expect(screen.getByRole('alert')).toHaveTextContent(/cabeçalho/i);
  expect(screen.getByLabelText('Valor do cabeçalho')).toHaveValue('');
  expect(client.request).toHaveBeenCalledTimes(1);
});
it('does not confirm success when the saved scope or type does not match the requested API',async()=>{
  setup([],{...external,type:'BEARER',metadata:{allowedOrigins:[other]}});
  await start('API HTTP');
  destination();
  fill('Autenticação','BEARER');
  fill('Token da API','private');
  click('Salvar API');
  expect(await screen.findByRole('alert')).toHaveTextContent(/URL base/i);
  expect(screen.queryByText(/Credencial salva\./)).toBeNull();
});
it.each([other+'/v1',other])('saves JSON with the selected base URL %s and keeps the service generic',async baseUrl=>{
  const metadata={baseUrl,customAuth:true,allowedOrigins:[other]};
  setup([],{...external,metadata});
  await start();
  for(const label of ['Nome da credencial','URL base',jsonLabel])expect(screen.getByLabelText(label)).toHaveValue('');
  expect(screen.getByRole('dialog').innerHTML).not.toMatch(/ksys|bemtevi/i);
  destination(external.name,baseUrl);
  fill(jsonLabel,erpJson);
  click('Salvar autenticação');
  await screen.findByRole('dialog',{name:external.name});
  expect(JSON.parse(client.request.mock.calls[1]![1].body)).toEqual({name:external.name,type:'HTTP_HEADER',
    metadata,secret:{headers:{'x-api-key':'key-synthetic','x-tenant-id':'tenant-synthetic'}}});
  expect(screen.getByRole('dialog')).toHaveTextContent(baseUrl);
  expect(document.body.innerHTML).not.toContain('key-synthetic');
  click('Fechar');
  fill('Buscar credenciais','json');
  expect(button('Abrir '+external.name)).toBeVisible();
});
it('creates a pair for the actual user-supplied host and path without a dedicated service button',async()=>{
  const metadata={...saved.metadata,baseUrl:ksys+'/php-helpdesk'};
  setup([],{...saved,name:'Meu suporte',metadata});
  await start();
  destination('Meu suporte',metadata.baseUrl);
  fill(jsonLabel,pairJson);
  click('Salvar autenticação');
  await screen.findByRole('dialog',{name:'Meu suporte'});
  expect(JSON.parse(client.request.mock.calls[1]![1].body)).toEqual({name:'Meu suporte',type:'HTTP_HEADER',metadata,secret:{headers}});
  expect(document.body.innerHTML).not.toContain('api-synthetic');
  expect(screen.queryByText(/KSYS ·/i)).toBeNull();
});
it.each(['Tokens','Colar JSON'])('renews a stored header pair via the legacy %s editor with its original scope',async mode=>{
  setup([saved],{...saved,revision:8});
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+saved.name}));
  expect(screen.queryByText(/KSYS · Autenticação/)).toBeNull();
  click('Atualizar credencial');
  expect(screen.queryByLabelText('URL base')).toBeNull();
  if(mode==='Tokens'){
    expect(screen.getByLabelText('Token da API')).toHaveAttribute('type','password');
    expect(screen.getByLabelText('Token Bemtevi da empresa')).toHaveAttribute('type','password');
    fill('Token da API',' Bearer api-synthetic ');
    fill('Token Bemtevi da empresa','company-synthetic');
  }else{
    click('Colar JSON');
    fill(jsonLabel,pairJson);
  }
  click('Salvar alterações');
  await screen.findByText(/Credencial atualizada/);
  expect(client.request.mock.calls[1]).toEqual(['/v1/credentials/pair',{method:'PUT',body:JSON.stringify({revision:7,secret:{headers}})}]);
  expect(document.body.innerHTML).not.toContain('api-synthetic');
  expect(screen.queryByText('Destinos permitidos')).toBeNull();
});
it('rejects duplicated names across services before sending secrets',async()=>{
  setup([external]);
  await start();
  destination();
  fill(jsonLabel,erpJson);
  click('Salvar autenticação');
  expect(screen.getByRole('alert')).toHaveTextContent(/nome já está em uso/i);
  expect(client.request).toHaveBeenCalledTimes(1);
});
it.each([
  '{"headers":{"Authorization":"Bearer synthetic"}}',
  '{"headers":{"Authorization":"Bearer synthetic","Authorization-Bemtevi":"Bearer synthetic"}}',
  '{"headers":{"Authorization":"Bearer synthetic","Authorization-Bemtevi":"Bearer other","Host":"unexpected.example"}}',
  '{"headers":{"Authorization":"Bearer synthetic","authorization":"Bearer extra","Authorization-Bemtevi":"Bearer other"}}',
  'invalid-json-synthetic',
])('blocks invalid, partial or unsafe JSON locally without echoing input %#',async raw=>{
  setup();
  await start();
  destination('Meu suporte',ksys+'/php-helpdesk');
  fill(jsonLabel,raw);
  click('Salvar autenticação');
  expect(screen.getByRole('alert')).toHaveTextContent(/Authorization-Bemtevi/);
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  expect(screen.getByRole('dialog').textContent).not.toContain('synthetic');
  expect(client.request).toHaveBeenCalledTimes(1);
});
it('keeps typed values private while changing the old pair input mode',async()=>{
  setup([saved]);
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+saved.name}));
  click('Atualizar credencial');
  const old=screen.getByLabelText('Token da API');
  fill('Token da API','api-synthetic');
  click('Colar JSON');
  expect(old).toHaveValue('');
  const json=screen.getByLabelText(jsonLabel);
  fill(jsonLabel,pairJson);
  expect(json).toHaveClass('is-masked');
  click('Mostrar JSON');
  expect(json).not.toHaveClass('is-masked');
  click('Tokens');
  expect(json).toHaveValue('');
  expect(screen.getByLabelText('Token da API')).toHaveValue('');
  fill('Token da API','api-synthetic');
  fill('Token Bemtevi da empresa','Bearer api-synthetic');
  click('Salvar alterações');
  expect(screen.getByRole('alert')).toHaveTextContent(/diferentes/);
  expect(screen.getByLabelText('Token Bemtevi da empresa')).toHaveValue('');
  expect(client.request).toHaveBeenCalledTimes(1);
});
it('rotates JSON only at the original destination without prompting for the current secret',async()=>{
  const prompt=vi.spyOn(window,'prompt');
  setup([external],{...external,revision:8});
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+external.name}));
  click('Atualizar credencial');
  expect(screen.queryByLabelText('URL base')).toBeNull();
  expect(screen.queryByText('Destinos permitidos')).toBeNull();
  fill(jsonLabel,erpJson);
  click('Salvar alterações');
  await screen.findByText(/Credencial atualizada/);
  expect(prompt).not.toHaveBeenCalled();
  expect(client.request.mock.calls[1]).toEqual(['/v1/credentials/erp',{method:'PUT',body:JSON.stringify({revision:7,
    secret:{headers:{'x-api-key':'key-synthetic','x-tenant-id':'tenant-synthetic'}}})}]);
  expect(screen.queryByLabelText(jsonLabel)).toBeNull();
});

it('rejects an unsafe or non-HTTPS destination and discards JSON when changing provider or closing',async()=>{
  setup();
  await start('Personalizada');
  fill('Nome da credencial',external.name);
  for(const invalid of ['https://example.test/path?token=secret','https://example.test/path#fragment','https://user:pass@example.test/api','http://api.example.test','https://127.0.0.1']){
    fill('URL base',invalid);
    fill(jsonLabel,erpJson);
    click('Salvar autenticação');
    expect(screen.getByRole('alert')).toHaveTextContent(/HTTPS/);
    expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  }
  fill(jsonLabel,erpJson);
  click('API HTTP');
  click('Personalizada');
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  fill(jsonLabel,pairJson);
  click('Fechar');
  await start('Personalizada');
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  expect(client.request).toHaveBeenCalledTimes(1);
});

it('does not expose errors or keys after a failed submission or organization change',async()=>{
  const view=setup([],new Error('synthetic-server-echo'));
  await start();
  destination('Meu suporte',ksys+'/php-helpdesk');
  fill(jsonLabel,pairJson);
  click('Salvar autenticação');
  await screen.findByRole('alert');
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  expect(screen.getByRole('dialog').textContent).not.toContain('synthetic');
  fill(jsonLabel,pairJson);
  const field=screen.getByLabelText(jsonLabel);
  org.id='other';
  view.rerender(<CredentialsPage/>);
  expect(field).toHaveValue('');
  expect(screen.queryByRole('dialog')).toBeNull();
  await start();
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
});

it('shows only connection information to a read-only member',async()=>{
  org.role='VIEWER';
  setup([saved]);
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+saved.name}));
  expect(screen.getByRole('dialog')).toHaveTextContent(ksys);
  expect(screen.queryByRole('button',{name:'Atualizar credencial'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Revogar'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Criar credencial'})).toBeNull();
});
