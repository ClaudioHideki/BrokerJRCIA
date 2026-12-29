// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {ApiClientError} from '../api/client.js';
import {CredentialsPage} from './Credentials.js';

const {client,org}=vi.hoisted(()=>({client:{request:vi.fn()},org:{id:'test-org',role:'OWNER'}}));
vi.mock('../auth/SessionProvider.js',()=>({useApiClient:()=>client,useSession:()=>({session:{activeOrganization:org}})}));
const baseUrl='https://api.openai.com',provider='/v1/credentials',model='gpt-6-luna';
const row={id:'synthetic',name:'OpenAI · '+model,revision:4,status:'ACTIVE',type:'AI_PROVIDER',
  keyVersion:1,metadata:{openaiModel:model,aiPolicy:{models:[],monthlyCostMicros:0}},updatedAt:'2026-12-01T12:00:00Z',
  lastTestedAt:'2026-12-01T13:00:00Z'};
const button=(name:string)=>screen.getByRole('button',{name});
const enter=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
const keyLabel='Chave secreta da OpenAI';
async function startCreation(){
  await waitFor(()=>expect(button('Criar credencial')).toBeEnabled());
  fireEvent.click(button('Criar credencial'));
  return within(await screen.findByRole('dialog'));
}
async function openCredential(name:string){
  fireEvent.click(await screen.findByRole('button',{name:'Abrir '+name}));
  return within(await screen.findByRole('dialog'));
}
function closeDialog(){
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Fechar'}));
  expect(screen.queryByRole('dialog')).toBeNull();
}
function setup(items:unknown[]=[],reply:unknown=row){
  client.request.mockImplementation(async(_url:string,init?:RequestInit)=>{
    if(!init?.method)return{data:items};
    if(reply instanceof Error)throw reply;
    return reply;
  });
  return render(<CredentialsPage/>);
}
beforeEach(()=>{org.id='test-org';org.role='OWNER';client.request.mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();});

it('shows the searchable list first and keeps connection details inside the selected dialog',async()=>{
  setup([row,{...row,id:'another',type:'BEARER',name:'Helpdesk',metadata:{allowedOrigins:['https://erp.example.test']}}]);
  await screen.findByRole('button',{name:'Abrir Helpdesk'});
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByLabelText(keyLabel)).toBeNull();
  expect(screen.queryByRole('button',{name:'Verificar acesso'})).toBeNull();
  expect(screen.getByRole('combobox',{name:'Ordenar por'})).toBeEnabled();
  enter('Buscar credenciais','helpdesk');
  expect(button('Abrir Helpdesk')).toBeVisible();
  expect(screen.queryByRole('button',{name:'Abrir '+row.name})).toBeNull();
  enter('Buscar credenciais','');
  const dialog=await openCredential(row.name);
  expect(dialog.getByRole('button',{name:'Verificar acesso'})).toBeVisible();
  fireEvent.click(dialog.getByText('Detalhes'));
  expect(dialog.queryByRole('button',{name:'Verificar acesso'})).toBeNull();
  expect(screen.getByRole('dialog')).toHaveTextContent(row.name);
  closeDialog();
  expect(button('Abrir Helpdesk')).toBeVisible();
  expect(client.request.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
});

it('discards unsaved keys when closing the dialog and never posts them',async()=>{
  setup();
  await startCreation();
  enter(keyLabel,'to-discard');
  closeDialog();
  expect(screen.queryByLabelText(keyLabel)).toBeNull();
  const form=await startCreation();
  expect(form.getByLabelText(keyLabel)).toHaveValue('');
  expect(client.request.mock.calls.some(([,init])=>init?.method==='POST')).toBe(false);
});

