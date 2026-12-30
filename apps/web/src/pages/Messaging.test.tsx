// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MessagingChannelsResponseSchema } from '@jrc/contracts';

import { ApiClientError, type ApiClient } from '../api/client.js';
import { SessionProvider } from '../auth/SessionProvider.js';
import { MessagingPage } from './Messaging.js';

const ORGANIZATION_ID = '92776cb0-bcba-45c0-98a3-2937fefdfdaf';
const CHANNEL_ID = '11111111-2222-4333-8444-555555555555';
const CONVERSATION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CONTACT_ID = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const MESSAGE_ID = 'cccccccc-dddd-4eee-8fff-000000000000';

type Role = 'OWNER' | 'ADMIN' | 'OPERATOR' | 'VIEWER';

function session(role: Role) {
  const activeOrganization = {
    id: ORGANIZATION_ID,
    name: 'JRC Matriz',
    slug: 'jrc-matriz',
    role,
  };
  return {
    user: { id: '8e757fb4-18ff-4c20-841b-19f282ece546', email: 'owner@example.test' },
    activeOrganization,
    organizations: [activeOrganization],
  };
}

function clientFor(
  request: ApiClient['request'],
  role: Role = 'OWNER',
  registerTenantPurge: ApiClient['registerTenantPurge'] = vi.fn(() => () => undefined),
): ApiClient {
  return {
    restore: vi.fn(async () => session(role)),
    request,
    registerTenantPurge,
    subscribeToSessionExpiration: vi.fn(() => () => undefined),
    login: vi.fn(),
    selectOrganization: vi.fn(),
    switchOrganization: vi.fn(),
    logout: vi.fn(),
  } as unknown as ApiClient;
}

function renderPage(client: ApiClient) {
  return render(
    <SessionProvider client={client}>
      <MessagingPage />
    </SessionProvider>,
  );
}

function loadedRequest(overrides: {
  mode?: 'BOT' | 'HUMAN';
  provider?: 'META' | 'BAILEYS';
  templateBodyVariableCount?: number;
  templateStatus?: string;
  onMutation?: (path: string, init?: RequestInit) => unknown;
} = {}): ApiClient['request'] {
  return vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') return overrides.onMutation?.(path, init);
    if (path === '/v1/messaging/channels') {
      return MessagingChannelsResponseSchema.parse({ data: [{
        id: CHANNEL_ID, provider: overrides.provider ?? 'META', botPublicId: 'jrc-welcome', ownerRevision: 3,
      }] });
    }
    if (path === `/v1/messaging/channels/${CHANNEL_ID}/templates`) {
      return { data: [
        {
          id: 'template-approved',
          name: 'welcome_pt',
          language: 'pt_BR',
          status: overrides.templateStatus ?? 'APPROVED',
          category: 'UTILITY',
          bodyVariableCount: overrides.templateBodyVariableCount ?? 2,
        },
        {
          id: 'template-paused',
          name: 'promo_paused',
          language: 'pt_BR',
          status: 'PAUSED',
          category: 'MARKETING',
          bodyVariableCount: 0,
        },
        {
          id: 'template-unsupported',
          name: 'media_header',
          language: 'pt_BR',
          status: overrides.templateStatus === 'REJECTED' ? 'REJECTED' : 'APPROVED',
          category: 'UTILITY',
          bodyVariableCount: null,
        },
      ] };
    }
    if (path === `/v1/messaging/channels/${CHANNEL_ID}/conversations`) {
      return { data: [{
        id: CONVERSATION_ID,
        channelId: CHANNEL_ID,
        contactId: CONTACT_ID,
        mode: overrides.mode ?? 'BOT',
      }] };
    }
    if (path === `/v1/messaging/conversations/${CONVERSATION_ID}`) {
      return { id: CONVERSATION_ID, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: overrides.mode ?? 'BOT' };
    }
    if (path === `/v1/messaging/conversations/${CONVERSATION_ID}/messages`) {
      return { data: [{
        id: MESSAGE_ID,
        direction: 'INCOMING',
        state: 'DELIVERED',
        text: 'Olá, preciso de ajuda',
      }] };
    }
    if(path===`/v1/messaging/conversations/${CONVERSATION_ID}/qr-outbound-observations`)return {data:[]};
    if(path===`/v1/messaging/conversations/${CONVERSATION_ID}/qr-dispatch-attempts`)return {data:[]};
    throw new Error(`unexpected request ${path}`);
  }) as ApiClient['request'];
}

