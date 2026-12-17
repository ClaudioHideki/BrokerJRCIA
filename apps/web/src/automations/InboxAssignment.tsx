import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { AutomationDefinitionV1, ChannelV1 } from '@jrc/contracts';
import type { ApiClient } from '../api/client.js';
import { getChannel } from '../channels/api.js';
import { listAutomations } from './api.js';
import type { AutomationAvailability } from './AvailabilityNotice.js';
import {
  activateBox, assignmentChannels, boxName, providerLabel, published, resolveTarget,
  reviewBox, unavailable, type Review, type TargetBot
} from './inbox-assignment.js';
import { ReservedInboxes } from './ReservedInboxes.js';
import './inbox-assignment.css';

type Props = {
  client: ApiClient;
  organizationId: string;
  bot?: AutomationDefinitionV1;
  initialBox?: string | undefined;
  initialBot?: string;
  close: (changed: boolean) => void;
};
function formatBox(c: ChannelV1) {
  return providerLabel(c) + ' · ' + (c.identity.maskedAddress ?? ('ID da caixa · ' + c.id.slice(-8)));
}
function currentBot(c: ChannelV1) {
  return c.automationName || (c.automationStatus === 'UNBOUND' ? 'Sem bot' : 'Verificar responsável');
}
export function InboxAssignment({ client, organizationId, bot, initialBox, initialBot, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const scope = useRef<AbortController | null>(null);
  const running = useRef(false);
  const changed = useRef(false);
  const [state, setState] = useState<'loading'|'select'|'review'|'results'>('loading');
  const [boxes, setBoxes] = useState<ChannelV1[]>([]);
  const [bots, setBots] = useState<AutomationDefinitionV1[]>([]);
  const [botId, setBotId] = useState(bot?.id ?? initialBot ?? '');
  const [ids, setIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<TargetBot | null>(null);
  const [rows, setRows] = useState<Review[]>([]);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const node = dialog.current!;
    if (node.showModal) node.showModal(); else node.open = true;
    return () => { node.close?.(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const purge = client.registerTenantPurge(() => controller.abort());
    const signal = controller.signal;
    setState('loading'); setError(''); setIds([]); setBoxes([]); setBots([]);
    Promise.all([
      client.request<AutomationAvailability>('/v1/automations/status', {signal}),
      assignmentChannels(client, organizationId, signal),
      bot ? Promise.resolve([bot]) : listAutomations(client)
    ]).then(([availability, channels, catalog]) => {
      if (signal.aborted) return;
      if (!(availability.canPublish ?? availability.enabled)) {
        setError('Ativação indisponível. Confira a permissão e a execução do Flow.'); return;
      }
      setBots(catalog.filter(b => published(b,organizationId)));
      setBoxes(channels);
      const origin = channels.find(b => b.id === initialBox);
      if (origin && !unavailable(origin)) setIds([origin.id]);
      else if (initialBox) setError('A caixa de origem está indisponível. Confira a conexão.');
      setState('select');
    }).catch(() => { if (!signal.aborted) setError('Não foi possível carregar os bots e caixas desta empresa.'); });
    return () => { controller.abort(); purge(); };
  }, [client, organizationId, bot, initialBox, attempt]);

  const selectedBot = bots.find(b => b.id === botId);
  const visible = boxes.filter(c => [boxName(c),formatBox(c),currentBot(c)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const actionable = rows.filter(r => !r.issue && !r.confirmed && r.owner);
  const replacement = actionable.some(r => !!r.owner?.binding);
  const confirmed = rows.filter(r => r.confirmed).length;
  const pending = rows.filter(r => !r.confirmed);
  const busy = !!progress;
  function dismiss() { if (!running.current) close(changed.current); }
  async function review(retry = false) {
    const signal = scope.current?.signal;
    if (!signal || signal.aborted || !selectedBot || running.current) return;
    running.current = true;
    setError(''); setChecked(false); setProgress('Conferindo a versão publicada…');
    try {
      const next = await resolveTarget(client,organizationId,selectedBot);
      const chosen = retry ? pending.map(r => r.box) : boxes.filter(c => ids.includes(c.id));
      const result: Review[] = [];
      for (const box of chosen) {
        if (signal.aborted) return;
        setProgress('Conferindo caixa ' + (result.length+1) + ' de ' + chosen.length + '…');
        try {
          const c = retry ? await getChannel(client, box.id) : box;
          if (signal.aborted) return;
          if (c.id !== box.id || c.organizationId !== organizationId || c.provider !== box.provider)
            result.push({box,issue:'A resposta não corresponde à caixa selecionada.'});
          else result.push(await reviewBox(client, next, c));
        } catch { result.push({box,issue:'Não foi possível atualizar a caixa.'}); }
      }
      if (signal.aborted) return;
      setTarget(next); setRows(result); setIds(chosen.map(c=>c.id)); setState('review');
      dialog.current?.scrollTo?.(0,0);
    } catch {
      if (!signal.aborted) setError('Versão publicada indisponível. Atualize o bot e confira os blocos.');
    } finally { running.current = false; if (!signal.aborted) setProgress(''); }
  }
  async function activate() {
    const signal = scope.current?.signal;
    if (!signal || signal.aborted || running.current || !target || (replacement && !checked)) return;
    running.current = true;
    const results: Review[] = [];
    try {
      for (const row of rows) {
        if (signal.aborted) return;
        setProgress('Ativando caixa ' + (results.length+1) + ' de ' + rows.length + '…');
        if (!row.issue && !row.confirmed) changed.current = true;
        results.push(await activateBox(client, target, row, signal));
      }
      if (!signal.aborted) {
        setRows(results); setState('results'); dialog.current?.scrollTo?.(0,0);
      }
    } finally { running.current = false; if (!signal.aborted) setProgress(''); }
  }

  return <dialog ref={dialog} aria-labelledby="assign-title" className="jrc-assign"
    onCancel={event=>{event.preventDefault();dismiss();}}>
    <div className="assign-top"><h2 id="assign-title">{state==='review'?'Revisar vínculo':state==='results'?'Resultado por caixa':'Vincular caixas'}</h2>
      <button type="button" aria-label="Fechar vínculo" disabled={busy} onClick={dismiss}>×</button></div>
    {error&&<p className="assign-warning" role="alert">{error}</p>}
    {state==='loading'&&(error?<button type="button" onClick={()=>setAttempt(a=>a+1)}>Atualizar</button>:<p role="status">Carregando caixas e bots…</p>)}
    {state==='select'&&<>
      {bot?<div className="assign-banner"><strong>{bot.name} · v{bot.activeVersion}</strong><small>Versão publicada · Apenas caixas desta empresa</small></div>:
        <label className="assign-field">Bot publicado<select disabled={busy} value={botId} onChange={e=>setBotId(e.target.value)}>
          <option value="">Selecione um bot</option>
          {bots.map(b=><option key={b.id} value={b.id}>{b.name} · v{b.activeVersion}</option>)}</select></label>}
      {!bots.length&&<p>Publique uma versão para vinculá-la. <Link to={'/automations/new'+(initialBox?'?channel='+initialBox+'&area=flow':'')}>Criar bot</Link></p>}
      {!boxes.length?<div className="assign-banner"><strong>Nenhum número disponível nesta empresa.</strong>
        <p>Você pode preparar o bot e conectar o número depois.</p>
        <Link to="/channels/new?provider=qr">Conectar por QR Code</Link> · <Link to="/channels/meta/connect">Configurar Meta oficial</Link></div>:<>
      <p>Escolha um ou mais números. As caixas que ficarem de fora mantêm o atendimento atual.</p>
      <input type="search" aria-label="Procurar caixas" placeholder="Buscar caixa, final do número ou bot" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)}/>
      {!visible.length&&<p>Nenhuma caixa encontrada com esse filtro.</p>}
      {visible.map(c=><label key={c.id} className="assign-choice">
        <input type="checkbox" disabled={busy||!!unavailable(c)} checked={ids.includes(c.id)}
          onChange={e=>setIds(e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/>
        <span><strong>{boxName(c)}</strong><small>{formatBox(c)}</small>
        <small>{currentBot(c)}{c.automationStatus==='PAUSED'?' · Pausado':''}</small></span>
        <span className="assign-tag">{unavailable(c)||(c.automationStatus==='UNBOUND'?'Disponível':'Com vínculo')}</span>
      </label>)}
      </>}
      <ReservedInboxes client={client} organizationId={organizationId}/>
      {!!boxes.length&&<Link to="/channels/meta/connect">Configurar Meta oficial</Link>}
    </>}
    {(state==='review'||state==='results')&&target&&<>
      <div className="assign-banner"><strong>{target.name} · v{target.version}</strong>
        {state==='results'?<p role="status">{confirmed} de {rows.length} {rows.length===1?'caixa confirmada':'caixas confirmadas'}</p>:
          <p>Revise as novas entradas por caixa. O atendimento humano já iniciado será mantido.</p>}</div>
      {rows.map(({box,owner,issue,confirmed:ok,teams,profileRevision})=><div key={box.id} className="assign-row">
        <strong>{boxName(box)}</strong><small>{formatBox(box)}</small>
        {owner&&<p>{owner.binding?(currentBot(box)+' · v'+owner.binding.version+(owner.binding.status==='PAUSED'?' · Pausado':'')):'Sem bot'} → {target.name} · v{target.version}</p>}
        {teams&&<small>Equipes · {teams} · Perfil {profileRevision}</small>}
        {ok&&<strong className="assign-success">{state==='review'?'Já ativo nesta versão':'Vínculo confirmado'}</strong>}
        {issue&&<><p className="assign-warning">{issue}</p>
          {!busy&&<Link to={target.departments&&box.destination?'/automations?channel='+box.id+'&area=flow&bot='+target.id:
            '/channels/'+box.id+'?area='+(target.departments?'attendance':'flow')} onClick={dismiss}>{target.departments?'Configurar atendimento':'Ver caixa'}</Link>}</>}
      </div>)}
      {state==='review'&&replacement&&<div className="assign-warning">
        <p>Trocar o bot ou a versão pode cancelar execuções, esperas e envios pendentes nas caixas indicadas. Confira as filas antes de continuar.</p>
        <label><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/> Revisei o impacto da troca.</label></div>}
    </>}
    {busy&&<p role="status">{progress}</p>}
    {state!=='loading'&&<div className="assign-actions">
      {state==='select'&&<><span>{ids.length} {ids.length===1?'selecionada':'selecionadas'}</span><button type="button" className="button button--primary" disabled={!ids.length||!selectedBot||busy} onClick={()=>void review()}>Revisar vínculo</button></>}
      {state==='review'&&<><button type="button" className="button button--secondary" disabled={busy} onClick={()=>{setQuery('');setState('select');}}>Voltar</button>
        {!!actionable.length&&<button type="button" className="button button--primary" disabled={busy||(replacement&&!checked)} onClick={()=>void activate()}>Ativar nas caixas</button>}
        {!actionable.length&&<button type="button" className="button button--primary" disabled={busy} onClick={dismiss}>Concluir</button>}</>}
      {state==='results'&&<>{!!pending.length&&<button type="button" className="button button--secondary" disabled={busy} onClick={()=>void review(true)}>Revisar pendentes</button>}
        <button type="button" className="button button--primary" disabled={busy} onClick={dismiss}>Concluir</button></>}
    </div>}
  </dialog>;
}