it('lists only active conversation models with the four current recommendations first',async()=>{
  setup();
  await startCreation();
  const select=screen.getByRole('combobox',{name:'Modelo de conversa'}) as HTMLSelectElement;
  const groups=within(select).getAllByRole('group');
  expect(groups).toHaveLength(2);
  expect(within(groups[0]!).getAllByRole('option').map(option=>option.textContent).sort()).toEqual([
    'gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol','gpt-6.3-astra',
  ]);
  const names=[...select.options].map(option=>option.value);
  expect(names).toHaveLength(15);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toEqual(expect.arrayContaining(['gpt-5.4-mini','gpt-5.6-luna','gpt-6.1-sol','gpt-6.2-astra']));
  expect(names.filter(name=>/^gpt-4|^gpt-5\.1$|^gpt-5\.4-nano$/u.test(name))).toEqual([]);
  for(const name of names){
    enter('Modelo de conversa',name);
    expect(screen.queryByText(/desativação|14\/01\/2027/)).toBeNull();
  }
});

it.each(['gpt-6-luna','gpt-6.3-astra','gpt-5.4-mini'])('creates a simple credential for %s using the current endpoint',async choice=>{
  setup([],{...row,metadata:{openaiModel:choice}});
  await startCreation();
  expect(screen.getByLabelText('URL da OpenAI')).toHaveValue(baseUrl+'/v1');
  expect(screen.getByLabelText('Modelo de conversa')).toHaveValue('gpt-5.4-mini');
  expect(screen.getByLabelText(keyLabel)).toHaveAttribute('type','password');
  expect(screen.getByText('Nova credencial').closest('details')?.open).toBe(false);
  expect(screen.queryByText(/micros|preço|consumo/i)).toBeNull();
  enter('Modelo de conversa',choice);
  enter(keyLabel,'  synthetic-key  ');
  fireEvent.click(button('Salvar OpenAI'));
  await waitFor(()=>expect(client.request).toHaveBeenCalledTimes(3));
  const [path,init]=client.request.mock.calls[1]!;
  expect(path).toBe(provider);
  expect(init.method).toBe('POST');
  expect(init.headers['Idempotency-Key']).toBeTruthy();
  expect(JSON.parse(init.body)).toEqual({name:'OpenAI · '+choice,type:'AI_PROVIDER',
    secret:{baseUrl,apiKey:'synthetic-key'},metadata:{openaiModel:choice}});
  expect(screen.getByLabelText(keyLabel)).toHaveValue('');
  expect(document.body.textContent).not.toContain('synthetic-key');
});

it('rejects an injected retired model instead of submitting a new credential',async()=>{
  setup();
  await startCreation();
  const select=screen.getByLabelText('Modelo de conversa') as HTMLSelectElement;
  select.add(new Option('gpt-4.1','gpt-4.1'));
  enter('Modelo de conversa','gpt-4.1');
  enter(keyLabel,'synthetic-key');
  fireEvent.click(button('Salvar OpenAI'));
  expect(screen.getByRole('alert')).toHaveTextContent(/modelo ativo/i);
  expect(client.request).toHaveBeenCalledTimes(1);
});

it.each(['gpt-4.1-mini','gpt-4.1'])('keeps a saved %s accessible for migration and rotation',async legacy=>{
  const old={...row,name:'OpenAI · '+legacy,metadata:{openaiModel:legacy}};
  setup([old],old);
  const dialog=await openCredential(old.name);
  expect(dialog.getByText(/14\/01\/2027/)).toHaveTextContent(/alterar modelo/i);
  expect(button('Alterar modelo')).toBeEnabled();
  expect(button('Verificar acesso')).toBeEnabled();
  fireEvent.click(button('Trocar chave'));
  enter('Nova chave da OpenAI','rotated');
  fireEvent.click(button('Salvar nova chave'));
  await screen.findByText(/Chave da OpenAI atualizada/);
  expect(client.request).toHaveBeenCalledWith(provider+'/synthetic',{method:'PUT',body:JSON.stringify({
    revision:4,secret:{baseUrl,apiKey:'rotated'}})});
});

