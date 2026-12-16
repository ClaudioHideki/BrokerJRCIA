// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';

import type { ConsoleSessionResponse } from '@jrc/contracts';

import type { ApiClient } from '../api/client.js';
import { App } from './App.js';

const session: ConsoleSessionResponse = {
  accessToken: 'access-canary-memory-only',
  tokenType: 'Bearer',
  expiresIn: 600,
  user: { id: '8e757fb4-18ff-4c20-841b-19f282ece546', email: 'owner@example.test' },
  activeOrganization: {
    id: '92776cb0-bcba-45c0-98a3-2937fefdfdaf',
    name: 'JRC Matriz',
    slug: 'jrc-matriz',
    role: 'OWNER',
  },
  organizations: [{
    id: '92776cb0-bcba-45c0-98a3-2937fefdfdaf',
    name: 'JRC Matriz',
    slug: 'jrc-matriz',
    role: 'OWNER',
  }],
};

function client(): ApiClient {
  return {
    login: vi.fn(async () => ({
      organizations: session.organizations,
      selectionToken: 'S'.repeat(43),
      expiresAt: '2030-01-01T12:05:00.000Z',
    })),
    selectOrganization: vi.fn(async () => session),
    restore: vi.fn(async () => session),
    switchOrganization: vi.fn(async () => session),
    logout: vi.fn(async () => undefined),
    async request<T>() { return {} as T; },
    registerTenantPurge: vi.fn(() => () => undefined),
    subscribeToSessionExpiration: vi.fn(() => () => undefined),
  };
}

describe('Console JRC', () => {
  it('só oferece os módulos no painel da empresa após entrar', async () => {
    const api = client();
    api.restore = vi.fn(async () => { throw new Error('Sem sessão'); });
    render(<App client={api} initialEntries={['/automations']} />);
    const email=await screen.findByLabelText('E-mail');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText(/Abrir após entrar|Flow · Bots/)).toBeNull();
    fireEvent.change(email,{target:{value:'owner@example.test'}});
    fireEvent.change(screen.getByLabelText('Senha'),{target:{value:'teste-sintetico'}});
    fireEvent.click(screen.getByRole('button',{name:'Entrar'}));
    const access=await screen.findByRole('button',{name:'Acessar JRC Matriz'});
    expect(screen.queryByRole('navigation',{name:'Áreas da empresa'})).toBeNull();
    fireEvent.click(access);
    const nav=await screen.findByRole('navigation',{name:'Áreas da empresa'});
    expect(nav).toBeVisible();
    expect(nav.querySelector('a[href="/channels"]')).toHaveTextContent('Caixas de entrada');
    expect(nav.querySelector('a[href="/automations"]')).toHaveTextContent('Flow');
    expect(nav.querySelector('a[href="/relatorios"]')).toHaveTextContent('Relatórios');
    fireEvent.click(screen.getByRole('link',{name:'Abrir Flow'}));
    expect(await screen.findByRole('heading',{name:'Bots'})).toBeVisible();
  });
  it('mostra o painel na raiz com sessão válida mesmo sem indicadores',async()=>{
    render(<App client={client()} initialEntries={['/']} />);
    expect(await screen.findByRole('heading',{name:'Visão geral'})).toBeVisible();
    expect(screen.getByRole('navigation',{name:'Áreas da empresa'})).toBeVisible();
  });

  it('opens operational health directly at its console URL without using the API liveness path', async () => {
    const api = client();
    api.request = vi.fn(async () => ({
      observedAt: '2026-10-15T12:00:00.000Z', overall: 'UP', components: [], alerts: [],
    })) as ApiClient['request'];
    render(<App client={api} initialEntries={['/operations/health']} />);

    expect(await screen.findByRole('heading', { name: 'Saúde operacional' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Saúde operacional' })).toHaveAttribute('href', '/operations/health');
    await waitFor(() => expect(api.request).toHaveBeenCalledWith('/v1/operations/health', { signal: expect.any(AbortSignal) }));
    expect(await screen.findByText('Nenhum alerta reportado nesta consulta.')).toBeVisible();
  });

  it('orienta a equipe para o login administrativo separado', async () => {
    const anonymous = client();
    anonymous.restore = vi.fn(async () => { throw new Error('Sem sessão'); });
    render(<App client={anonymous} initialEntries={['/login']} />);
    expect(await screen.findByRole('link', { name: 'Acessar administração JRC' })).toHaveAttribute('href', '/jrc');
  });
  it('renderiza shell, identidade, organização e papel ativos', async () => {
    const { container } = render(<App client={client()} initialEntries={['/channels']} />);

    expect(await screen.findByRole('heading', { name: 'Caixas de entrada' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'JRC PABX' })).toHaveAttribute(
      'src',
      '/brand/logo-jrc-2024.png',
    );
    expect(screen.getByLabelText('Organização ativa')).toHaveValue(session.activeOrganization.id);
    expect(screen.getByText('Proprietário')).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
    const appRoot = container.querySelector<HTMLElement>('.jrc-app');
    expect(appRoot?.style.getPropertyValue('--jrc-primary')).toBe('#007392');
    expect(appRoot?.style.getPropertyValue('--jrc-font-family-sans')).toContain('Inter');
    expect(appRoot?.style.getPropertyValue('--jrc-radius-lg')).toBe('0.75rem');
    expect(appRoot?.style.getPropertyValue('--jrc-shadow-lg')).toBe('0 16px 40px rgb(21 50 67 / 12%)');
  });

  it('não persiste estado de autenticação e não coloca token no DOM', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');
    const clear = vi.spyOn(Storage.prototype, 'clear');
    render(<App client={client()} initialEntries={['/channels']} />);
    await screen.findByRole('heading', { name: 'Caixas de entrada' });

    // React Router may read its own view-transition preference. The console
    // must never write authentication state or use a sensitive storage key.
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    for (const call of getItem.mock.calls) {
      expect(String(call[0])).not.toMatch(/access|refresh|selection|token|session/i);
    }
    expect(document.body.textContent).not.toContain(session.accessToken);
    expect(window.location.href).not.toContain(session.accessToken);
    vi.restoreAllMocks();
  });

  it('não apresenta violações automáticas de acessibilidade no shell desktop', async () => {
    const { container } = render(<App client={client()} initialEntries={['/channels']} />);
    await screen.findByRole('heading', { name: 'Caixas de entrada' });
    const results = await axe.run(container);
    expect(results.violations).toEqual([]);
  });

  it('mantém o controle mobile semanticamente expansível', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    render(<App client={client()} initialEntries={['/channels']} />);
    const menu = await screen.findByRole('button', { name: 'Abrir navegação' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).not.toBeInTheDocument();
    menu.click();
    await waitFor(() => expect(menu).toHaveAttribute('aria-expanded', 'true'));
    expect(menu).toHaveAccessibleName('Fechar navegação');
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus());
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(menu).toHaveAttribute('aria-expanded', 'false'));
    expect(menu).toHaveFocus();

    fireEvent.click(menu);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus());
    fireEvent.click(screen.getByRole('link', { name: 'Chaves de API' }));
    expect(await screen.findByRole('heading', { name: 'Chaves de API' })).toBeVisible();
    await waitFor(() => expect(menu).toHaveAttribute('aria-expanded', 'false'));
    expect(menu).toHaveFocus();
  });
});
