// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { welcomeFlow } from '@jrc/contracts';
import { ApiClientError, type ApiClient } from '../api/client.js';
import { SessionProvider } from '../auth/SessionProvider.js';
import { NewAutomationPage } from './NewAutomation.js';

const organization = { id: '92776cb0-bcba-45c0-98a3-2937fefdfdaf', name: 'Empresa', slug: 'empresa', role: 'OWNER' as const };
const definition = {
  schemaVersion: 1, id: '11111111-2222-4333-8444-555555555555', organizationId: organization.id,
  name: 'Atendimento', lifecycleStatus: 'DRAFT', draft: { revision: 1, graph: welcomeFlow() },
  activeVersion: null, updatedAt: '2026-09-25T12:00:00.000Z',
};

function client(request: ApiClient['request']): ApiClient {
  return { request, restore: async () => ({ user: { id: organization.id, email: 'owner@example.test' },
    activeOrganization: organization, organizations: [organization] }), registerTenantPurge: () => () => {},
    subscribeToSessionExpiration: () => () => {}, login: vi.fn(), logout: vi.fn(),
    selectOrganization: vi.fn(), switchOrganization: vi.fn() } as unknown as ApiClient;
}

beforeEach(() => sessionStorage.clear());

it('cancela o arquivo inválido sem salvar o formulário anterior por engano',async()=>{
  const request=vi.fn(async(_path:string,_init?:RequestInit)=>({enabled:true}));
  render(<SessionProvider client={client(request as ApiClient['request'])}><MemoryRouter><NewAutomationPage/></MemoryRouter></SessionProvider>);
  const input=await screen.findByLabelText('Arquivo JSON');
  await waitFor(()=>expect(input).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Sem resíduos'}});
  fireEvent.change(input,{target:{files:[{size:8,text:async()=>'{'}]}});
  expect(await screen.findByRole('alert')).toHaveTextContent('JSON inválido');
  expect(screen.getByRole('button',{name:'Criar e abrir editor'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Descartar arquivo'}));
  expect(screen.getByRole('button',{name:'Criar e abrir editor'})).toBeEnabled();
  expect(request.mock.calls.filter(call=>call[1]?.method==='POST')).toEqual([]);
});

describe('NewAutomation retry', () => {
  it('começa do zero somente com o início e mantém o modelo de boas-vindas como escolha explícita',async()=>{
    const request=vi.fn(async(path:string,_init?:RequestInit)=>path==='/v1/automations/status'?{enabled:true}:definition);
    render(<SessionProvider client={client(request as ApiClient['request'])}><MemoryRouter><NewAutomationPage/></MemoryRouter></SessionProvider>);
    const model=await screen.findByLabelText('Modelo inicial');
    await waitFor(()=>expect(model).toBeEnabled());
    expect(model).toHaveValue('BLANK');
    expect(screen.getByRole('option',{name:'Boas-vindas simples'})).toHaveValue('WELCOME');
    fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Biblioteca municipal'}});
    fireEvent.click(screen.getByRole('button',{name:'Criar e abrir editor'}));
    const writes=request.mock.calls.filter(call=>call[1]?.method==='POST');
    expect(writes.map(call=>call[0])).toEqual(['/v1/automations']);
    expect(JSON.parse(String(writes[0]![1]!.body)).graph).toEqual({
      nodes:[expect.objectContaining({type:'start',label:'Início',data:{}})],edges:[]
    });
  });
  it('encaminha nodes e edges nativos para prévia e mostra o que será configurado antes de salvar',async()=>{
    const graph=welcomeFlow();
    const request=vi.fn(async(path:string,_init?:RequestInit)=>path==='/v1/automations/status'?{enabled:true}:
      {name:'Importado',graph,report:{summary:{total:3,exact:3,partial:0,unsupported:0,manualReviewRequired:false},nodes:[],warnings:[]}});
    render(<SessionProvider client={client(request as ApiClient['request'])}><MemoryRouter><NewAutomationPage/></MemoryRouter></SessionProvider>);
    const input=await screen.findByLabelText('Arquivo JSON');
    await waitFor(()=>expect(input).toBeEnabled());
    fireEvent.change(input,{target:{files:[{name:'exemplo.json',size:501,text:async()=>JSON.stringify({name:'Importado',...graph})}]}});
    expect(await screen.findByRole('heading',{name:'Revisar importação'})).toBeVisible();
    const calls=request.mock.calls.filter(call=>call[1]?.method==='POST');
    expect(calls.map(c=>c[0])).toEqual(['/v1/automation-imports/preview']);
    expect(JSON.parse(JSON.parse(String(calls[0]![1]?.body)).content)).toEqual({format:'jrc-broker-flows/1',flow:{name:'Importado',graph}});
    expect(screen.getByText('Blocos do arquivo (3)')).toBeVisible();
    expect(screen.getByText('Boas-vindas')).toBeInTheDocument();
  });

  it('offers the partial OIA reconstruction as an unbound draft',async()=>{
    const request=vi.fn(async(path:string,_init?:RequestInit)=>path==='/v1/automations/status'?{enabled:true}:definition);
    render(<SessionProvider client={client(request as ApiClient['request'])}><MemoryRouter><NewAutomationPage/></MemoryRouter></SessionProvider>);
    const template=await screen.findByLabelText('Modelo inicial');await waitFor(()=>expect(template).toBeEnabled());
    fireEvent.change(template,{target:{value:'OIA_VISUAL_HML'}});
    fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'OIA parcial HML'}});
    fireEvent.click(screen.getByRole('button',{name:'Criar e abrir editor'}));
    await waitFor(()=>expect(request.mock.calls.some(call=>call[0]==='/v1/automations')).toBe(true));
    const creation=request.mock.calls.find(call=>call[0]==='/v1/automations')!;
    const body=JSON.parse(String(creation[1]?.body));expect(body.graph.nodes.filter((n:{type:string})=>n.type==='handoff')).toHaveLength(13);
  });
  it('creates the operator reception as a draft without publishing or binding it',async()=>{
    const request=vi.fn(async(path:string,_init?:RequestInit)=>path==='/v1/automations/status'?{enabled:true}:definition);
    render(<SessionProvider client={client(request as ApiClient['request'])}><MemoryRouter initialEntries={['/automations/new']}><Routes>
      <Route path="/automations/new" element={<NewAutomationPage/>}/><Route path="/automations/:id/edit" element={<p>Draft editor</p>}/>
    </Routes></MemoryRouter></SessionProvider>);
    const initialTemplate=await screen.findByLabelText('Modelo inicial');
    await waitFor(()=>expect(initialTemplate).toBeEnabled());
    fireEvent.change(initialTemplate,{target:{value:'OPERATOR_RECEPTION'}});
    fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Recepcao sintetica'}});
    await waitFor(()=>expect(screen.getByRole('button',{name:'Criar e abrir editor'})).toBeEnabled());
    fireEvent.click(screen.getByRole('button',{name:'Criar e abrir editor'}));
    expect(await screen.findByText('Draft editor')).toBeVisible();
    const creation=request.mock.calls.find(call=>call[0]==='/v1/automations')!;
    const graph=JSON.parse(String((creation[1] as RequestInit).body)).graph;
    expect(graph.nodes.filter((node:{type:string})=>node.type==='handoff')).toHaveLength(6);
    expect(request.mock.calls.some(call=>/\/publish|\/bindings/.test(call[0]))).toBe(false);
  });
  it('keeps the box context after creating a draft without binding it',async()=>{
    const box='22222222-2222-4222-8222-222222222222';
    const request=vi.fn(async(path:string)=>path==='/v1/automations/status'?{enabled:true}:definition) as ApiClient['request'];
    function EditorLocation(){const location=useLocation();return <p>{location.pathname+location.search}</p>;}
    render(<SessionProvider client={client(request)}><MemoryRouter initialEntries={[`/automations/new?channel=${box}`]}><Routes>
      <Route path="/automations/new" element={<NewAutomationPage/>}/><Route path="/automations/:id/edit" element={<EditorLocation/>}/>
    </Routes></MemoryRouter></SessionProvider>);
    expect(await screen.findByRole('link',{name:'Voltar à caixa para vincular e testar'})).toHaveAttribute('href',`/channels/${box}`);
    await waitFor(()=>expect(screen.getByRole('button',{name:'Criar e abrir editor'})).toBeDisabled());
    fireEvent.change(screen.getByLabelText('Nome da automação'),{target:{value:'Fluxo sintético'}});
    await waitFor(()=>expect(screen.getByRole('button',{name:'Criar e abrir editor'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'Criar e abrir editor'}));
    expect(await screen.findByText(`/automations/${definition.id}/edit?channel=${box}`)).toBeVisible();
    expect((request as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[0].startsWith('/v1/channels/'))).toBe(false);
  });
  it('reuses the draft creation key after an uncertain response', async () => {
    const creationKeys: string[] = [];
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/v1/automations/status') return { enabled: true };
      if (path === '/v1/automation-imports/preview') return { name: 'Atendimento', graph: welcomeFlow(),
        report: { summary: { total: 1, exact: 1, partial: 0, unsupported: 0, manualReviewRequired: false }, nodes: [], warnings: [] } };
      if (path === '/v1/automation-imports') return { name: 'Atendimento', graph: welcomeFlow(),
        report: { summary: { total: 1, exact: 1, partial: 0, unsupported: 0, manualReviewRequired: false }, nodes: [], warnings: [] } };
      if (path === '/v1/automations') {
        creationKeys.push(String((init?.headers as Record<string, string>)?.['Idempotency-Key']));
        if (creationKeys.length === 1) throw new ApiClientError('Resposta incerta.', 503, 'create-uncertain');
        return definition;
      }
      throw new Error(`Unexpected ${path}`);
    }) as ApiClient['request'];
    render(<SessionProvider client={client(request)}><MemoryRouter initialEntries={['/automations/new']}><Routes>
      <Route path="/automations/new" element={<NewAutomationPage />} />
      <Route path="/automations/:id/edit" element={<div>Editor aberto</div>} />
    </Routes></MemoryRouter></SessionProvider>);
    const fileInput = await screen.findByLabelText('Arquivo JSON');
    await waitFor(() => expect(fileInput).toBeEnabled());
    fireEvent.change(fileInput, { target: { files: [{ name: 'flow.json', size: 50, text: async () => '{"format":"jrc-flows/1"}' }] } });
    expect(await screen.findByRole('heading', { name: 'Revisar importação' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar rascunho e abrir editor' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('create-uncertain');
    fireEvent.click(screen.getByRole('button', { name: 'Importar rascunho e abrir editor' }));
    expect(await screen.findByText('Editor aberto')).toBeVisible();
    expect(creationKeys).toHaveLength(2);
    expect(creationKeys[0]).toBeTruthy();
    expect(creationKeys[1]).toBe(creationKeys[0]);
  });
});
