import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { ChannelV1 } from '@jrc/contracts';
import { useApiClient, useSession } from '../auth/SessionProvider.js';
import { listChannels } from '../channels/api.js';
import { AssignmentExample } from './AssignmentExample.js';
import { ReservedInboxes } from './ReservedInboxes.js';
import { InboxAssignment } from './InboxAssignment.js';
import { boxName, connectionReady, providerLabel, unavailable } from './inbox-assignment.js';

export function CompanyInboxes(){
  const {session,tenantRevision}=useSession();
  const org=session?.activeOrganization;
  if (!org) return null;
  return <Summary key={org.id+':'+tenantRevision} organizationId={org.id}
    manage={org.role==='OWNER'||org.role==='ADMIN'}/>;
}

function nextAction(c:ChannelV1, manage:boolean){
  if(!manage || c.provider==='CENTRAL')return 'Ver caixa';
  if(!connectionReady(c))return 'Conferir conexão';
  if(unavailable(c))return 'Verificar automação';
  return c.automationStatus==='UNBOUND'?'Vincular bot':'Gerenciar';
}

function Summary({organizationId,manage}:{organizationId:string;manage:boolean}){
  const client=useApiClient();
  const [items,setItems]=useState<ChannelV1[]>([]);
  const [state,setState]=useState<'loading'|'ok'|'failed'>('loading');
  const [refresh,setRefresh]=useState(0);
  const [example,setExample]=useState(false);
  const [assign,setAssign]=useState(false);
  const [more,setMore]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setState('loading');
    void listChannels(client,false,{pageSize:10},controller.signal).then(page=>{
      if(controller.signal.aborted)return;
      const visible=page.data.filter(c=>c.organizationId===organizationId&&!c.archivedAt);
      setItems(visible.slice(0,4));setMore(!!page.nextCursor||visible.length>4);setState('ok');
    }).catch(()=>{if(!controller.signal.aborted)setState('failed');});
    return ()=>controller.abort();
  },[client,organizationId,refresh]);
  return <section className="panel assign-summary" aria-label="Atendimento por número">
    <div className="assign-summary-head"><h2>Qual bot atende cada número?</h2>
      {manage&&<div><Link to="/automations/new">Criar bot</Link>
        <button className="button button--primary" onClick={()=>setAssign(true)}>Vincular pelo bot</button></div>}</div>
    {state==='loading'?<p>Conferindo caixas…</p>:state==='failed'?<p>Caixas indisponíveis. <button className="button button--secondary" onClick={()=>setRefresh(n=>n+1)}>Consultar novamente</button></p>:
      items.length?items.map(c=><Link key={c.id} className="assign-summary-link" to={'/channels/'+c.id+(manage && !unavailable(c)?'?area=flow':'')}>
        <span><strong>{boxName(c)}</strong><small>{c.provider==='CENTRAL'?'Central':providerLabel(c)} · {c.identity.maskedAddress??('ID da caixa · '+c.id.slice(-8))}</small></span>
        <span>{connectionReady(c)?'Conectado':'Conexão pendente'}</span>
        <span><strong>{c.automationName??(c.automationStatus==='UNBOUND'?'Sem bot':'Verificar vínculo')}</strong>
          <small>{c.automationStatus==='ACTIVE'?'Ativo':c.automationStatus==='PAUSED'?'Pausado':c.automationStatus==='UNBOUND'?'Sem automação ativa':'Conferir automação'}</small></span>
        <span>{c.destination?.name??'Sem central vinculada'}</span>
        <strong>{nextAction(c,manage)} →</strong>
      </Link>):<div className="assign-example">
        <p>{manage?'Você pode criar um bot antes de conectar o primeiro número.':'Nenhum número conectado. Um administrador pode publicar bots e vinculá-los às caixas.'}</p>
        <button type="button" className="button button--secondary" onClick={()=>setExample(true)}>Experimentar com exemplos</button>
        {example&&<AssignmentExample close={()=>setExample(false)}/>}
      </div>}
    {manage&&<><ReservedInboxes client={client} organizationId={organizationId} limit={4}/>
      <div className="assign-links"><Link to="/channels/new?provider=qr">Conectar por QR Code</Link>
        <Link to="/channels/meta/connect">Configurar Meta oficial</Link></div></>}
    <Link to="/channels">{more?'Ver todas as caixas':'Abrir caixas e conexões'}</Link>
    {assign&&<InboxAssignment client={client} organizationId={organizationId} close={changed=>{setAssign(false);if(changed)setRefresh(n=>n+1);}}/>}
  </section>;
}