describe('MessagingPage', () => {
  it('refreshes the remote attendance mode with the history without losing the draft or changing attendance', async () => {
    const base = loadedRequest();
    let human = false;
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === `/v1/messaging/conversations/${CONVERSATION_ID}`) {
        return { id: CONVERSATION_ID, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: human ? 'HUMAN' : 'BOT' };
      }
      return base(path, init);
    }) as ApiClient['request'];
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Responder'), { target: { value: 'Resposta em preparação' } });
    human = true;
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar histórico' }));
    expect(await screen.findByText('Modo: Atendimento humano')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retomar bot' })).toBeEnabled();
    expect(screen.getByLabelText('Responder')).toHaveValue('Resposta em preparação');
    expect((request as ReturnType<typeof vi.fn>).mock.calls.some(([, init]) => init?.method && init.method !== 'GET')).toBe(false);
  });

  it('does not overwrite a confirmed human takeover with an older refresh response', async () => {
    const base = loadedRequest();
    let refreshing = false, resolve: ((value: unknown) => void) | null = null;
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === `/v1/messaging/conversations/${CONVERSATION_ID}` && refreshing) return new Promise(r => { resolve = r; });
      return base(path, init);
    }) as ApiClient['request'];
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');
    refreshing = true;
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar histórico' }));
    await waitFor(() => expect(resolve).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Assumir atendimento' }));
    await screen.findByText('Modo: Atendimento humano');
    await act(async () => { resolve!({ id: CONVERSATION_ID, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: 'BOT' }); });
    expect(screen.getByText('Modo: Atendimento humano')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retomar bot' })).toBeEnabled();
  });

  it('keeps confirmed human attendance when history was refreshed during the pending takeover', async () => {
    const base = loadedRequest();
    let takingOver = false;
    let confirmTakeover: ((value: unknown) => void) | null = null;
    let finishRefresh: ((value: unknown) => void) | null = null;
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === `/v1/messaging/conversations/${CONVERSATION_ID}/mode` && init?.method === 'PATCH') {
        takingOver = true;
        return new Promise(resolve => { confirmTakeover = resolve; });
      }
      if (path === `/v1/messaging/conversations/${CONVERSATION_ID}` && takingOver) {
        return new Promise(resolve => { finishRefresh = resolve; });
      }
      return base(path, init);
    }) as ApiClient['request'];
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.click(screen.getByRole('button', { name: 'Assumir atendimento' }));
    await waitFor(() => expect(confirmTakeover).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar histórico' }));
    await waitFor(() => expect(finishRefresh).not.toBeNull());
    await act(async () => { confirmTakeover!({ updated: true }); });
    await screen.findByText('Modo: Atendimento humano');
    await act(async () => {
      finishRefresh!({ id: CONVERSATION_ID, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: 'BOT' });
    });
    expect(screen.getByText('Modo: Atendimento humano')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retomar bot' })).toBeEnabled();
  });

  it('does not apply a late history refresh to the next selected conversation', async () => {
    const second = '22222222-3333-4444-8555-666666666666';
    const base = loadedRequest();
    let refreshing = false, resolve: (value: unknown) => void = () => {};
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === `/v1/messaging/channels/${CHANNEL_ID}/conversations`) {
        return { data: [CONVERSATION_ID, second].map(id => ({ id, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: 'BOT' })) };
      }
      if (path === `/v1/messaging/conversations/${CONVERSATION_ID}` && refreshing) return new Promise(r => { resolve = r; });
      if (path === `/v1/messaging/conversations/${second}`) return { id: second, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: 'BOT' };
      if (path === `/v1/messaging/conversations/${second}/messages`) return { data: [{ id: MESSAGE_ID, direction: 'INCOMING', state: 'DELIVERED', text: 'Histórico da segunda conversa' }] };
      return base(path, init);
    }) as ApiClient['request'];
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');
    refreshing = true;
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar histórico' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(`/v1/messaging/conversations/${CONVERSATION_ID}`, expect.anything()));
    fireEvent.change(screen.getByLabelText('Conversa'), { target: { value: second } });
    await screen.findByText('Histórico da segunda conversa');
    await act(async () => { resolve({ id: CONVERSATION_ID, channelId: CHANNEL_ID, contactId: CONTACT_ID, mode: 'HUMAN' }); });
    expect(screen.getByLabelText('Conversa')).toHaveValue(second);
    expect(screen.getByText('Modo: Bot')).toBeVisible();
    expect(screen.queryByText('Olá, preciso de ajuda')).toBeNull();
  });

  it('explains the separate explicit resume for the selected human conversation without writing on load',async()=>{
    const request=loadedRequest({mode:'HUMAN'});renderPage(clientFor(request));
    expect(await screen.findByText(/A retomada vale somente para a conversa selecionada/)).toBeVisible();
    expect(await screen.findByRole('button',{name:'Retomar bot'})).toBeEnabled();
    expect((request as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.method&&call[1].method!=='GET')).toBe(false);
  });
  it('invalida os dois painéis de reconciliação após abandonar uma tentativa',async()=>{
    const observationId='dddddddd-eeee-4fff-8000-111111111111',attemptId='eeeeeeee-ffff-4000-8111-222222222222';
    const base=loadedRequest({provider:'BAILEYS'});let abandoned=false;
    const request=vi.fn(async(path:string,init?:RequestInit)=>{
      if(path===`/v1/messaging/qr-dispatch-attempts/${attemptId}/abandon`&&init?.method==='POST'){
        abandoned=true;return {id:attemptId,messageId:MESSAGE_ID,revision:3,state:'ABANDONED'};
      }
      if(path===`/v1/messaging/conversations/${CONVERSATION_ID}/qr-dispatch-attempts`)return {data:[{id:attemptId,messageId:MESSAGE_ID,revision:abandoned?3:2,state:abandoned?'ABANDONED':'UNKNOWN'}]};
      if(path===`/v1/messaging/conversations/${CONVERSATION_ID}/qr-outbound-observations`)return {data:[{id:observationId,revision:1,blocking:!abandoned,disposition:'RECONCILE',reason:abandoned?'QR_ABANDONED_ATTEMPT_UNRESOLVED':'QR_ACK_PENDING',attempts:[{id:attemptId,messageId:MESSAGE_ID,state:abandoned?'ABANDONED':'UNKNOWN'}]}]};
      return base(path,init);
    }) as ApiClient['request'];
    renderPage(clientFor(request));
    fireEvent.click(await screen.findByRole('button',{name:'Abandonar tentativa sem reenvio'}));
    fireEvent.change(screen.getByLabelText('Motivo do abandono da tentativa'),{target:{value:'Resultado incerto, abandono sem envio'}});
    fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(screen.getByRole('button',{name:'Confirmar abandono da tentativa'}));
    await screen.findByText('A autoria continua indefinida após abandono. A saída não foi reenviada nem atribuída a uma pessoa.');
    expect(screen.queryByText('Novas ações nesta conversa aguardam a reconciliação.')).toBeNull();
    await screen.findByText(/Abandonada sem confirmação de entrega/);
    expect((request as ReturnType<typeof vi.fn>).mock.calls.filter(([path])=>String(path).endsWith('/qr-outbound-observations')).length).toBeGreaterThan(1);
  });
  it('identifica saída externa observada sem inventar agente no histórico',async()=>{
    const base=loadedRequest({provider:'BAILEYS'});
    const request=vi.fn(async(path:string,init?:RequestInit)=>path===`/v1/messaging/conversations/${CONVERSATION_ID}/messages`?
      {data:[{id:MESSAGE_ID,direction:'OUTGOING',source:'EXTERNAL_OBSERVED',state:'SENT',text:'Texto do aparelho'}]}:base(path,init)) as ApiClient['request'];
    renderPage(clientFor(request));
    await screen.findByText('Texto do aparelho');
    expect(screen.getByText('Saída observada no WhatsApp · SENT')).toBeTruthy();
  });
  it.each(['BOT','HUMAN'] as const)('preserves the selected conversation and draft when the current channel is selected again (%s)',async mode=>{
    renderPage(clientFor(loadedRequest({mode})));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Responder'),{target:{value:'Rascunho da conversa atual'}});
    fireEvent.change(screen.getByLabelText('Canal WhatsApp'),{target:{value:CHANNEL_ID}});
    expect(screen.getByLabelText('Conversa')).toHaveValue(CONVERSATION_ID);
    expect(screen.getByLabelText('Responder')).toHaveValue('Rascunho da conversa atual');
    expect(screen.getByText(mode==='BOT'?'Modo: Bot':'Modo: Atendimento humano')).toBeVisible();
  });
  it('keeps the second claimed conversation open when the first lookup finishes later',async()=>{
    const first='22222222-3333-4444-8555-666666666666',second='33333333-4444-4555-8666-777777777777';
    const rows=[first,second].map(id=>({conversationId:id,sessionId:id,sessionRevision:2,cycle:1,state:'WAITING_HUMAN',target:{kind:'QUEUE'}}));
    const base=loadedRequest({provider:'BAILEYS'});let resolve:(v:unknown)=>void=()=>{};
    const request=vi.fn(async(path:string,init?:RequestInit)=>{
      if(path.endsWith('/queue'))return {scope:{kind:'LOCAL',organizationId:ORGANIZATION_ID,channelId:CHANNEL_ID},data:rows};
      if(path.endsWith('/assignment'))return {...rows.find(row=>path.includes(row.conversationId)),state:'HUMAN_ACTIVE',sessionRevision:3,target:{kind:'AGENT',agentId:session('OPERATOR').user.id}};
      if(path===`/v1/messaging/conversations/${first}`)return new Promise(r=>{resolve=r;});
      if(path===`/v1/messaging/conversations/${second}`)return {id:second,channelId:CHANNEL_ID,contactId:CONTACT_ID,mode:'HUMAN'};
      if(path===`/v1/messaging/conversations/${second}/messages`)return {data:[{id:MESSAGE_ID,direction:'INCOMING',state:'DELIVERED',text:'Segunda conversa assumida'}]};
      return base(path,init);
    }) as ApiClient['request'];
    renderPage(clientFor(request,'OPERATOR'));await screen.findByText('Olá, preciso de ajuda');
    fireEvent.click(screen.getByRole('button',{name:'Consultar fila do Broker'}));
    const claims=await screen.findAllByRole('button',{name:'Assumir conversa'});
    fireEvent.click(claims[0]!);await waitFor(()=>expect(claims[1]).toBeEnabled());fireEvent.click(claims[1]!);
    await screen.findByText('Segunda conversa assumida');
    await act(async()=>{resolve({id:first,channelId:CHANNEL_ID,contactId:CONTACT_ID,mode:'HUMAN'});});
    expect(screen.getByLabelText('Conversa')).toHaveValue(second);expect(screen.getByLabelText('Responder')).toHaveValue('');
  });
  it('does not expose the local queue until the initial channel load has completed',async()=>{
    const base=loadedRequest({provider:'BAILEYS'});let resolve:(v:unknown)=>void=()=>{};
    const request=vi.fn(async(path:string,init?:RequestInit)=>path.endsWith('/conversations')?new Promise(r=>{resolve=r;}):base(path,init)) as ApiClient['request'];
    renderPage(clientFor(request,'OPERATOR'));await screen.findByText('Carregando canal…');
    expect(screen.queryByRole('button',{name:'Consultar fila do Broker'})).toBeNull();
    await act(async()=>{resolve({data:[{id:CONVERSATION_ID,channelId:CHANNEL_ID,contactId:CONTACT_ID,mode:'BOT'}]});});
    expect(await screen.findByRole('button',{name:'Consultar fila do Broker'})).toBeVisible();
  });
  it.each(['lookup','claim'])('does not reopen an assigned conversation after a later explicit selection during %s', async pending => {
    const second='22222222-3333-4444-8555-666666666666', sid='33333333-4444-4555-8666-777777777777';
    const row={conversationId:second,sessionId:sid,sessionRevision:2,cycle:1,state:'WAITING_HUMAN',target:{kind:'QUEUE'}};
    const base=loadedRequest({provider:'BAILEYS'});let claimed=false,resolve:(v:unknown)=>void=()=>{};
    const request=vi.fn(async(path:string,init?:RequestInit)=>{
      if(path.endsWith('/queue'))return {scope:{kind:'LOCAL',organizationId:ORGANIZATION_ID,channelId:CHANNEL_ID},data:[row]};
      if(path.endsWith('/assignment')){claimed=true;return pending==='claim'?new Promise(r=>{resolve=r;}):{...row,state:'HUMAN_ACTIVE',sessionRevision:3,target:{kind:'AGENT',agentId:session('OPERATOR').user.id}};}
      if(claimed&&path===`/v1/messaging/conversations/${second}`)return pending==='lookup'?new Promise(r=>{resolve=r;}):{id:second,channelId:CHANNEL_ID,contactId:CONTACT_ID,mode:'HUMAN'};
      if(path===`/v1/messaging/conversations/${second}/messages`)return {data:[{id:MESSAGE_ID,direction:'INCOMING',state:'DELIVERED',text:'Conversa tardia'}]};
      return base(path,init);
    }) as ApiClient['request'];
    renderPage(clientFor(request,'OPERATOR'));await screen.findByText('Olá, preciso de ajuda');
    fireEvent.click(screen.getByRole('button',{name:'Consultar fila do Broker'}));fireEvent.click(await screen.findByRole('button',{name:'Assumir conversa'}));
    await waitFor(()=>expect(request).toHaveBeenCalledWith(pending==='lookup'?`/v1/messaging/conversations/${second}`:`/v1/attendance/local-conversations/${second}/assignment`,expect.anything()));
    fireEvent.change(screen.getByLabelText('Conversa'),{target:{value:CONVERSATION_ID}});
    await act(async()=>{resolve(pending==='lookup'?{id:second,channelId:CHANNEL_ID,contactId:CONTACT_ID,mode:'HUMAN'}:{...row,state:'HUMAN_ACTIVE',sessionRevision:3,target:{kind:'AGENT',agentId:session('OPERATOR').user.id}});});
    expect(screen.getByLabelText('Conversa')).toHaveValue(CONVERSATION_ID);
    expect(screen.queryByText('Conversa tardia')).toBeNull();
  });
  it.each([true, false])('opens the confirmed queue conversation and never retains the previous composer (listed=%s)', async listed => {
    const second = '22222222-3333-4444-8555-666666666666', sessionId = '33333333-4444-4555-8666-777777777777';
    const row = {conversationId:second,sessionId,sessionRevision:2,cycle:1,state:'WAITING_HUMAN',target:{kind:'QUEUE'}};
    const base = loadedRequest({provider:'BAILEYS'}); let claimed = false;
    const request = vi.fn(async (path:string, init?:RequestInit) => {
      if(path.endsWith('/queue')) return {scope:{kind:'LOCAL',organizationId:ORGANIZATION_ID,channelId:CHANNEL_ID},data:[row]};
      if(path.endsWith('/assignment')) {claimed=true;return {...row,state:'HUMAN_ACTIVE',sessionRevision:3,target:{kind:'AGENT',agentId:session('OPERATOR').user.id}};}
      if(claimed&&path===`/v1/messaging/conversations/${second}`) return {id:second,channelId:listed?CHANNEL_ID:second,contactId:CONTACT_ID,mode:'HUMAN'};
      if(path===`/v1/messaging/conversations/${second}/messages`) return {data:[{id:MESSAGE_ID,direction:'INCOMING',state:'DELIVERED',text:'Histórico da conversa assumida'}]};
      if(path.endsWith('/text')) return {id:MESSAGE_ID,state:'ACCEPTED'};
      return base(path,init);
    }) as ApiClient['request'];
    renderPage(clientFor(request,'OPERATOR')); await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Responder'),{target:{value:'Rascunho para a conversa anterior'}});
    fireEvent.click(screen.getByRole('button',{name:'Consultar fila do Broker'}));
    fireEvent.click(await screen.findByRole('button',{name:'Assumir conversa'}));
    if(listed) {
      await screen.findByText('Histórico da conversa assumida');
      expect(screen.getByLabelText('Conversa')).toHaveValue(second);
      expect(screen.getByLabelText('Responder')).toHaveValue('');
      expect(screen.queryByText('Olá, preciso de ajuda')).toBeNull();
      fireEvent.change(screen.getByLabelText('Responder'),{target:{value:'Resposta para B'}});
      fireEvent.click(screen.getByRole('button',{name:'Enviar mensagem'}));
      await waitFor(()=>expect(request).toHaveBeenCalledWith(`/v1/messaging/channels/${CHANNEL_ID}/text`,expect.objectContaining({body:JSON.stringify({conversationId:second,text:'Resposta para B'})})));
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent(/conversa assumida não está disponível/i);
      expect(screen.queryByLabelText('Responder')).toBeNull();
      expect(screen.queryByText('Olá, preciso de ajuda')).toBeNull();
    }
  });
  it('rejects a channel response without ownerRevision before loading history or enabling mutations', async () => {
    const request = vi.fn(async (path: string) => {
      if (path === '/v1/messaging/channels') return { data: [{
        id: CHANNEL_ID, provider: 'META', botPublicId: 'jrc-welcome',
      }] };
      throw new Error(`Unexpected request after invalid channel response: ${path}`);
    }) as ApiClient['request'];
    renderPage(clientFor(request, 'ADMIN'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/resposta inv\u00e1lida/);
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Enviar mensagem' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assumir atendimento' })).not.toBeInTheDocument();
  });

  it('submete modelo de texto para revisão Meta e apresenta estado pendente', async () => {
    const mutations: Array<{ path: string; init?: RequestInit }> = [];
    const request = loadedRequest({ onMutation(path, init) {
      mutations.push({ path, ...(init ? { init } : {}) });
      return { id: '123456789012345', name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', status: 'PENDING' };
    } });
    renderPage(clientFor(request, 'ADMIN'));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Nome do novo template'), { target: { value: 'aviso_entrega' } });
    fireEvent.change(screen.getByLabelText('Texto do novo template'), { target: { value: 'Seu pedido está pronto.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
    await waitFor(() => expect(mutations).toHaveLength(1));
    expect(mutations[0]?.path).toBe(`/v1/messaging/channels/${CHANNEL_ID}/templates`);
    expect(mutations[0]?.init?.method).toBe('POST');
    expect(new Headers(mutations[0]?.init?.headers).get('Idempotency-Key')).toMatch(/^[a-f0-9-]{36}$/i);
    expect(JSON.parse(String(mutations[0]?.init?.body))).toEqual({
      name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', body: 'Seu pedido está pronto.',
    });
    expect(await screen.findByText(/aviso_entrega.*PENDING/i)).toBeVisible();
  });
  it('não apresenta aprovação presumida quando Graph confirmou apenas o ID', async () => {
    const request = loadedRequest({ onMutation() {
      return { id: '123456789012346', name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', status: 'STATUS_NOT_RETURNED' };
    } });
    renderPage(clientFor(request, 'ADMIN'));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Nome do novo template'), { target: { value: 'aviso_entrega' } });
    fireEvent.change(screen.getByLabelText('Texto do novo template'), { target: { value: 'Seu pedido está pronto.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
    expect(await screen.findByText(/status ainda não confirmado/i)).toBeVisible();
    expect(screen.queryByText(/aviso_entrega.*APPROVED/i)).not.toBeInTheDocument();
  });
  it('edita cabeçalho, rodapé, botões e exemplos sem somar o sufixo ao corpo ou permitir envio incompleto', async () => {
    const submissions: unknown[] = [];
    const request = loadedRequest({ onMutation(_path, init) {
      submissions.push(JSON.parse(String(init?.body)));
      return { id: '123456789012345', name: 'compra', language: 'pt_BR', category: 'MARKETING', status: 'APPROVED' };
    } });
    renderPage(clientFor(request, 'ADMIN'));
    await screen.findByText('Olá, preciso de ajuda');
    const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    change('Nome do novo template', 'compra');
    change('Categoria do novo template', 'MARKETING');
    change('Cabeçalho de texto', 'Oferta de {{1}}');
    change('Exemplo do cabeçalho {{1}}', 'junho');
    change('Texto do novo template', 'Olá, {{1}}! Para o item {{2}}, use o cupom {{3}} no site.');
    change('Exemplo do corpo {{1}}', 'Ana');
    change('Exemplo do corpo {{2}}', 'Livro');
    change('Exemplo do corpo {{3}}', 'CUPOM');
    change('Rodapé', 'Responda SAIR');
    click('Adicionar resposta rápida');
    click('Adicionar link');
    change('Texto do botão 1', 'Ajuda');
    change('Texto do botão 2', 'Finalizar');
    change('URL do botão 2', 'https://example.org/{{1}}');
    click('Mover botão 2 para cima');
    expect(screen.queryByLabelText('Exemplo do corpo {{4}}')).not.toBeInTheDocument();
    click('Enviar para aprovação da Meta');
    expect(submissions).toHaveLength(0);
    change('Exemplo de sufixo do botão 1', 'teste');
    expect(screen.getByText('Olá, Ana! Para o item Livro, use o cupom CUPOM no site.')).toBeVisible();
    click('Enviar para aprovação da Meta');
    await waitFor(() => expect(submissions).toHaveLength(1));
    expect(submissions[0]).toEqual({
      name: 'compra', category: 'MARKETING', language: 'pt_BR',
      header: 'Oferta de {{1}}', headerExample: 'junho', footer: 'Responda SAIR',
      body: 'Olá, {{1}}! Para o item {{2}}, use o cupom {{3}} no site.', bodyExamples: ['Ana', 'Livro', 'CUPOM'],
      buttons: [{ type: 'URL', text: 'Finalizar', url: 'https://example.org/{{1}}', example: 'teste' },
        { type: 'QUICK_REPLY', text: 'Ajuda' }],
    });
    expect(await screen.findByText(/compra.*APPROVED/)).toBeVisible();
    expect(screen.queryByRole('option', { name: /compra/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Texto do botão 1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Rodapé')).toHaveValue('');
  });
  it.each(['Consultar status de aviso_entrega', 'Atualizar status dos templates'])(
    'descarta o recibo PENDING ao confirmar a aprovação com %s', async action => {
      const submitted = { id: '123456789012346', name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', status: 'PENDING' };
      const approved = { ...submitted, status: 'APPROVED', bodyVariableCount: 0 };
      const submit = vi.fn(() => submitted);
      const base = loadedRequest({ onMutation: submit });
      const catalog = `/v1/messaging/channels/${CHANNEL_ID}/templates`;
      const request = vi.fn(async (path: string, init?: RequestInit) => {
        if (path === catalog && init?.method !== 'POST' && submit.mock.calls.length) return { data: [approved] };
        if (path === `${catalog}/${submitted.id}/status`) return {
          observation: 'OBSERVED', id: submitted.id, checkedAt: '2026-09-25T12:00:00.000Z', template: approved,
        };
        return base(path, init);
      }) as ApiClient['request'];
      renderPage(clientFor(request, 'ADMIN'));
      await screen.findByText('Olá, preciso de ajuda');
      fireEvent.change(screen.getByLabelText('Nome do novo template'), { target: { value: submitted.name } });
      fireEvent.change(screen.getByLabelText('Texto do novo template'), { target: { value: 'Seu pedido está pronto.' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
      expect(await screen.findByText(/aviso_entrega.*PENDING/)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: action }));
      const row = screen.getByText(submitted.name).closest('li')!;
      expect(await within(row).findByText('APPROVED')).toBeVisible();
      expect(screen.queryByText(/aviso_entrega.*PENDING/)).not.toBeInTheDocument();
      expect(submit).toHaveBeenCalledTimes(1);
    },
  );
  it('consulta a revisão oficial do template e distingue aprovação de ID ainda não observado', async () => {
    const submittedId = '123456789012346';
    const base = loadedRequest({ onMutation() {
      return { id: submittedId, name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', status: 'STATUS_NOT_RETURNED' };
    } });
    let observed = false;
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === `/v1/messaging/channels/${CHANNEL_ID}/templates/${submittedId}/status`) {
        return observed
          ? { observation: 'OBSERVED', id: submittedId, checkedAt: '2026-09-25T12:00:00.000Z',
            template: { id: submittedId, name: 'aviso_entrega', language: 'pt_BR', category: 'UTILITY', status: 'APPROVED', bodyVariableCount: 0 } }
          : { observation: 'NOT_OBSERVED', id: submittedId, checkedAt: '2026-09-25T11:00:00.000Z' };
      }
      return base(path, init);
    }) as ApiClient['request'];
    renderPage(clientFor(request, 'ADMIN'));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Nome do novo template'), { target: { value: 'aviso_entrega' } });
    fireEvent.change(screen.getByLabelText('Texto do novo template'), { target: { value: 'Seu pedido está pronto.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
    const check = await screen.findByRole('button', { name: 'Consultar status de aviso_entrega' });
    fireEvent.click(check);
    expect(await screen.findByText(/ainda não aparece na WABA/i)).toBeVisible();
    expect(screen.queryByText(/status ainda não confirmado/i)).not.toBeInTheDocument();
    const pendingRow = screen.getByText('aviso_entrega').closest('li');
    expect(pendingRow).not.toBeNull();
    expect(within(pendingRow!).queryByText('APPROVED')).not.toBeInTheDocument();
    observed = true;
    fireEvent.click(check);
    expect(await screen.findByText(/status consultado na Meta/i)).toBeVisible();
    const approvedRow = screen.getByText('aviso_entrega').closest('li');
    expect(approvedRow).not.toBeNull();
    expect(within(approvedRow!).getByText('APPROVED')).toBeVisible();
  });
  it('orienta consulta da lista após resposta incerta sem repetir a submissão automaticamente', async () => {
    const request = loadedRequest({ onMutation() {
      throw new ApiClientError('Serviço temporariamente indisponível.', 503, undefined, 'META_TEMPLATE_SUBMISSION_UNKNOWN');
    } });
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');
    fireEvent.change(screen.getByLabelText('Nome do novo template'), { target: { value: 'aviso_entrega' } });
    fireEvent.change(screen.getByLabelText('Texto do novo template'), { target: { value: 'Seu pedido está pronto.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
    expect(await screen.findByText(/Atualize a lista antes de tentar novamente/i)).toBeVisible();
    const submissions = () => vi.mocked(request).mock.calls.filter(([path, init]) => path === `/v1/messaging/channels/${CHANNEL_ID}/templates` && init?.method === 'POST');
    expect(submissions()).toHaveLength(1);
    const firstKey = new Headers(submissions()[0]?.[1]?.headers).get('Idempotency-Key');
    expect(firstKey).toMatch(/^[a-f0-9-]{36}$/i);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para aprovação da Meta' }));
    await waitFor(() => expect(submissions()).toHaveLength(2));
    expect(new Headers(submissions()[1]?.[1]?.headers).get('Idempotency-Key')).toBe(firstKey);
  });
  it.each(['OPERATOR', 'VIEWER'] as const)('oculta criação de template para %s', async role => {
    renderPage(clientFor(loadedRequest(), role));
    await screen.findByText('Olá, preciso de ajuda');
    expect(screen.queryByRole('button', { name: 'Enviar para aprovação da Meta' })).not.toBeInTheDocument();
  });
  it('não oferece criação de template para caixa QR', async () => {
    renderPage(clientFor(loadedRequest({ provider: 'BAILEYS' })));
    await screen.findByText('Olá, preciso de ajuda');
    expect(screen.queryByRole('button', { name: 'Enviar para aprovação da Meta' })).not.toBeInTheDocument();
  });
  it('shows the honest empty state when no Meta channel is configured', async () => {
    const request = vi.fn(async (path: string) => {
      if (path === '/v1/messaging/channels') return { data: [] };
      throw new Error(`unexpected request ${path}`);
    }) as ApiClient['request'];

    renderPage(clientFor(request));

    expect(await screen.findByText('Nenhum canal configurado')).toBeVisible();
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/demonstração/i)).not.toBeInTheDocument();
  });

  it('loads channels, templates, conversations, and ordered message history', async () => {
    renderPage(clientFor(loadedRequest()));

    expect(await screen.findByRole('heading', { name: 'Conversas' })).toBeVisible();
    expect(await screen.findByText('Olá, preciso de ajuda')).toBeVisible();
    expect(screen.getByLabelText('Canal WhatsApp')).toHaveValue(CHANNEL_ID);
    expect(screen.getByLabelText('Conversa')).toHaveValue(CONVERSATION_ID);
    expect(screen.getByText('welcome_pt')).toBeVisible();
    expect(screen.getAllByText('APPROVED')).toHaveLength(2);
    expect(screen.getByText('promo_paused')).toBeVisible();
    expect(screen.getByText('PAUSED')).toBeVisible();
    expect(screen.getByText('Entrada · DELIVERED')).toBeVisible();

    const modelSelect = screen.getByLabelText('Modelo aprovado');
    expect(within(modelSelect).getByRole('option', { name: 'welcome_pt · pt_BR' })).toBeVisible();
    expect(within(modelSelect).queryByRole('option', { name: /promo_paused/ })).not.toBeInTheDocument();
    expect(within(modelSelect).queryByRole('option', { name: /media_header/ })).not.toBeInTheDocument();
  });

  it('sends ordered BODY variables only for a supported approved template', async () => {
    const mutations: Array<{ path: string; init?: RequestInit }> = [];
    const request = loadedRequest({
      onMutation(path, init) {
        mutations.push({ path, ...(init === undefined ? {} : { init }) });
        return { accepted: true };
      },
    });
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');

    fireEvent.change(screen.getByLabelText('Modelo aprovado'), {
      target: { value: 'template-approved' },
    });
    fireEvent.change(screen.getByLabelText('Variável 1'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByLabelText('Variável 2'), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar template' }));

    await waitFor(() => expect(mutations).toHaveLength(1));
    expect(mutations[0]?.path).toBe(`/v1/messaging/channels/${CHANNEL_ID}/messages`);
    expect(mutations[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(mutations[0]?.init?.body))).toEqual({
      conversationId: CONVERSATION_ID,
      name: 'welcome_pt',
      language: 'pt_BR',
      variables: ['Ana', '42'],
    });
    expect(new Headers(mutations[0]?.init?.headers).get('Idempotency-Key')).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it('sends an approved fixed BODY without variable inputs', async () => {
    const mutations: Array<{ path: string; init?: RequestInit }> = [];
    const request = loadedRequest({
      templateBodyVariableCount: 0,
      onMutation(path, init) {
        mutations.push({ path, ...(init === undefined ? {} : { init }) });
        return { accepted: true };
      },
    });
    renderPage(clientFor(request));
    await screen.findByText('Olá, preciso de ajuda');

    expect(screen.queryByLabelText('Variável 1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar template' }));

    await waitFor(() => expect(mutations).toHaveLength(1));
    expect(JSON.parse(String(mutations[0]?.init?.body)).variables).toEqual([]);
  });

  it('does not enable sending when no approved template exists', async () => {
    const request = loadedRequest({ templateStatus: 'REJECTED' });
    renderPage(clientFor(request));

    await screen.findByText('Olá, preciso de ajuda');

    expect(screen.getByText('Nenhum template aprovado compatível disponível.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Enviar template' })).toBeDisabled();
  });

  it('lets an operator assume a bot conversation through the mode endpoint', async () => {
    const mutations: Array<{ path: string; init?: RequestInit }> = [];
    const request = loadedRequest({
      onMutation(path, init) {
        mutations.push({ path, ...(init === undefined ? {} : { init }) });
        return { updated: true };
      },
    });
    renderPage(clientFor(request, 'OPERATOR'));
    await screen.findByText('Olá, preciso de ajuda');

    fireEvent.click(screen.getByRole('button', { name: 'Assumir atendimento' }));

    await waitFor(() => expect(mutations).toHaveLength(1));
    expect(mutations[0]?.path).toBe(
      `/v1/messaging/conversations/${CONVERSATION_ID}/mode`,
    );
    expect(mutations[0]?.init?.method).toBe('PATCH');
    expect(JSON.parse(String(mutations[0]?.init?.body))).toEqual({ mode: 'HUMAN' });
    expect(await screen.findByText('Modo: Atendimento humano')).toBeVisible();
  });

  it.each(['OWNER','ADMIN','OPERATOR','VIEWER'] as const)('uses only the JRC automation journey for %s',async(role)=>{
    renderPage(clientFor(loadedRequest(),role));await screen.findByText('Olá, preciso de ajuda');
    expect(screen.queryByText(/Typebot|n8n|Evolution/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('ID público do fluxo')).not.toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Gerenciar automações'})).toHaveAttribute('href','/automations');
  });

  it('keeps viewer access read-only', async () => {
    const request = loadedRequest();
    renderPage(clientFor(request, 'VIEWER'));

    expect(await screen.findByText('Olá, preciso de ajuda')).toBeVisible();
    expect(screen.getByText('Seu acesso é somente leitura.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Assumir atendimento' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar template' })).not.toBeInTheDocument();
  });

  it('aborts pending work and clears conversation state on tenant purge', async () => {
    let purge: (() => void) | undefined;
    let pendingSignal: AbortSignal | undefined;
    const registerTenantPurge: ApiClient['registerTenantPurge'] = vi.fn((handler) => {
      purge = handler;
      return () => undefined;
    });
    const request = vi.fn((path: string, init?: RequestInit) => {
      if (path === '/v1/messaging/channels') {
        pendingSignal = init?.signal ?? undefined;
        return new Promise(() => undefined);
      }
      throw new Error(`unexpected request ${path}`);
    }) as ApiClient['request'];
    renderPage(clientFor(request, 'OWNER', registerTenantPurge));
    await waitFor(() => expect(pendingSignal).toBeInstanceOf(AbortSignal));

    purge?.();

    expect(pendingSignal?.aborted).toBe(true);
    expect(screen.queryByLabelText('Canal Meta')).not.toBeInTheDocument();
    expect(screen.queryByText('Olá, preciso de ajuda')).not.toBeInTheDocument();
  });
});

describe('official WhatsApp conversation scope',()=>{
  it('loads only the selected Meta channel even when QR is first',async()=>{
    const fallback=loadedRequest();
    const other='99999999-2222-4333-8444-555555555555';
    const request=vi.fn(async(path:string,init?:RequestInit)=>path==='/v1/messaging/channels'?{data:[
      {id:other,provider:'BAILEYS',botPublicId:null,ownerRevision:0},
      {id:CONTACT_ID,provider:'META',botPublicId:null,ownerRevision:0},
      {id:CHANNEL_ID,provider:'META',botPublicId:null,ownerRevision:0},
    ]}:fallback(path,init)) as ApiClient['request'];
    render(<SessionProvider client={clientFor(request)}><MessagingPage metaChannel={CHANNEL_ID}/></SessionProvider>);
    expect(await screen.findByText('welcome_pt')).toBeVisible();
    expect(within(screen.getByLabelText('Canal WhatsApp')).getAllByRole('option')).toHaveLength(1);
    expect(screen.queryByText(/QR Code/i)).toBeNull();
    expect(vi.mocked(request).mock.calls.some(([path])=>path.includes(other)||path.includes(CONTACT_ID))).toBe(false);
  });
  it.each(['all',CHANNEL_ID,'not-a-channel'])('never falls back to QR for %s',async metaChannel=>{
    const request=loadedRequest({provider:'BAILEYS'});
    render(<SessionProvider client={clientFor(request)}><MessagingPage metaChannel={metaChannel}/></SessionProvider>);
    expect(await screen.findByText('Nenhum canal oficial disponível')).toBeVisible();
    expect(screen.queryByText(/QR Code/i)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
