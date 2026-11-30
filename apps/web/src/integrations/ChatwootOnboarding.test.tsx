// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ChatwootOnboarding } from './ChatwootOnboarding.js';

const id = '884c4ce2-741f-47a1-b9a2-ccfbcbb60231';
const operation = { operationId: id, state: 'UNKNOWN', stage: 'LINK_INBOX', instanceId: id,
  integrationId: null, inboxId: null, lastError: 'CHATWOOT_OUTCOME_UNKNOWN' };
const resources = { providers: [{ id, name: 'Engine' }], instances: [{ id, name: 'Comercial', status: 'DISCONNECTED' }], connections: [] };

it('recovers persisted operations on opening and reconciles an uncertain inbox without starting another', async () => {
  const request = vi.fn(async (path: string) => path.endsWith('/resources') ? resources
    : path.endsWith('/recover') ? { ...operation, state: 'PENDING' } : { data: [operation] });
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir configuração guiada' }));
  expect(await screen.findByText('Resultado a conferir')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Criar vínculo guiado' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Conferir e retomar' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(`/control/onboarding/${id}/recover`, 'POST',
    { action: 'RECONCILE' }, { idempotencyKey: expect.any(String) }));
  expect(request).not.toHaveBeenCalledWith('/control/onboarding', 'POST', expect.anything(), expect.anything());
});

it('uses the selected existing instance and reuses the creation identity after an uncertain response', async () => {
  const request = vi.fn(async (path: string, method?: string, _body?: unknown, _options?: unknown) => {
    if (method === 'POST') throw new Error('timeout');
    return path.endsWith('/resources') ? resources : { data: [] };
  });
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByRole('button', { name: 'Abrir configuração guiada' }));
  fireEvent.change(await screen.findByLabelText('WhatsApp para vincular'), { target: { value: id } });
  fireEvent.change(screen.getByLabelText('Nome da caixa na central'), { target: { value: 'Vendas' } });
  fireEvent.click(screen.getByRole('button', { name: 'Criar vínculo guiado' }));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Consultar solicitação anterior' }));
  await waitFor(() => expect(request.mock.calls.filter(call => call[1] === 'POST')).toHaveLength(2));
  const requests = request.mock.calls.filter(call => call[1] === 'POST');
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0]?.[2]).toEqual({ name: 'Vendas', source: { kind: 'EXISTING', instanceId: id }, agentIds: [], replaceExistingWebhook: false, humanAttendance: true });
});

const completed = { ...operation, state: 'SUCCEEDED', stage: 'DONE', integrationId: id, inboxId: 31, lastError: null };
const agent = { id: 8, name: 'Atendente', email: 'agent@example.test', assigned: false };

it('waits for verified membership after linking and reads the same inbox again on reopening', async () => {
  let saved = false, assigned = false, writes = 0;
  const request = vi.fn(async (path: string, method?: string, body?: unknown) => {
    if (path === '/control/resources') return resources;
    if (path === '/control/onboarding' && method === 'POST') {
      expect(body).toMatchObject({ humanAttendance: true }); saved = true;
      return { ...completed, humanAttendance: true };
    }
    if (path === '/control/onboarding?includeHumanAttendance=true') return { data: saved ? [{ ...completed, humanAttendance: true }] : [] };
    if (path === '/connections/' + id + '/agents?expectedInboxId=31') {
      if (method === 'POST') {
        expect(body).toEqual({ userIds: [8] }); writes++;
        return { data: [{ ...agent, assigned: true }] };
      }
      return { data: [{ ...agent, assigned }] };
    }
    throw new Error('unexpected route');
  });
  const view = render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByText('Abrir configuração guiada'));
  fireEvent.change(await screen.findByLabelText('WhatsApp para vincular'), { target: { value: id } });
  fireEvent.change(screen.getByLabelText('Nome da caixa na central'), { target: { value: 'Vendas' } });
  fireEvent.click(screen.getByText('Criar vínculo guiado'));
  expect(await screen.findByText('Aguardando agente')).toBeVisible();
  fireEvent.click(await screen.findByRole('checkbox', { name: /Atendente/ }));
  fireEvent.click(screen.getByText('Adicionar selecionados'));
  await waitFor(() => expect(writes).toBe(1));
  await waitFor(() => expect(request.mock.calls.filter(([path, method]) => path.includes('/agents?expectedInboxId=31') && !method)).toHaveLength(2));
  expect(screen.queryByText('Agente vinculado')).not.toBeInTheDocument();
  assigned = true;
  view.unmount();
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByText('Abrir configuração guiada'));
  expect(await screen.findByText('Agente vinculado')).toBeVisible();
  expect(writes).toBe(1);
});

it('clears a previous confirmation if reading members fails', async () => {
  let fail = false;
  const request = vi.fn(async (path: string) => {
    if (path.endsWith('/resources')) return resources;
    if (!path.includes('/agents?expectedInboxId=31')) return { data: [{ ...completed, humanAttendance: true }] };
    if (fail) throw new Error('unavailable');
    return { data: [{ ...agent, assigned: true }] };
  });
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByText('Abrir configuração guiada'));
  expect(await screen.findByText('Agente vinculado')).toBeVisible();
  fail = true;
  fireEvent.click(screen.getByText('Consultar atendentes'));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByText('Agente vinculado')).not.toBeInTheDocument();
});

it('keeps technical and legacy operations independent of human attendance', async () => {
  const request = vi.fn(async (path: string, method?: string) => {
    if (path.endsWith('/resources')) return resources;
    if (method === 'POST') return completed;
    return { data: [completed] };
  });
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByText('Abrir configuração guiada'));
  expect(await screen.findByText('Vínculo configurado')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Finalidade da caixa'), { target: { value: 'TECHNICAL' } });
  fireEvent.change(screen.getByLabelText('WhatsApp para vincular'), { target: { value: id } });
  fireEvent.change(screen.getByLabelText('Nome da caixa na central'), { target: { value: 'Robô' } });
  fireEvent.click(screen.getByText('Criar vínculo guiado'));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/control/onboarding', 'POST',
    { name: 'Robô', source: { kind: 'EXISTING', instanceId: id }, agentIds: [], replaceExistingWebhook: false }, expect.anything()));
  expect(request.mock.calls.some(([path]) => path.includes('/agents'))).toBe(false);
});

it('preserves the human purpose when a legacy-shaped recovery response omits it', async () => {
  const request = vi.fn(async (path: string) => {
    if (path.endsWith('/resources')) return resources;
    if (path.endsWith('/recover')) return completed;
    if (path.includes('/agents?expectedInboxId=31')) return { data: [] };
    return { data: [{ ...operation, state: 'FAILED', humanAttendance: true }] };
  });
  render(<ChatwootOnboarding request={request} />);
  fireEvent.click(screen.getByText('Abrir configuração guiada'));
  fireEvent.click(await screen.findByText('Retomar configuração'));
  expect(await screen.findByText('Aguardando agente')).toBeVisible();
  expect(screen.queryByText('Agente vinculado')).not.toBeInTheDocument();
});
