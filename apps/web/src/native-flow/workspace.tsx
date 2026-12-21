import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { welcomeFlow,oiaVisualReconstructionFlow, AutomationPublishedVersionV1Schema, type AutomationPublishedVersionV1, type AutomationDefinitionV1, type AutomationGraphV1 } from '@jrc/contracts';
import type { ApiClient } from '../api/client.js';
import {blankBot,prepareBotJson} from '../automations/bot-json.js';
import { ImportReview, type ImportReport } from '../automations/ImportReview.js';
import { AutomationAvailabilityNotice, type AutomationAvailability } from '../automations/AvailabilityNotice.js';
import {getAutomation} from '../automations/api.js';
import {VersionComparison,assertVersionScope} from '../automations/VersionComparison.js';
const message = (reason: unknown) => reason instanceof Error ? reason.message : 'Não foi possível consultar o Flow.';

export function NativeWorkspace({ client, canEdit }: { client: ApiClient; canEdit: boolean }) {
  const [data, setData] = useState<AutomationDefinitionV1[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [status, setStatus] = useState<AutomationAvailability | null>(null);
  const generation = useRef(0), controller = useRef<AbortController | null>(null);
  async function load(next?: string) {
    controller.current?.abort(); const pending = new AbortController(); controller.current = pending;
    const current = ++generation.current; setBusy(true); setError('');
    try {
      const result = await client.request<{ data: AutomationDefinitionV1[]; nextCursor: string | null }>(
        '/v1/automations' + (next ? '?cursor=' + next : ''), { signal: pending.signal });
      if (current === generation.current) { setData(items => next ? [...items, ...result.data] : result.data); setCursor(result.nextCursor); }
    } catch (reason) { if (current === generation.current && !pending.signal.aborted) setError(message(reason)); }
    finally { if (current === generation.current) setBusy(false); }
  }
  useEffect(() => {
    void load(); const availability = new AbortController();
    void client.request<AutomationAvailability>('/v1/automations/status', { signal: availability.signal })
      .then(value => { if (!availability.signal.aborted) setStatus(value); }).catch(() => {});
    return () => { generation.current++; controller.current?.abort(); availability.abort(); };
  }, [client]);
  return <section className="automation-page"><h1>Flows das caixas selecionadas</h1><AutomationAvailabilityNotice status={status} />
    {canEdit && status?.canEdit && <Link to="/automations/new">Nova automação ou importar</Link>}
    {error && <p role="alert">{error}</p>}{!busy && !error && !data.length && <p>Crie seu primeiro fluxo para estas caixas.</p>}
    <div className="automation-cards">{data.map(item => <article key={item.id}><h2>{item.name}</h2>
      <p>{item.activeVersion ? `Versão publicada: ${item.activeVersion}` : 'Rascunho'}</p>
      <Link to={`/automations/${item.id}/edit`}>Abrir editor</Link> · <Link to={`/automations/${item.id}/versions`}>Histórico</Link> · <Link to={`/automations/${item.id}/bind`}>Vincular caixa</Link>
    </article>)}</div>{cursor && <button disabled={busy} onClick={() => void load(cursor)}>Carregar mais</button>}</section>;
}
type Preview = { name: string; graph: AutomationGraphV1; report: ImportReport };
export function NativeNewFlow({ client, canEdit }: { client: ApiClient; canEdit: boolean }) {
  const navigate = useNavigate(), [name, setName] = useState(''), [preview, setPreview] = useState<Preview | null>(null);
  const [template,setTemplate]=useState('BLANK');
  const [invalidFile,setInvalidFile]=useState(false);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), key = useRef(crypto.randomUUID());
  const controller = useRef(new AbortController()), mutation = useRef(false), generation = useRef(0);
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => { generation.current++; active.abort(); };
  }, []);
  function discardFile(){
    setPreview(null);setName('');setError('');setInvalidFile(false);key.current=crypto.randomUUID();
  }
  async function read(file: File) {
    if (!canEdit || mutation.current) return;
    setPreview(null);setInvalidFile(true);
    if (file.size > 2_000_000) { setError('Selecione um JSON de até 2 MB.'); return; }
    const current = ++generation.current; mutation.current = true; setBusy(true); setError('');
    try {
      const content = prepareBotJson(await file.text());
      if (current!==generation.current||controller.current.signal.aborted) return;
      if(new Blob([content]).size>2_000_000)throw new Error('O JSON preparado excede 2 MB.');
      const result = await client.request<Preview>('/v1/automation-imports/preview', { method: 'POST',
        signal: controller.current.signal, body: JSON.stringify({ source: 'AUTO', content }) });
      if (current === generation.current) { setInvalidFile(false); setPreview(result); setName(result.name); key.current = crypto.randomUUID(); }
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { if (current === generation.current) { mutation.current = false; setBusy(false); } }
  }
  async function create() {
    if (!canEdit || invalidFile || mutation.current || !name.trim()) return;
    const current = ++generation.current; mutation.current = true; setBusy(true); setError('');
    try {
      const item = await client.request<AutomationDefinitionV1>('/v1/automations', { method: 'POST',
        signal: controller.current.signal, headers: { 'Idempotency-Key': key.current },
        body: JSON.stringify({ name, graph: preview?.graph ?? (template==='BLANK'?blankBot():template==='OIA_VISUAL_HML'?oiaVisualReconstructionFlow():welcomeFlow()) }) });
      if (current === generation.current) navigate(`/automations/${item.id}/edit`, { state: preview ? { importReport: preview.report } : template==='BLANK'?{blankEditor:item.id}:null });
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { if (current === generation.current) { mutation.current = false; setBusy(false); } }
  }
  return <section className="automation-page automation-narrow"><Link to="/automations">Voltar</Link><h1>Nova automação</h1>
    {error && <p role="alert">{error}</p>}<form onSubmit={event => { event.preventDefault(); void create(); }}>
      <label>Nome<input disabled={!canEdit || busy} required maxLength={160} value={name} onChange={event => { setName(event.target.value); key.current = crypto.randomUUID(); }} /></label>
      <label>Importar arquivo JSON<input type="file" accept="application/json,.json" disabled={!canEdit || busy} onChange={event => { const file = event.target.files?.[0]; if (file) void read(file); event.target.value = ''; }} /></label>
      {!preview&&<label>Modelo inicial<select disabled={!canEdit||busy} value={template} onChange={event=>{setTemplate(event.target.value);key.current=crypto.randomUUID();}}><option value="BLANK">Do zero</option><option value="WELCOME">Boas-vindas simples</option><option value="OIA_VISUAL_HML">OIA — RECONSTRUÇÃO VISUAL HML — PARIDADE PARCIAL</option></select></label>}
      {!preview&&template==='OIA_VISUAL_HML'&&<p>Português e inglês, quatro departamentos e 26 caminhos. Horários e nomes iniciais são dados de teste: confirme o expediente e selecione os 13 destinos no catálogo da HML antes de publicar. Tentativas: 3; prazo de cada menu: 300 segundos. Paridade integral depende dos exports e configurações originais.</p>}
      {!preview&&template==='BLANK'&&<p>O rascunho começa só com o início. Em Blocos, escolha o que deseja configurar.</p>}
      {preview && <ImportReview report={preview.report} graph={preview.graph}/>}
      {(invalidFile||preview)&&!busy&&<button type="button" onClick={discardFile}>{preview?'Cancelar importação':'Descartar arquivo'}</button>}
      <button disabled={!canEdit || invalidFile || busy || !name.trim()}>Criar rascunho e abrir editor</button>
    </form></section>;
}
export function NativeVersions({ client,organizationId,canEdit,scopeKey }: { client: ApiClient;organizationId:string;canEdit:boolean;scopeKey:string }) {
  const { id = '' } = useParams(), [data, setData] = useState<AutomationPublishedVersionV1[]>([]),[item,setItem]=useState<AutomationDefinitionV1|null>(null);
  const [cursor, setCursor] = useState<string | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  async function load(next?: string) {
    controller.current?.abort(); const pending = new AbortController(); controller.current = pending; setBusy(true);setError('');
    try {
      const [definition,result] = await Promise.all([next?Promise.resolve(item):getAutomation(client,id),client.request<{ data: unknown[]; nextCursor: string | null }>(`/v1/automations/${id}/versions` + (next ? '?cursor=' + encodeURIComponent(next) : ''), { signal: pending.signal })]);
      if(pending.signal.aborted)return;
      if(!definition)throw Error('O rascunho não está disponível.');
      assertVersionScope(definition,organizationId,id);
      const rows=result.data.map(raw=>AutomationPublishedVersionV1Schema.parse(raw)),combined=next?[...data,...rows]:rows;
      if(combined.some(version=>version.organizationId!==organizationId||version.automationId!==id)||new Set(combined.map(version=>version.version)).size!==combined.length||next&&result.nextCursor===next)throw Error('O histórico não corresponde à empresa e à automação selecionadas.');
      setItem(definition);setData(combined.sort((a,b)=>b.version-a.version));setCursor(result.nextCursor);
    } catch (reason) { if (!pending.signal.aborted) setError(message(reason)); }
    finally { if (!pending.signal.aborted) setBusy(false); }
  }
  useEffect(() => { setData([]);setItem(null); setCursor(null); setError(''); void load(); return () => controller.current?.abort(); }, [client, id,organizationId]);
  return <section className="automation-page"><Link to={`/automations/${id}/edit`}>Voltar ao editor</Link><h1>Histórico de versões</h1>
    {error && <p role="alert">{error}</p>}{item&&<VersionComparison key={scopeKey+':'+id} client={client} item={item} versions={data} canEdit={canEdit} draftKey={`jrc-automation-draft:${scopeKey}:${id}`}/>}
    {cursor && <button disabled={busy} onClick={() => void load(cursor)}>Carregar versão anterior</button>}</section>;
}