it('offers only active models allowed for the saved key and changes the revision without sending a secret',async()=>{
  const updated={...row,name:'OpenAI · gpt-5.4-mini',revision:5,metadata:{openaiModel:'gpt-5.4-mini'},lastTestedAt:null};
  setup([row]);
  const dialog=await openCredential(row.name);
  expect(client.request).toHaveBeenCalledTimes(1);
  client.request.mockResolvedValueOnce({revision:4,models:['gpt-5.4-mini','gpt-4.1','gpt-5.5','unknown','gpt-5.5']})
    .mockResolvedValueOnce(updated).mockResolvedValueOnce({data:[updated]});
  fireEvent.click(button('Alterar modelo'));
  const dropdown=await dialog.findByLabelText('Modelo disponível');
  expect(client.request.mock.calls[1]![0]).toBe(provider+'/synthetic/openai-models');
  expect(client.request.mock.calls[1]![1]?.method??'GET').toBe('GET');
  expect(within(dropdown).getAllByRole('option').map(opt=>opt.textContent).filter(v=>v?.startsWith('gpt-')).sort())
    .toEqual(['gpt-5.4-mini','gpt-5.5']);
  expect(dialog.getByText(/nova revisão/i)).toHaveTextContent(/Flow/);
  expect(button('Salvar modelo')).toBeDisabled();
  expect(dialog.queryByLabelText('Nova chave da OpenAI')).toBeNull();
  enter('Modelo disponível','gpt-5.4-mini');
  fireEvent.click(button('Salvar modelo'));
  expect(await dialog.findByText(/Modelo atualizado/)).toHaveTextContent(/Flow/);
  expect(client.request.mock.calls[2]).toEqual([provider+'/synthetic/openai-model',{method:'POST',
    body:JSON.stringify({revision:4,model:'gpt-5.4-mini'})}]);
  expect(await dialog.findByText('Modelo de conversa · gpt-5.4-mini')).toBeVisible();
  expect(dialog.queryByText(/Acesso ao modelo verificado/)).toBeNull();
});

it.each([
  [{revision:4,models:[]},/nenhum modelo/i],
  [{revision:4,models:['gpt-4.1','unknown']},/nenhum modelo/i],
  [{revision:5,models:['gpt-5.4-mini']},/mudou/i],
  [new ApiClientError('private-message',502),/modelos/i],
] as const)('refuses missing, stale and inaccessible model lists without echoing errors',async(reply,expected)=>{
  setup([row]);
  await openCredential(row.name);
  if(reply instanceof Error)client.request.mockRejectedValueOnce(reply);
  else client.request.mockResolvedValueOnce(reply);
  fireEvent.click(button('Alterar modelo'));
  expect(await screen.findByRole('alert')).toHaveTextContent(expected);
  expect(document.body.textContent).not.toContain('private-message');
  expect(screen.queryByRole('button',{name:'Salvar modelo'})).toBeNull();
  expect(client.request).toHaveBeenCalledTimes(2);
});

it('does not save on cancel, unchanged selection or an option not returned for the key',async()=>{
  setup([row]);
  await openCredential(row.name);
  client.request.mockResolvedValueOnce({revision:4,models:[model,'gpt-5.4-mini']});
  fireEvent.click(button('Alterar modelo'));
  const dropdown=await screen.findByLabelText('Modelo disponível') as HTMLSelectElement;
  expect(dropdown).toHaveValue(model);
  expect(button('Salvar modelo')).toBeDisabled();
  dropdown.add(new Option('gpt-5.5','gpt-5.5'));
  enter('Modelo disponível','gpt-5.5');
  fireEvent.submit(dropdown.form!);
  fireEvent.click(button('Cancelar'));
  expect(button('Alterar modelo')).toBeEnabled();
  expect(client.request).toHaveBeenCalledTimes(2);
});

