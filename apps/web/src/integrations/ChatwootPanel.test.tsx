// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ChatwootPanel } from "./ChatwootPanel.js";
import { StrictMode } from "react";
const id = "81555d45-b1a2-4a3f-ab95-c1459b0df0d0";
const status = {
  configured: true,
  baseUrl: "https://conversas.test",
  provisioningAvailable: false,
  account: null,
  connections: [],
  jobs: {},
};
afterEach(cleanup);
it('distinguishes historical work from live messages and counts its pending lane',async()=>{
 const request=vi.fn(async(path:string)=>path===''?{...status,jobs:{HISTORY_PENDING:2}}:path==='/jobs'?{data:[{
  id,integrationId:id,messageId:id,kind:'MIRROR_MESSAGE',historical:true,status:'HISTORY_PENDING',attempts:0,lastError:null,operation:null,
  createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),
 }]}:{data:[]});
 render(<ChatwootPanel request={request} canManage platform={false}/>);
 expect(await screen.findByText('Histórico → JRC Conversas')).toBeVisible();
 expect(screen.getByText('Histórico aguardando importação')).toBeVisible();
 expect(screen.getByText('2')).toBeVisible();
});
it('finds jobs by exact message UUID even outside the recent list and ignores a stale lookup', async () => {
  const olderId = 'fcfce556-0964-474b-a477-68fa4fe6d4a2';
  const recent = {
    id, integrationId: id, messageId: id, kind: 'MIRROR_MESSAGE', historical: false, status: 'SUCCEEDED',
    attempts: 1, lastError: null, operation: null, createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:01:00.000Z',
  };
  const oldJob = { ...recent, id: olderId, status: 'UNKNOWN' };
  let finishLookup!: (value: { data: (typeof oldJob)[] }) => void;
  const lookup = new Promise<{ data: (typeof oldJob)[] }>(resolve => { finishLookup = resolve; });
  const request = vi.fn(async (path: string) => {
    if (path === '') return status;
    if (path === '/jobs') return { data: [recent] };
    if (path === '/jobs?searchId=' + id) return lookup;
    return { data: [] };
  });
  render(<ChatwootPanel request={request} canManage={false} platform={false} />);
  const search = await screen.findByRole('searchbox', { name: 'Buscar por ID de mensagem ou tarefa' });
  expect(await screen.findByText(id, { selector: 'code' })).toBeVisible();
  fireEvent.change(search, { target: { value: id.slice(0, 6) } });
  expect(screen.getByText(id, { selector: 'code' })).toBeVisible();
  expect(request.mock.calls.filter(([path]) => path.startsWith('/jobs?'))).toHaveLength(0);
  fireEvent.change(search, { target: { value: id.toUpperCase() } });
  await waitFor(() => expect(request).toHaveBeenCalledWith('/jobs?searchId=' + id));
  fireEvent.change(search, { target: { value: '' } });
  await act(async () => { finishLookup({ data: [recent, oldJob] }); });
  expect(screen.queryByText(olderId)).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: id } });
  expect(await screen.findByText(olderId, { selector: 'code' })).toBeVisible();
  expect(screen.getAllByText(id, { selector: 'code' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Conferir entrega' })).not.toBeInTheDocument();
});
it('describes configured bindings without advertising unverified delivery as ready', async () => {
  const request = vi.fn(async (path: string) => path === '' ? { ...status,
    account: { accountId: 1, status: 'READY', lastError: null, hasCredential: true },
    connections: [{ id, channelId: id, name: 'Comercial', inboxId: 31, status: 'READY', webhookUrl: 'https://broker.test/events', lastError: null }],
  } : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  expect(await screen.findByText('Vínculos configurados')).toBeVisible();
  expect(screen.queryByText('Caixas prontas')).not.toBeInTheDocument();
  expect(screen.getByText(/A configuração da caixa não confirma/)).toBeVisible();
  expect(screen.getByRole('list', { name: 'Etapas para integrar a central' })).toBeVisible();
});
it('keeps new control/embed surfaces hidden when flags are off without hiding the integration', async () => {
  const request = vi.fn(async (path: string) => path === '' ? { ...status, controlEnabled: false, embedEnabled: false,
    account: { accountId: 1, status: 'READY', lastError: null, hasCredential: true } } : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  expect(await screen.findByText(/Conta 1 vinculada/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Preparar painel do Chatwoot' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Abrir controle de conexões' })).not.toBeInTheDocument();
});
it('requests an external destination without collecting a token before approval', async () => {
  const request = vi.fn(async (path: string) => path === '' ? { ...status, managedBaseUrl: 'https://conversas.test', externalDestinationsEnabled: true,
    destination: { organizationId: id, baseUrl: 'https://customer.example.com', mode: 'EXTERNAL', approvalStatus: 'PENDING', revision: 2, mediaOrigins: [] } } : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  expect(await screen.findByText(/Aguardando aprovação da equipe JRC/)).toBeVisible();
  expect(screen.queryByLabelText(/^Token de acesso/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Instalação de atendimento'), { target: { value: 'EXTERNAL' } });
  fireEvent.change(screen.getByLabelText('Endereço do Chatwoot'), { target: { value: 'https://next.example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Solicitar destino' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/destination', 'PUT', { mode: 'EXTERNAL', baseUrl: 'https://next.example.com' }));
});
it('lets the platform review an exact destination revision and media origins', async () => {
  const request = vi.fn(async (path: string) => path === '' ? { ...status, externalDestinationsEnabled: true,
    destination: { organizationId: id, baseUrl: 'https://customer.example.com', mode: 'EXTERNAL', approvalStatus: 'PENDING', revision: 2, mediaOrigins: [] } } : { data: [] });
  render(<ChatwootPanel request={request} canManage platform />);
  fireEvent.change(await screen.findByLabelText('Domínios de anexos autorizados'), { target: { value: 'https://cdn.example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aprovar destino revisado' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/destination/approve', 'POST', { revision: 2, mediaOrigins: ['https://cdn.example.com'] }));
});
it('lets platform administrators update attachment origins on an approved destination without changing its address', async () => {
  const request = vi.fn(async (path: string) => path === '' ? { ...status, externalDestinationsEnabled: true,
    destination: { organizationId: id, baseUrl: 'https://customer.example.com', mode: 'EXTERNAL', approvalStatus: 'APPROVED', revision: 3,
      mediaOrigins: ['https://existing.example.com'] } } : { data: [] });
  render(<ChatwootPanel request={request} canManage platform />);
  const origins = await screen.findByLabelText('Domínios de anexos autorizados');
  expect(origins).toHaveValue('https://existing.example.com');
  fireEvent.change(origins, { target: { value: 'https://existing.example.com\nhttps://cdn.example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar domínios de anexos' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/destination/approve', 'POST', {
    revision: 3, mediaOrigins: ['https://existing.example.com', 'https://cdn.example.com'],
  }));
  expect(request).not.toHaveBeenCalledWith('/destination', expect.anything(), expect.anything());
});
it.each([{ platform: false, canManage: true }, { platform: true, canManage: false }])(
  'does not expose attachment approval outside platform management: %j', async permissions => {
    const request = vi.fn(async (path: string) => path === '' ? { ...status, externalDestinationsEnabled: true,
      destination: { organizationId: id, baseUrl: 'https://customer.example.com', mode: 'EXTERNAL', approvalStatus: 'APPROVED', revision: 3,
        mediaOrigins: ['https://existing.example.com'] } } : { data: [] });
    render(<ChatwootPanel request={request} {...permissions} />);
    expect(await screen.findByText('Destino autorizado. A compatibilidade e a entrega ainda precisam ser verificadas.')).toBeVisible();
    expect(screen.queryByLabelText('Domínios de anexos autorizados')).not.toBeInTheDocument();
  }
);
it("loads inbox agents after the StrictMode mount cycle", async () => {
  const request = vi.fn(async (path: string) => path === "" ? {
    ...status,
    account: { accountId: 1, status: "READY", hasCredential: true, lastError: null },
    connections: [{ id, channelId: id, name: "Comercial", inboxId: 31, status: "READY", webhookUrl: "https://broker.test/events", lastError: null }],
  } : path.endsWith("/agents") ? { data: [{ id: 5, name: "Atendente", email: "atendente@example.test", assigned: false }] } : { data: [] });
  // Flush both StrictMode effect passes before dispatching the manual lookup.
  await act(async () => {
    render(<StrictMode><ChatwootPanel request={request} canManage platform={false} /></StrictMode>);
  });
  fireEvent.click(await screen.findByText("Atendentes desta caixa"));
  fireEvent.click(screen.getByRole("button", { name: "Consultar atendentes" }));
  expect(request).toHaveBeenCalledWith('/connections/' + id + '/agents');
  expect(await screen.findByLabelText(/Atendente · atendente/)).toBeVisible();
});
it.each(['loaded', 'in-flight'])('discards %s agent choices when the same connection is remapped to another inbox', async phase => {
  let inboxId = 31;
  let release!: (result: unknown) => void;
  const oldAgents = { data: [{ id: 5, name: 'Atendente antigo', email: 'old@example.test', assigned: false }] };
  const pending = new Promise(resolve => { release = resolve; });
  const request = vi.fn(async (path: string, _method?: string) => path === '' ? {
    ...status,
    account: { accountId: 1, status: 'READY', hasCredential: true, lastError: null },
    connections: [{ id, channelId: id, name: 'Comercial', inboxId, status: 'READY', webhookUrl: 'https://broker.test/events', lastError: null }],
  } : path.endsWith('/agents') ? phase === 'loaded' ? oldAgents : pending : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  fireEvent.click(await screen.findByText('Atendentes desta caixa'));
  fireEvent.click(screen.getByRole('button', { name: 'Consultar atendentes' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/connections/' + id + '/agents'));
  if (phase === 'loaded') await screen.findByLabelText(/Atendente antigo/);
  inboxId = 32;
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar integração' }));
  await waitFor(() => expect(request.mock.calls.filter(([path]) => path === '')).toHaveLength(2));
  await act(async () => { release(oldAgents); await pending; });
  expect(screen.queryByLabelText(/Atendente antigo/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Adicionar selecionados', hidden: true })).not.toBeInTheDocument();
  expect(request.mock.calls.every(([, method]) => !method || method === 'GET')).toBe(true);
});
it("explains missing server configuration without displaying a false ready state", async () => {
  render(
    <ChatwootPanel
      request={vi.fn().mockResolvedValue({ ...status, configured: false })}
      canManage
      platform={false}
    />,
  );
  expect(
    await screen.findByText(/aguardando configuração no servidor/),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Vincular conta" }),
  ).not.toBeInTheDocument();
});
it("binds the chosen account and clears the submitted credential", async () => {
  const request = vi.fn(async (path: string) =>
    path === "/account"
      ? {
          ...status,
          account: {
            accountId: 1,
            status: "READY",
            hasCredential: true,
            lastError: null,
          },
        }
      : path === ""
        ? status
        : { data: [] },
  );
  render(<ChatwootPanel request={request} canManage platform={false} />);
  fireEvent.change(await screen.findByLabelText("ID da conta"), {
    target: { value: "1" },
  });
  fireEvent.change(screen.getByLabelText(/^Token de acesso do JRC Conversas/), {
    target: { value: "tenant-private-token" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Vincular conta" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("/account", "PUT", {
      accountId: 1,
      token: "tenant-private-token",
    }),
  );
  expect(
    screen.getByLabelText(/^Token de acesso do JRC Conversas/),
  ).toHaveValue("");
});
it("offers only the selected company connections and creates an API inbox", async () => {
  const ready = {
    ...status,
    account: {
      accountId: 1,
      status: "READY",
      hasCredential: true,
      lastError: null,
    },
  };
  const request = vi.fn(async (path: string) =>
    path === ""
      ? ready
      : path === "/sources"
        ? {
            data: [
              { kind: "instance", id, name: "Comercial", label: "QR Code" },
            ],
          }
        : { data: [] },
  );
  render(<ChatwootPanel request={request} canManage platform={false} />);
  await screen.findByRole('option', { name: 'Comercial · QR Code' });
  fireEvent.change(screen.getByLabelText("Conexão WhatsApp"), {
    target: { value: id },
  });
  fireEvent.change(screen.getByLabelText("Nome da caixa"), {
    target: { value: "Atendimento JRC" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Conectar caixa" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("/connections", "POST", {
      instanceId: id,
      name: "Atendimento JRC",
    }),
  );
});
it('requires an explicit destination choice after refresh removes the selected inbox', async () => {
  let inboxes = [{ id: 31, name: 'Destino original', hasWebhook: false }];
  const sources = { data: [{ kind: 'instance', id, name: 'Comercial', label: 'QR Code' }] };
  let releaseSources!: () => void;
  const initialSources = new Promise<typeof sources>(resolve => { releaseSources = () => resolve(sources); });
  let sourceReads = 0;
  const ready = { ...status, account: { accountId: 1, status: 'READY', hasCredential: true, lastError: null } };
  const request = vi.fn(async (path: string, _method?: string) => path === '' ? ready
    : path === '/inboxes' ? { data: inboxes }
    : path === '/sources' ? ++sourceReads === 1 ? initialSources : sources
    : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  await screen.findByRole('option', { name: 'Destino original · Caixa 31' });
  // The inbox and WhatsApp source catalogs load independently. An option in
  // one select is not a readiness barrier for an option in the other select.
  expect(screen.queryByRole('option', { name: 'Comercial · QR Code' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeDisabled();
  await act(async () => { releaseSources(); await initialSources; });
  await screen.findByRole('option', { name: 'Comercial · QR Code' });
  fireEvent.change(screen.getByLabelText('Conexão WhatsApp'), { target: { value: id } });
  expect(screen.getByLabelText('Conexão WhatsApp')).toHaveValue(id);
  fireEvent.change(screen.getByLabelText('Destino'), { target: { value: '31' } });
  fireEvent.change(screen.getByLabelText('Nome da caixa'), { target: { value: 'Nova caixa deliberada' } });
  inboxes = [];
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Atualizar integração' })); });
  await waitFor(() => expect(screen.queryByRole('option', { name: 'Destino original · Caixa 31' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeDisabled();
  expect(screen.getByLabelText('Destino')).toHaveValue('UNAVAILABLE');
  expect(screen.getByText(/A caixa selecionada não está mais disponível/)).toBeVisible();
  expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false);
  fireEvent.change(screen.getByLabelText('Destino'), { target: { value: '' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Conectar caixa' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/connections', 'POST', {
    instanceId: id, name: 'Nova caixa deliberada',
  }));
});

it.each(['same numeric inbox in another account', 'inbox read fails'] as const)('blocks stale destination selection when %s', async scenario => {
  let refreshing = false;
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const request = vi.fn(async (path: string) => {
    if (path === '') return { ...status, account: { accountId: refreshing && scenario === 'same numeric inbox in another account' ? 2 : 1, status: 'READY', hasCredential: true, lastError: null } };
    if (path === '/inboxes') {
      if (refreshing) {
        await pending;
        if (scenario === 'inbox read fails') throw new Error('synthetic catalog error');
      }
      return { data: [{ id: 31, name: refreshing ? 'Outra caixa' : 'Original', hasWebhook: false }] };
    }
    if (path === '/sources') return { data: [{ kind: 'instance', id, name: 'Comercial', label: 'QR Code' }] };
    return { data: [] };
  });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  await screen.findByRole('option', { name: 'Original · Caixa 31' });
  await screen.findByRole('option', { name: 'Comercial · QR Code' });
  fireEvent.change(screen.getByLabelText('Conexão WhatsApp'), { target: { value: id } });
  fireEvent.change(screen.getByLabelText('Destino'), { target: { value: '31' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeEnabled());
  refreshing = true;
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar integração' }));
  try {
    expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeDisabled();
  } finally {
    finish();
  }
  if (scenario === 'inbox read fails') await screen.findByText(/Alguns dados não puderam ser consultados/);
  else {
    await screen.findByRole('option', { name: 'Outra caixa · Caixa 31' });
    expect(screen.getByLabelText('Destino')).toHaveValue('UNAVAILABLE');
  }
  expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeDisabled();
});

it('preserves the selected inbox when refresh confirms that it remains available', async () => {
  const destination = { organizationId: id, baseUrl: 'https://atendimento.test', mode: 'MANAGED', approvalStatus: 'APPROVED', mediaOrigins: [], revision: 3 };
  const ready = { ...status, destination, account: { accountId: 1, credentialVersion: 2, status: 'READY', hasCredential: true, lastError: null } };
  const request = vi.fn(async (path: string, _method?: string) => path === '' ? ready
    : path === '/inboxes' ? { data: [{ id: 31, name: 'Destino original', hasWebhook: false }] }
    : path === '/sources' ? { data: [{ kind: 'instance', id, name: 'Comercial', label: 'QR Code' }] }
    : { data: [] });
  render(<ChatwootPanel request={request} canManage platform={false} />);
  await screen.findByRole('option', { name: 'Destino original · Caixa 31' });
  await screen.findByRole('option', { name: 'Comercial · QR Code' });
  fireEvent.change(screen.getByLabelText('Conexão WhatsApp'), { target: { value: id } });
  fireEvent.change(screen.getByLabelText('Destino'), { target: { value: '31' } });
  fireEvent.change(screen.getByLabelText('Nome da caixa'), { target: { value: 'Caixa existente deliberada' } });
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar integração' }));
  await waitFor(() => expect(request.mock.calls.filter(([path]) => path === '/inboxes')).toHaveLength(2));
  expect(screen.getByLabelText('Destino')).toHaveValue('31');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Conectar caixa' })).toBeEnabled());
  expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Conectar caixa' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/connections', 'POST', {
    instanceId: id, name: 'Caixa existente deliberada', inboxId: 31,
    expectedDestination: { organizationId: id, accountId: 1, destinationRevision: 3, credentialVersion: 2 },
  }));
});
it("keeps viewers read-only and never loads administrative choices", async () => {
  const request = vi.fn(async (path: string) =>
    path === "" ? status : { data: [] },
  );
  render(
    <ChatwootPanel request={request} canManage={false} platform={false} />,
  );
  expect(await screen.findByText(/administrador da empresa/)).toBeVisible();
  expect(request).not.toHaveBeenCalledWith("/sources");
  expect(
    screen.queryByRole("button", { name: "Vincular conta" }),
  ).not.toBeInTheDocument();
});
it("offers reconciliation instead of a blind retry for an uncertain delivery", async () => {
  const job = {
    id,
    integrationId: id,
    messageId: id,
    kind: "MIRROR_MESSAGE",
    status: "UNKNOWN",
    attempts: 1,
    lastError: "CHATWOOT_OUTCOME_UNKNOWN",
    operation: "SEND_MESSAGE",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const request = vi.fn(async (path: string) =>
    path === "" ? status : path === "/jobs" ? { data: [job] } : { data: [] },
  );
  render(<ChatwootPanel request={request} canManage platform={false} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Conferir entrega" }),
  );
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("/jobs/" + id + "/reconcile", "POST", {
      reason: "Correção verificada pelo administrador",
    }),
  );
  expect(
    screen.queryByRole("button", { name: "Reprocessar" }),
  ).not.toBeInTheDocument();
});
