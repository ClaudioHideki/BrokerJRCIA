// @vitest-environment jsdom
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { welcomeFlow, type ChannelV1, type AutomationBindingV1 } from '@jrc/contracts';
import type { ApiClient } from '../api/client.js';
import { SessionProvider } from '../auth/SessionProvider.js';
import { AutomationsPage } from './AutomationStudio.js';
import { ChannelDetailPage } from './ChannelDetail.js';
import { DashboardPage } from './Dashboard.js';

const id = (n: number) => '11111111-2222-4333-8444-' + String(n).padStart(12,'0');
const org = id(1), bot = id(2), date = '2026-12-17T11:00:00.000Z';
const draft = { revision: 3, graph: welcomeFlow() };
const published = { schemaVersion:1, id:bot, organizationId:org, name:'Recepção', lifecycleStatus:'PUBLISHED', draft, activeVersion:2, updatedAt:date };
const box = (n:number, name:string, provider:'QR'|'META'='QR'):ChannelV1 => ({
  id:id(n), organizationId:org, schemaVersion:1, messagingChannelId:id(n+100), transportStatus:'CONNECTED',
  providerStatus:'READY', automationStatus:'UNBOUND', humanStatus:'UNBOUND', revision:1, ownerRevision:n,
  identity:{displayName:name, maskedAddress:'****000'+n}, createdAt:date, updatedAt:date,
  ...(provider==='QR'?{provider,providerReference:{instanceId:id(n),providerAccountId:id(50)}}:
    {provider,providerReference:{connectionId:id(n),providerAccountId:id(51)}})
});
function mount(options:{channel?:number;reservations?:boolean;dashboard?:boolean;viewer?:boolean;replace?:boolean;fail?:boolean;unknown?:boolean;wrongTenant?:boolean;disabled?:boolean}={}){
  const organization={id:org,name:'Empresa fictícia',slug:'empresa',role:options.viewer?'VIEWER':'OWNER'};
  const boxes:ChannelV1[]=[box(3,'Plantão'),box(4,'Matriz','META'),{...box(5,'Outra empresa'),organizationId:id(98)},
    {...box(6,'Em espera','META'),providerStatus:'PENDING',transportStatus:'CREATED'},
    {...box(7,'Arquivo'),archivedAt:date}];
  const records=new Map<string,AutomationBindingV1>();
  const writes:string[]=[];
  function put(b:ChannelV1,automationId:string,version:number) {
    const record:AutomationBindingV1={id:id(90),schemaVersion:1,organizationId:org,channelId:b.messagingChannelId!,
      status:'ACTIVE',humanDestinationId:null,revision:1,automationId,version,createdAt:date,updatedAt:date};
    records.set(b.id,record);
    b.automationName=automationId===bot?'Recepção':'Bot anterior';
    b.automationStatus='ACTIVE';
    return record;
  }
  if(options.replace)put(boxes[0]!,id(89),1);
  let failed=false;
  const request=vi.fn(async(path:string,opts?:RequestInit)=>{
    if(path==='/v1/automations/status')return {enabled:true,canEdit:true,canSimulate:true,canPublish:!options.disabled};
    if(path==='/v1/automations')return {data:[published,{...published,id:id(60),name:'Sem publicar',activeVersion:null,lifecycleStatus:'DRAFT'},
      {...published,id:id(61),organizationId:id(99),name:'Bot estrangeiro'}]};
    if(path==='/v1/automations/migrations/legacy'&&!opts?.method)return {
      data:[],metrics:{legacyFlows:0,legacyExecutions:0,legacyBindings:0,conversionFailures:0}
    };
    if(path==='/v1/automations/'+bot)return published;
    if(path==='/v1/automations/'+bot+'/versions')return {data:[{schemaVersion:1,organizationId:org,automationId:bot,
      version:2,graph:welcomeFlow(),checksum:'f'.repeat(64),publishedAt:date}]};
    if(options.reservations&&path==='/v1/meta-onboarding')return {inboxes:[
      {id:id(70),name:'Recepção oficial',connectionId:null},
      {id:id(71),name:'Reserva de fora',connectionId:null,organizationId:id(99)},
      {id:id(72),name:'Já conectada',connectionId:id(4)}]};
    if(options.reservations&&path.startsWith('/v1/channels?'))return {data:[]};
    if(path.startsWith('/v1/channels?'))return path.includes('cursor=next')?{data:[boxes[1]]}:{data:[boxes[0],...boxes.slice(2)],nextCursor:'next'};
    const b=boxes.find(c=>path.startsWith('/v1/channels/'+c.id));
    if(!b)throw Error('unexpected '+path);
    if(!path.endsWith('/automation'))return {...b};
    if(opts?.method==='PUT'){
      writes.push(b.id);
      if(options.fail&&b.id===id(4)&&!failed){failed=true;throw Error('network');}
      const data=JSON.parse(String(opts.body));
      if(data.expectedOwnerRevision!==b.ownerRevision||data.version!==2||data.automationId!==bot)throw Error('stale or wrong bot');
      put(b,data.automationId,data.version);
      b.ownerRevision!++;
      if(options.unknown)throw Error('lost response after commit');
    }
    const binding=records.get(b.id);
    return {binding:binding&&options.wrongTenant?{...binding,organizationId:id(99)}:binding??null,ownerRevision:b.ownerRevision};
  });
  const client={request,restore:async()=>({user:{id:id(9),email:'test@example.test'},activeOrganization:organization,organizations:[organization]}),
    registerTenantPurge:()=>()=>{},subscribeToSessionExpiration:()=>()=>{},switchOrganization:vi.fn()} as unknown as ApiClient;
  const path=options.dashboard?'/dashboard':options.channel?'/channels/'+id(options.channel)+'?area=flow':'/automations';
  render(<SessionProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/automations" element={<AutomationsPage/>}/>
    <Route path="/dashboard" element={<DashboardPage/>}/>
    <Route path="/channels/:id" element={<ChannelDetailPage/>}/>
  </Routes></MemoryRouter></SessionProvider>);
  return {writes,records,boxes,request};
}
const click=async(name:string)=>fireEvent.click(await screen.findByRole('button',{name},{timeout:6000}));
const select=async(name:RegExp)=>fireEvent.click(await screen.findByRole('checkbox',{name},{timeout:2200}));
async function both(){
  await click('Vincular caixas');
  await select(/Plantão/);
  await select(/Matriz/);
  await click('Revisar vínculo');
}
it('revisa a seleção paginada e fixa a mesma versão nos canais QR e Meta da empresa',async()=>{
  const {records,writes}=mount();
  await both();
  const review=within(await screen.findByRole('dialog'));
  expect(await review.findByText(/QR Code.*0003/)).toBeVisible();
  expect(review.getByText(/Meta.*0004/)).toBeVisible();
  expect(writes).toEqual([]);
  await click('Ativar nas caixas');
  await waitFor(()=>expect(records.size).toBe(2));
  expect(records.get(id(3))).toMatchObject({automationId:bot,version:2,channelId:id(103)});
  expect(records.get(id(4))).toMatchObject({automationId:bot,version:2,channelId:id(104)});
  expect(await screen.findByText(/2 de 2 caixas confirmadas/)).toBeVisible();
});
it('preserva o bot no painel Canais, exclui outras empresas e bloqueia um número pendente',async()=>{
  mount();
  const card=(await screen.findByRole('button',{name:'Recepção'})).closest('article')!;
  fireEvent.click(within(card).getByRole('button',{name:'Opções'}));await click('Canais');await click('Vincular caixas');
  const modal=within(await screen.findByRole('dialog'));
  expect(await modal.findByRole('checkbox',{name:/Em espera/})).toBeDisabled();
  expect(modal.queryByText('Outra empresa')).toBeNull();
  expect(modal.queryByText('Arquivo')).toBeNull();
  expect(modal.getByText(/Recepção · v2/)).toBeVisible();
});
it.each([3,4])('parte da caixa %s com criação contextual e escolha de outra caixa opcional',async channel=>{
  const {writes}=mount({channel});
  expect(await screen.findByRole('link',{name:'Criar novo bot'})).toHaveAttribute('href','/automations/new?channel='+id(channel)+'&area=flow');
  const existing=await screen.findByRole('button',{name:'Usar bot existente'});
  // The box header can render while its current binding is still loading.
  await waitFor(()=>expect(existing).toBeEnabled());
  fireEvent.click(existing);
  const modal=within(await screen.findByRole('dialog'));
  const chooser=await modal.findByLabelText('Bot publicado');
  await modal.findByRole('option',{name:'Recepção · v2'});
  expect(modal.queryByRole('option',{name:/Sem publicar|Bot estrangeiro/})).toBeNull();
  fireEvent.change(chooser,{target:{value:bot}});
  expect(await modal.findByRole('checkbox',{name:channel===3?/Plantão/:/Matriz/})).toBeChecked();
  await click('Revisar vínculo');await click('Ativar nas caixas');
  await waitFor(()=>expect(writes).toEqual([id(channel)]));
});
it('exige confirmação para substituir e não sobrescreve revisão concorrente',async()=>{
  const {writes,boxes,records}=mount({replace:true});
  await click('Vincular caixas');await select(/Plantão/);await click('Revisar vínculo');
  expect(await screen.findByRole('button',{name:'Ativar nas caixas'})).toBeDisabled();
  await select(/Revisei/);
  boxes[0]!.ownerRevision=42;
  await click('Ativar nas caixas');
  expect(await screen.findByText(/mudou.*revise/i)).toBeVisible();
  expect(writes).toEqual([]);expect(records.get(id(3))?.automationId).toBe(id(89));
});
it('após uma falha mantém a caixa bem-sucedida e reapresenta apenas a pendente',async()=>{
  const {writes}=mount({fail:true});await both();await click('Ativar nas caixas');
  await click('Revisar pendentes');await click('Ativar nas caixas');
  await waitFor(()=>expect(writes).toEqual([id(3),id(4),id(4)]));
});
it('reconcilia a resposta perdida sem um segundo envio',async()=>{
  const {writes}=mount({unknown:true});await both();await click('Ativar nas caixas');
  expect(await screen.findByText(/2 de 2 caixas confirmadas/)).toBeVisible();
  expect(writes).toEqual([id(3),id(4)]);
});
it('recusa a revisão de vínculo retornado de outra empresa',async()=>{
  const {writes}=mount({replace:true,wrongTenant:true});await click('Vincular caixas');await select(/Plantão/);await click('Revisar vínculo');
  expect(await screen.findByText(/não corresponde à caixa/i)).toBeVisible();
  expect(screen.queryByRole('button',{name:'Ativar nas caixas'})).toBeNull();expect(writes).toEqual([]);
});
it('permite acessar os vínculos do número pelo painel da empresa sem misturar organizações',async()=>{
  mount({dashboard:true});
  expect(await screen.findByRole('heading',{name:'Qual bot atende cada número?'},{timeout:2300})).toBeVisible();
  expect(await screen.findByRole('link',{name:/Plantão/})).toHaveAttribute('href','/channels/'+id(3)+'?area=flow');
  expect(screen.queryByText('Outra empresa')).toBeNull();
  await click('Vincular pelo bot');
  expect(await screen.findByLabelText('Bot publicado')).toBeEnabled();
});
it.each([true,false])('simula o rascunho sem publicar, consultar números ou gravar vínculo (publicação permitida=%s)',async canPublish=>{
  const {request,writes}=mount({disabled:!canPublish});
  const card=(await screen.findByRole('button',{name:'Sem publicar'})).closest('article')!;
  // The publisher's legacy panel loads in a separate effect, even when collapsed.
  const initialReads=['/v1/automations/status','/v1/automations'];
  if(canPublish)initialReads.push('/v1/automations/migrations/legacy');
  const history=()=>request.mock.calls.map(([path,opts])=>[opts?.method??'GET',path]);
  const expected=initialReads.map(path=>['GET',path]);
  await waitFor(()=>expect(history()).toEqual(expected));
  fireEvent.click(within(card).getByRole('button',{name:'Opções'}));
  await click('Simular vínculo com caixas');
  const dialog=within(await screen.findByRole('dialog'));
  expect(dialog.getByText('Sem publicar · rascunho 3')).toBeVisible();
  expect(dialog.queryByText(/Bot estrangeiro/)).toBeNull();
  expect(dialog.queryByRole('combobox')).toBeNull();
  await select(/Plantão.*QR Code/);await select(/Comercial.*Meta oficial/);
  await click('Revisar exemplo');
  await select(/Revisei/);await click('Simular vínculo');
  expect(dialog.getByText(/2 caixas na simulação/)).toBeVisible();
  expect(dialog.getByRole('link',{name:'Testar conversa'})).toHaveAttribute('href','/automations/'+id(60)+'/edit?area=teste');
  expect(dialog.queryByRole('button',{name:'Ativar nas caixas'})).toBeNull();
  expect(history()).toEqual(expected);
  expect(writes).toEqual([]);
});
it('mantém a criação de rascunhos e bloqueia a ativação em um link direto da caixa pendente',async()=>{
  const {writes}=mount({channel:6});
  expect(await screen.findByRole('button',{name:'Usar bot existente'})).toBeDisabled();
  expect(screen.getByRole('link',{name:'Criar novo bot'})).toHaveAttribute('href','/automations/new?channel='+id(6)+'&area=flow');
  expect(screen.getByText(/Conclua a conexão antes de vincular/)).toBeVisible();
  expect(writes).toEqual([]);
});
it('orienta a concluir a conexão pendente antes de oferecer vínculo no painel',async()=>{
  mount({dashboard:true});
  const link=await screen.findByRole('link',{name:/Em espera/});
  expect(link).toHaveAttribute('href','/channels/'+id(6));
  expect(link).toHaveTextContent('Conferir conexão');
  expect(link).not.toHaveTextContent('Vincular bot');
});
it('mostra reservas oficiais do LAB sem tratá-las como números prontos para ativar',async()=>{
  const {writes}=mount({dashboard:true,reservations:true});
  const panel=await screen.findByRole('region',{name:'Atendimento por número'});
  expect(await within(panel).findByText('Recepção oficial')).toBeVisible();
  expect(within(panel).queryByText(/Reserva de fora|Já conectada/)).toBeNull();
  await click('Vincular pelo bot');
  const modal=within(await screen.findByRole('dialog'));
  expect(await modal.findByText('Recepção oficial')).toBeVisible();
  expect(modal.queryByRole('checkbox')).toBeNull();
  expect(modal.getByRole('button',{name:'Revisar vínculo'})).toBeDisabled();
  expect(modal.getByRole('link',{name:'Configurar Meta oficial'})).toHaveAttribute('href','/channels/meta/connect');
  expect(writes).toEqual([]);
});
it('oferece ao leitor sem canais um ensaio isolado de QR e Meta sem escrita ou consulta extra',async()=>{
  const {request}=mount({dashboard:true,viewer:true,reservations:true});
  const launch=await screen.findByRole('button',{name:'Experimentar com exemplos'},{timeout:5000});
  expect(screen.queryByRole('button',{name:'Vincular pelo bot'})).toBeNull();
  expect(screen.queryByText('Recepção oficial')).toBeNull();
  const before=request.mock.calls.length;
  fireEvent.click(launch);
  const modal=within(await screen.findByRole('dialog'));
  expect(modal.getByText(/dados fictícios/i)).toBeVisible();
  await select(/Comercial.*Meta oficial/);
  await select(/Plantão.*QR Code/);
  await click('Revisar exemplo');
  expect(modal.getByRole('button',{name:'Simular vínculo'})).toBeDisabled();
  await select(/Revisei/);
  await click('Simular vínculo');
  expect(modal.getByText(/2 caixas na simulação/)).toBeVisible();
  expect(screen.queryByText('Vínculo confirmado')).toBeNull();
  await click('Concluir');
  fireEvent.click(launch);
  expect(await screen.findByRole('checkbox',{name:/Plantão/})).not.toBeChecked();
  expect(request).toHaveBeenCalledTimes(before);
});
it.each([{viewer:true},{disabled:true}])('respeita a permissão da empresa %o',async opts=>{
  mount(opts);await screen.findByRole('button',{name:'Recepção'});
  expect(screen.queryByRole('button',{name:'Vincular caixas'})).toBeNull();
});