it('explains provider deprecation without echoing the provider response or confirming access',async()=>{
  setup([row],new ApiClientError('private-provider-error',422,undefined,'CREDENTIAL_OPENAI_DEPRECATED'));
  await openCredential(row.name);
  fireEvent.click(button('Verificar acesso'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/desativação.*modelo ativo/i);
  expect(document.body.textContent).not.toContain('private-provider-error');
  expect(screen.queryByText(/Chave aceita/)).toBeNull();
});

it('rejects third party hosts and never posts an invalid secret',async()=>{
  setup();
  await startCreation();
  enter('URL da OpenAI','https://api.openai.com.example.invalid');
  enter(keyLabel,'synthetic-key');
  fireEvent.click(button('Salvar OpenAI'));
  expect(await screen.findByRole('alert')).toHaveTextContent('https://api.openai.com');
  expect(client.request).toHaveBeenCalledTimes(1);
});

it('shows a safe explanation for a legacy API or a server which omits model confirmation',async()=>{
  const first=setup([],new ApiClientError('synthetic-sensitive',400,undefined,'INVALID_REQUEST'));
  await startCreation();
  enter(keyLabel,'synthetic-key');
  fireEvent.click(button('Salvar OpenAI'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/modo simples/);
  expect(document.body.textContent).not.toContain('synthetic-sensitive');
  expect(screen.getByLabelText(keyLabel)).toHaveValue('');
  first.unmount();
  setup([],{...row,metadata:{}});
  await startCreation();
  enter(keyLabel,'synthetic-key');
  fireEvent.click(button('Salvar OpenAI'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/não confirmou/);
  expect(screen.queryByText(/Credencial da OpenAI salva/)).toBeNull();
});

it('checks access and rotates the key in a password form without editing the model or asking for JSON',async()=>{
  const prompt=vi.spyOn(window,'prompt');
  setup([row]);
  const dialog=await openCredential(row.name);
  fireEvent.click(await screen.findByRole('button',{name:'Verificar acesso'}));
  expect(await screen.findByText('Chave aceita e modelo disponível. Para validar o saldo, teste uma mensagem no Flow.')).toBeVisible();
  expect(client.request).toHaveBeenCalledWith(provider+'/synthetic/test',{method:'POST',body:'{}'});
  expect(dialog.getByText('Modelo de conversa · '+model)).toBeVisible();
  expect(screen.queryByText(/micros|preço|política de IA/i)).toBeNull();
  fireEvent.click(button('Trocar chave'));
  expect(screen.getByLabelText('Nova chave da OpenAI')).toHaveAttribute('type','password');
  enter('Nova chave da OpenAI','new-synthetic-key');
  fireEvent.click(button('Salvar nova chave'));
  await screen.findByText(/Chave da OpenAI atualizada/);
  expect(client.request).toHaveBeenCalledWith(provider+'/synthetic',{method:'PUT',body:JSON.stringify({
    revision:4,secret:{baseUrl,apiKey:'new-synthetic-key'}})});
  expect(prompt).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Nova chave da OpenAI')).toBeNull();
});

it('does not claim successful verification on a provider failure',async()=>{
  setup([row],new ApiClientError('private-error',422,undefined,'CREDENTIAL_OPENAI_TEST_FAILED'));
  await openCredential(row.name);
  fireEvent.click(await screen.findByRole('button',{name:'Verificar acesso'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(/chave.*modelo/i);
  expect(document.body.textContent).not.toContain('private-error');
  expect(screen.queryByText(/Chave aceita/)).toBeNull();
});

it('limits editing to administrators, clears keys on tenant changes and preserves advanced providers',async()=>{
  const view=setup([{...row,metadata:{},name:'Avançada'}]);
  await openCredential('Avançada');
  expect(await screen.findByText('Configurações avançadas de IA')).toBeVisible();
  expect(screen.getByText('Configurações avançadas de IA').closest('details')?.open).toBe(false);
  closeDialog();
  await startCreation();
  enter(keyLabel,'temporary');
  org.id='other';
  view.rerender(<CredentialsPage/>);
  expect(screen.queryByRole('dialog')).toBeNull();
  await startCreation();
  expect(screen.getByLabelText(keyLabel)).toHaveValue('');
  org.role='VIEWER';
  view.rerender(<CredentialsPage/>);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button',{name:'Criar credencial'})).toBeNull();
  await openCredential('Avançada');
  expect(screen.queryByLabelText(keyLabel)).toBeNull();
  expect(screen.queryByRole('button',{name:'Revogar'})).toBeNull();
});

it('describes local HTTP validation without claiming live ERP connectivity',async()=>{
  setup([{...row,type:'BEARER',name:'ERP',metadata:{allowedOrigins:['https://erp.example.test']}}]);
  await openCredential('ERP');
  fireEvent.click(await screen.findByRole('button',{name:'Testar'}));
  await waitFor(()=>expect(screen.getByText(/Validação local/)).toHaveTextContent(/sem contato com o fornecedor/));
});

it('offers the same three generic service options regardless of the organization',async()=>{
 const view=setup();
 for(const id of ['first','second']){
   org.id=id;
   view.rerender(<CredentialsPage/>);
   await screen.findByText('Nenhuma credencial cadastrada');
   expect(document.body.textContent).not.toMatch(/KSYS|Bem-te-vi/i);
   const dialog=await startCreation();
   const services=dialog.getByRole('group',{name:'Escolha o serviço'});
   expect(within(services).getAllByRole('button').map(button=>button.textContent)).toEqual(['OpenAI','API HTTP','Personalizada']);
   closeDialog();
 }
});
it('clears unsaved values when switching between services and leaves advanced settings closed',async()=>{
 setup([]);
 await startCreation();
 enter(keyLabel,'discard-this-value');
 fireEvent.click(button('API HTTP'));
 enter('Autenticação','BEARER');
 enter('Token da API','private-value');
 fireEvent.click(button('OpenAI'));
 expect(screen.getByLabelText(keyLabel)).toHaveValue('');
 fireEvent.click(button('API HTTP'));
 enter('Autenticação','BEARER');
 expect(screen.getByLabelText('Token da API')).toHaveValue('');
 expect(screen.getByText('Nova credencial').closest('details')?.open).toBe(false);
 expect(client.request.mock.calls.some(([,config])=>config?.method==='POST')).toBe(false);
});

it('creates a new revision name after revocation and refuses accidental duplicate setup',async()=>{
  const view=setup([{...row,status:'REVOKED'}],{...row,name:row.name+' (2)'});
  await screen.findByText('Revogada');
  await startCreation();
  enter('Modelo de conversa',model);
  enter(keyLabel,'new-value');
  fireEvent.click(button('Salvar OpenAI'));
  await waitFor(()=>expect(client.request).toHaveBeenCalledTimes(3));
  expect(JSON.parse(client.request.mock.calls[1]![1].body).name).toBe(row.name+' (2)');
  view.unmount();
  setup([row]);
  await screen.findByRole('button',{name:'Abrir '+row.name});
  await startCreation();
  enter('Modelo de conversa',model);
  enter(keyLabel,'sensitive');
  fireEvent.click(button('Salvar OpenAI'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Trocar chave/);
  expect(client.request.mock.calls.filter(([,config])=>config?.method==='POST')).toHaveLength(1);
});
it.each([
  ['Jade KSYS API','BEARER','https://api.ksys.net.br',{token:'synthetic'}],
  ['Jade KSYS Empresa','BEARER','https://api.ksys.net.br',{token:'synthetic'}],
  ['Jade Bem-te-vi','HTTP_HEADER','https://api-bemtevi.ksys.net.br',{name:'token',value:'synthetic'}]
] as const)('renews only the active legacy %s token on its original scoped host',async(name,type,origin,secret)=>{
  const old={...row,type,name,metadata:{allowedOrigins:[origin]}};
  const current={...old,name:old.name+' (2)',id:'current'};
  setup([{...old,status:'REVOKED'},current],{...current,revision:5});
  await openCredential(current.name);
  expect(screen.queryByText('Destinos permitidos')).toBeNull();
  fireEvent.click(button('Atualizar credencial'));
  expect(screen.queryByLabelText('URL base')).toBeNull();
  enter('Token da API',type==='BEARER'?'Bearer synthetic':'synthetic');
  fireEvent.click(button('Salvar alterações'));
  await screen.findByText(/Credencial atualizada/);
  expect(client.request.mock.calls[1]).toEqual([provider+'/current',{method:'PUT',body:JSON.stringify({revision:4,secret})}]);
});
