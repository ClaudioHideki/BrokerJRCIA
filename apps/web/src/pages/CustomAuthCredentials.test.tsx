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
async function start(service='KSYS'){
  await waitFor(()=>expect(button('Criar credencial')).toBeEnabled());
  click('Criar credencial');
  click(service);
}
beforeEach(()=>{client.request.mockReset();org.role='ADMIN';org.id='synthetic';});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it.each(['Tokens','Colar JSON'])('saves the KSYS pair atomically via %s and never reveals it on reopen',async mode=>{
  setup();
  await start();
  expect(screen.getByText(/api.ksys.net.br\/php-helpdesk/)).toBeVisible();
  expect(screen.queryByRole('button',{name:'Salvar token da API'})).toBeNull();
  if(mode==='Tokens'){
    expect(screen.getByLabelText('Token da API')).toHaveAttribute('type','password');
    expect(screen.getByLabelText('Token Bemtevi da empresa')).toHaveAttribute('type','password');
    fill('Token da API',' Bearer api-synthetic ');
    fill('Token Bemtevi da empresa','company-synthetic');
  }else{
    click('Colar JSON');
    expect(screen.getByLabelText(jsonLabel).getAttribute('placeholder')).toContain('Authorization-Bemtevi');
    fill(jsonLabel,pairJson);
  }
  click('Salvar KSYS');
  await screen.findByRole('button',{name:'Abrir '+saved.name});
  expect(client.request).toHaveBeenCalledTimes(3);
  const [path,init]=client.request.mock.calls[1]!;
  expect(path).toBe('/v1/credentials');
  expect(init.method).toBe('POST');
  expect(init.headers['Idempotency-Key']).toBeTruthy();
  expect(JSON.parse(init.body)).toEqual({name:saved.name,type:'HTTP_HEADER',metadata:saved.metadata,secret:{headers}});
  expect(await screen.findByRole('dialog',{name:saved.name})).toHaveTextContent(/acesso.*não foi testado/i);
  click('Fechar');
  click('Abrir '+saved.name);
  expect(document.body.innerHTML).not.toContain('api-synthetic');
  expect(screen.queryByText(/Destinos permitidos/)).toBeNull();
  expect(button('Atualizar credencial')).toBeVisible();
  click('Atualizar credencial');
  expect(screen.getByLabelText('Token da API')).toHaveValue('');
  click('Colar JSON');
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
});

it('prevents duplicate KSYS setup without overwriting the existing key',async()=>{
  setup([saved]);
  await start();
  expect(screen.queryByRole('button',{name:'Salvar KSYS'})).toBeNull();
  click('Abrir credencial salva');
  expect(screen.getByRole('dialog')).toHaveTextContent(saved.name);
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
  click('Colar JSON');
  fill(jsonLabel,raw);
  click('Salvar KSYS');
  expect(screen.getByRole('alert')).toHaveTextContent(/Authorization-Bemtevi/);
  expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  expect(screen.getByRole('dialog').textContent).not.toContain('synthetic');
  expect(client.request).toHaveBeenCalledTimes(1);
});

it('uses the same validation when filling fields and clears them when changing input mode',async()=>{
  setup();
  await start();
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
  click('Salvar KSYS');
  expect(screen.getByRole('alert')).toHaveTextContent(/diferentes/);
  expect(screen.getByLabelText('Token Bemtevi da empresa')).toHaveValue('');
  expect(client.request).toHaveBeenCalledTimes(1);
});

it('creates a separate named JSON credential for another HTTPS API',async()=>{
  setup([],external);
  await start('Personalizada');
  fill('Nome da credencial',external.name);
  fill('Domínio permitido',other+'/');
  fill(jsonLabel,erpJson);
  click('Salvar autenticação');
  await screen.findByRole('button',{name:'Abrir '+external.name});
  expect(JSON.parse(client.request.mock.calls[1]![1].body)).toEqual({name:external.name,type:'HTTP_HEADER',
    metadata:external.metadata,secret:{headers:{'x-api-key':'key-synthetic','x-tenant-id':'tenant-synthetic'}}});
  expect(screen.getByRole('dialog')).toHaveTextContent(other);
  expect(document.body.innerHTML).not.toContain('key-synthetic');
  click('Fechar');
  fill('Buscar credenciais','json');
  expect(button('Abrir '+external.name)).toBeVisible();
});

it('rotates JSON only at the original destination without prompting for the current secret',async()=>{
  const prompt=vi.spyOn(window,'prompt');
  setup([external],{...external,revision:8});
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+external.name}));
  click('Atualizar credencial');
  expect(screen.queryByLabelText('Domínio permitido')).toBeNull();
  expect(screen.queryByText('Destinos permitidos')).toBeNull();
  fill(jsonLabel,erpJson);
  click('Salvar alterações');
  await screen.findByText(/Credencial atualizada/);
  expect(prompt).not.toHaveBeenCalled();
  expect(client.request.mock.calls[1]).toEqual(['/v1/credentials/erp',{method:'PUT',body:JSON.stringify({revision:7,
    secret:{headers:{'x-api-key':'key-synthetic','x-tenant-id':'tenant-synthetic'}}})}]);
  expect(screen.queryByLabelText(jsonLabel)).toBeNull();
});

it('rejects a non-origin or non-HTTPS destination and discards JSON when changing provider or closing',async()=>{
  setup();
  await start('Personalizada');
  fill('Nome da credencial',external.name);
  for(const invalid of ['https://example.test/path','http://api.example.test','https://127.0.0.1']){
    fill('Domínio permitido',invalid);
    fill(jsonLabel,erpJson);
    click('Salvar autenticação');
    expect(screen.getByRole('alert')).toHaveTextContent(/HTTPS/);
    expect(screen.getByLabelText(jsonLabel)).toHaveValue('');
  }
  fill(jsonLabel,erpJson);
  click('KSYS');
  click('Colar JSON');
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
  click('Colar JSON');
  fill(jsonLabel,pairJson);
  click('Salvar KSYS');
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
  click('Colar JSON');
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
