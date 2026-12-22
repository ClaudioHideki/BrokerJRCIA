import {useEffect,useState} from 'react';
import {Link} from 'react-router';
import type {ChannelV1} from '@jrc/contracts';
import {useApiClient,useSession} from '../auth/SessionProvider.js';
import {boxName,connectionReady} from '../automations/inbox-assignment.js';
import {Metric,PageHeading,number} from '../broker/components.js';
import {Icon} from '../broker/Icon.js';
import {listChannels} from '../channels/api.js';
import {collectNameSearchPages,matchesConnectionName} from '../connections/name-search.js';

export function OfficialOverview({boxes}:{boxes:boolean}){
  const {session,tenantRevision}=useSession();
  const org=session?.activeOrganization;
  if(!org)return null;
  return <OfficialChannels key={org.id+':'+tenantRevision+':'+boxes} org={org.id} boxes={boxes}
    manage={org.role==='OWNER'||org.role==='ADMIN'}/>;
}

function OfficialChannels({org,boxes,manage}:{org:string;boxes:boolean;manage:boolean}){
  const client=useApiClient();
  const [refresh,setRefresh]=useState(0);
  const [channels,setChannels]=useState<ChannelV1[]|null>(null);
  const [error,setError]=useState(false);
  const [search,setSearch]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setChannels(null);setError(false);
    void collectNameSearchPages<ChannelV1>(async(cursor,signal)=>{
      const page=await listChannels(client,false,{pageSize:100,...(cursor?{cursor}:{})},signal);
      return {data:page.data.filter(c=>c.organizationId===org&&c.provider==='META'&&!c.archivedAt),
        nextCursor:page.nextCursor??null};
    },controller.signal).then(result=>{
      if(!controller.signal.aborted)setChannels(result);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[org,client,refresh]);
  const ready=channels?.filter(connectionReady)??[];
  const revoked=channels?.filter(c=>c.providerStatus==='REVOKED').length??0;
  const messaging=ready.length===1&&ready[0]?.messagingChannelId
    ? '/mensagens?meta='+encodeURIComponent(ready[0].messagingChannelId) : '/mensagens?meta=all';
  const shown=channels?.filter(c=>matchesConnectionName(c.destination?.name,search)||matchesConnectionName(boxName(c),search))??[];
  return <section>
    <PageHeading title={boxes?'Caixas de entrada':'Visão geral'} description="WhatsApp oficial Meta · Conexões e atendimento">
      <Link className="button button--secondary" to={boxes?"/channels":"/dashboard"}>Todas as conexões</Link>
      <button className="button button--ghost icon-button" aria-label="Atualizar indicadores" disabled={!channels&&!error} onClick={()=>setRefresh(n=>n+1)}><Icon name="refresh"/></button>
      {manage&&<Link className="button button--primary" to="/channels/meta/connect">Conectar WhatsApp</Link>}
    </PageHeading>
    {!boxes&&<nav className="company-areas" aria-label="Áreas da empresa">
      <Link to="/channels?view=meta"><span className="area-symbol"><Icon name="messages" size={22}/></span><span><strong>Caixas de entrada</strong><small>Números oficiais</small></span><Icon name="arrow"/></Link>
      <Link to={messaging}><span className="area-symbol"><Icon name="reports" size={22}/></span><span><strong>Conversas</strong><small>Mensagens e modelos</small></span><Icon name="arrow"/></Link>
      {manage&&<Link to="/channels/meta/connect"><span className="area-symbol"><Icon name="connections" size={22}/></span><span><strong>WhatsApp oficial</strong><small>Autorizações da Meta</small></span><Icon name="arrow"/></Link>}
    </nav>}
    {error?<p role="alert" className="notice notice--error">Não foi possível consultar todas as caixas oficiais. Atualize os indicadores.</p>:
      !channels?<p role="status">Consultando canais oficiais…</p>:<>
      <div className="metric-grid metric-grid--four">
        <Metric label="Canais oficiais" value={number(channels.length)} note="WhatsApp Business" icon="connections"/>
        <Metric label="Prontos" value={number(ready.length)} note="Conexão ativa" icon="check" tone="green"/>
        <Metric label="Precisam de atenção" value={number(channels.length-ready.length-revoked)} note="Verificar pendências" icon="health" tone="amber"/>
        <Metric label="Desativados" value={number(revoked)} note="Autorização revogada" icon="info"/>
      </div>
      <section className="panel assign-summary" aria-label="Canais oficiais da Meta">
        <div className="assign-summary-head"><h2>{boxes?'WhatsApp oficial Meta':'Qual bot atende cada número?'}</h2>
          {manage&&<Link to="/channels/meta/connect">Configurar Meta oficial</Link>}</div>
        {boxes&&<div className="connection-filters"><label>Buscar caixa por nome<input type="search" value={search} maxLength={160} onChange={e=>setSearch(e.target.value)}/></label></div>}
        {!shown.length&&<p>{search?'Nenhuma caixa corresponde ao nome informado.':'Nenhuma conexão oficial cadastrada.'}</p>}
        {shown.map(c=><div className="assign-summary-link" key={c.id}>
          <span><strong>{c.destination?.name||boxName(c)}</strong><small>WhatsApp oficial Meta</small></span>
          <span>{connectionReady(c)?'Conectado':c.providerStatus==='REVOKED'?'Autorização desativada':'Conexão pendente'}</span>
          <span><strong>{c.automationName??(c.automationStatus==='UNBOUND'?'Sem bot':'Verificar vínculo')}</strong>
            <small>{c.automationStatus==='ACTIVE'?'Ativo':c.automationStatus==='PAUSED'?'Pausado':''}</small></span>
          <Link to={'/channels/'+c.id}>{manage?'Gerenciar caixa':'Ver caixa'}</Link>
          {connectionReady(c)&&c.messagingChannelId?<Link to={'/mensagens?meta='+encodeURIComponent(c.messagingChannelId)}>Conversas e modelos →</Link>:
            manage&&<Link to="/channels/meta/connect">Conferir autorização →</Link>}
        </div>)}
      </section>
    </>}
  </section>;
}
