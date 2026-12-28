import {apiAssistantDraft} from '@jrc/contracts';
import {blankBot,prepareBotJson} from '../automations/bot-json.js';
import { LigoReview, type LigoItem } from '../automations/LigoReview.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {channelSetupNavigation} from '../channels/setup-navigation.js';
import { idleReceptionFlow,welcomeFlow,operatorReceptionFlow,oiaVisualReconstructionFlow,oiaBoxTemplateFlow, type AutomationGraphV1, type LigoOrigin } from '@jrc/contracts';
import { useApiClient, useSession } from '../auth/SessionProvider.js';
import {BotDescription} from '../automations/BotDescription.js';
import { createAutomation } from '../automations/api.js';
import { ImportReview, type ImportReport } from '../automations/ImportReview.js';
import { ApiClientError } from '../api/client.js';
import { AutomationAvailabilityNotice, type AutomationAvailability } from '../automations/AvailabilityNotice.js';
import '../flows/flows.css';
import '../automations/studio.css';

type Preview={name:string;graph:AutomationGraphV1;report:ImportReport};
type PendingImport={content:string;idempotencyKey:string;persisted:Preview|null};
type PendingCreation={signature:string;idempotencyKey:string};
export function NewAutomationPage(){
  const client=useApiClient(),navigate=useNavigate(),{session,tenantRevision}=useSession();
  const setup=channelSetupNavigation(useLocation().search);
  const [description,setDescription]=useState('');
  const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[availability,setAvailability]=useState<AutomationAvailability|null>(null);
  const [history,setHistory]=useState<{id:string;name:string;group:string;bot:string;revision:string}[]|null>(null);
  async function loadHistory(){
    const current=generation.current;
    setBusy(true);setError('');
    try{
      const result=await client.request<{data:NonNullable<typeof history>}>('/v1/automations/ligo/history');
      if(current===generation.current)setHistory(result.data);
    }catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current)setBusy(false);}
  }
  const [ligo,setLigo]=useState(false);
  const [template,setTemplate]=useState('BLANK');
  const [fileFailed,setFileFailed]=useState(false);
  const generation=useRef(0),pending=useRef(false),pendingImport=useRef<PendingImport|null>(null),pendingCreation=useRef<PendingCreation|null>(null);
  useEffect(()=>{generation.current++;const current=generation.current;setLigo(false);setHistory(null);setName('');setDescription('');setTemplate('BLANK');setFileFailed(false);setPreview(null);setError('');setBusy(false);setAvailability(null);pending.current=false;pendingImport.current=null;pendingCreation.current=null;
    if(session)void client.request<AutomationAvailability>('/v1/automations/status').then(status=>{if(current===generation.current)setAvailability(status);}).catch(reason=>{if(current===generation.current)setError(reason instanceof ApiClientError&&reason.code==='LIGO_REVISION_CONFLICT'?'Esta revisão já tem outro conteúdo. Informe uma nova revisão de origem.':reason instanceof ApiClientError?`${reason.message}${reason.requestId?` Solicitação: ${reason.requestId}`:''}`:'Não foi possível verificar a disponibilidade das automações. Recarregue a página.');});
    return()=>{generation.current++;pendingImport.current=null;pendingCreation.current=null;};},[client,session?.activeOrganization.id,tenantRevision]);
  const manager=Boolean(session&&['OWNER','ADMIN'].includes(session.activeOrganization.role));
  const writable=manager||(session?.activeOrganization.role==='OPERATOR'&&(availability?.authorPermission==='EDIT'||availability?.authorPermission==='PUBLISH'));
  const canCreate=writable&&Boolean(availability?.canEdit??availability?.enabled);
  const fail=(reason:unknown)=>setError(reason instanceof ApiClientError&&reason.code==='LIGO_REVISION_CONFLICT'?'Esta revisão já tem outro conteúdo. Informe uma nova revisão de origem.':reason instanceof ApiClientError?`${reason.message}${reason.requestId?` Solicitação: ${reason.requestId}`:''}`:reason instanceof Error?reason.message:'Não foi possível importar o arquivo.');
  async function importFile(file:File){
    if(pending.current||!canCreate)return;pending.current=true;setBusy(true);setError('');setFileFailed(false);setPreview(null);pendingImport.current=null;pendingCreation.current=null;const current=generation.current;
    try{
      if(file.size>2_000_000)throw new Error('Selecione um JSON de até 2 MB.');
      const content=prepareBotJson(await file.text());
      if(new Blob([content]).size>2_000_000)throw new Error('O JSON preparado excede 2 MB.');
      if(current!==generation.current)return;
      const imported=await client.request<Preview>('/v1/automation-imports/preview',{method:'POST',body:JSON.stringify({source:'AUTO',content})});
      if(current===generation.current){pendingImport.current={content,idempotencyKey:crypto.randomUUID(),persisted:null};setPreview(imported);setName(imported.name);}
    }catch(reason){if(current===generation.current){setFileFailed(true);fail(reason);}}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  async function saveDraft(creationName:string,graph:AutomationGraphV1,current:number,confirmed:Preview|null,ligo?:LigoOrigin){
      const summary=ligo?undefined:description.trim()||undefined;
      const signature=JSON.stringify({name:creationName,graph,ligo,description:summary});
      if(pendingCreation.current?.signature!==signature)pendingCreation.current={signature,idempotencyKey:crypto.randomUUID()};
      const item=await createAutomation(client,creationName,graph,pendingCreation.current.idempotencyKey,ligo,summary);
      if(current===generation.current){pendingImport.current=null;navigate(`/automations/${item.id}/edit${setup.suffix}`,{replace:true,state:confirmed?{importReport:confirmed.report}:!ligo&&template==='BLANK'?{blankEditor:item.id}:null});}
  }
  async function saveBatch(items:LigoItem[]){
    if(!canCreate||pending.current)return;
    const current=generation.current;
    pending.current=true;setBusy(true);setError('');
    try{
      const result=await client.request<{data:{id:string}[]}>('/v1/automations/ligo/import',{method:'POST',body:JSON.stringify({items})});
      if(current===generation.current)navigate('/automations/'+result.data[0]!.id+'/edit'+setup.suffix,{replace:true});
    }catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  async function saveLigo(title:string,graph:AutomationGraphV1,origin?:LigoOrigin){
    if(!canCreate||pending.current||!title.trim())return;
    const current=generation.current;
    pending.current=true;setBusy(true);setError('');
    try{await saveDraft(title,graph,current,null,origin);}
    catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  async function submit(event:FormEvent){
    event.preventDefault();if(pending.current||fileFailed||!canCreate||!name.trim())return;
    pending.current=true;setBusy(true);setError('');const current=generation.current;
    try{
      let confirmed:Preview|null=null;
      if(preview){const importState=pendingImport.current;if(!importState)throw new Error('Selecione novamente o arquivo para importar.');
        if(!importState.persisted)importState.persisted=await client.request<Preview>('/v1/automation-imports',{method:'POST',headers:{'Idempotency-Key':importState.idempotencyKey},body:JSON.stringify({source:'AUTO',content:importState.content})});
        confirmed=importState.persisted;}
      // An import may finish after leaving this route or changing the tenant.
      // Do not start a second mutation with an obsolete UI context.
      if(current!==generation.current)return;
      const graph=confirmed?.graph??(template==='BLANK'?blankBot():template==='API_AI'?apiAssistantDraft():template==='IDLE_RECEPTION'?idleReceptionFlow():template==='OPERATOR_RECEPTION'?operatorReceptionFlow():template==='OIA_VISUAL_HML'?oiaVisualReconstructionFlow():template==='OIA_BOX'?oiaBoxTemplateFlow():welcomeFlow()),creationName=name.trim();
      await saveDraft(creationName,graph,current,confirmed);
    }catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  return <section className="automation-page automation-narrow bot-create"><Link to={`/automations${setup.suffix}`}>← Voltar para automações</Link>{setup.channelPath&&<p><Link to={setup.channelPath}>Voltar à caixa para vincular e testar</Link></p>}<h1>Nova automação</h1>
    <p>Comece do zero, escolha um modelo ou importe um JSON. O bot fica em rascunho até a publicação.</p>
    {error&&<p role="alert" className="flows-alert flows-alert--error">{error}</p>}
    <AutomationAvailabilityNotice status={availability}/>
    {availability===null&&!error&&<p>Verificando disponibilidade das automações…</p>}
    {!writable?<p>Solicite acesso para criar automações ao administrador da empresa.</p>:<>
      {ligo?<>
        <button type="button" disabled={busy||!canCreate} onClick={()=>void loadHistory()}>Histórico de importações</button>
        {history&&<details open><summary>Diagramas recentes ({history.length})</summary>
          <ul style={{maxHeight:240,overflow:'auto'}}>{history.map(row=><li key={row.id}>
            <Link to={'/automations/'+row.id+'/edit'+setup.suffix}>{row.name} · {row.revision}</Link>
            <small> Bot {row.bot} · Grupo {row.group}</small>
          </li>)}</ul>
        </details>}
        <LigoReview key={JSON.stringify([session?.activeOrganization.id,tenantRevision])}
        disabled={busy||!canCreate} onCreate={saveLigo} onRehearse={saveLigo} onBatch={saveBatch}/></>:<>
      {!preview&&<div className="bot-start-mode">
      <label>Modelo inicial<select disabled={busy||!canCreate} value={template} onChange={event=>setTemplate(event.target.value)}>
        <option value="BLANK">Do zero</option><option value="API_AI">API v2 com resumo por IA</option><option value="IDLE_RECEPTION">Recepção com expediente e inatividade</option><option value="OIA_BOX">URA por caixa — Português e English</option><option value="WELCOME">Boas-vindas simples</option><option value="OPERATOR_RECEPTION">Recepção da operadora: Comercial, Suporte e Financeiro</option><option value="OIA_VISUAL_HML">OIA — RECONSTRUÇÃO VISUAL HML — PARIDADE PARCIAL</option>
      </select></label>{template==='BLANK'&&<p className="bot-blank-hint">Comece só com o início. Em <strong>Blocos</strong>, escolha o que o bot faz, dê nome a cada bloco e ligue as saídas.</p>}{template==='OPERATOR_RECEPTION'&&<p>Inclui seis assuntos e captura da solicitação com prazo de 15 minutos. No editor, escolha a caixa e o time ou agente de cada transferência antes de publicar. Não consulta ERP e não vincula nem ativa o bot automaticamente.</p>}
      {template==='API_AI'&&<p>Modelo em rascunho. Defina o endereço permitido, as credenciais da empresa e o modelo de IA. Use uma API de consulta e revise quais dados podem ser enviados à IA e ao cliente.</p>}
      {template==='IDLE_RECEPTION'&&<p>Exemplo editável no fuso de São Paulo. Revise o expediente e os feriados. MENU reinicia a coleta e SAIR encerra. Avisos após 5, 10 e 15 minutos, com fim aos 16.</p>}
      {template==='OIA_BOX'&&<p>Modelo reutilizável com quatro departamentos. Revise textos e expediente, publique e configure times e atendentes em Flow → Caixas vinculadas. Os nomes virão da caixa JRC selecionada; não há destinatários de teste predefinidos.</p>}
      {template==='OIA_VISUAL_HML'&&<p>Português e inglês, quatro departamentos e 26 caminhos. Horários e nomes iniciais são dados de teste: confirme o expediente e selecione os 13 destinos no catálogo da HML antes de publicar. Tentativas: 3; prazo de cada menu: 300 segundos. Paridade integral depende dos exports e configurações originais.</p>}
      </div>}
      {manager&&<div className="bot-import"><label>Arquivo JSON<input type="file" accept="application/json,.json" disabled={busy||!canCreate} onChange={event=>{const file=event.target.files?.[0];if(file)void importFile(file);event.target.value='';}}/></label>
        <p>Use um arquivo exportado pelo Flow ou um grafo com <code>nodes</code> e <code>edges</code> de até 2 MB. Revise antes de criar o rascunho. <a href="/exemplo-bot-jrc.json" download>Baixar exemplo JSON</a></p>
        {fileFailed&&<button type="button" onClick={()=>{setFileFailed(false);setError('')}}>Descartar arquivo</button>}
      </div>}
      {preview&&<ImportReview report={preview.report} graph={preview.graph}/>}
      <form onSubmit={event=>void submit(event)}><label>Nome da automação<input required maxLength={120} value={name} onChange={event=>setName(event.target.value)}/></label>
        <BotDescription value={description} onChange={setDescription} disabled={busy}/>
        <div className="flows-actions"><button className="flows-primary" disabled={busy||fileFailed||!canCreate||!name.trim()}>{busy?'Processando…':preview?'Importar rascunho e abrir editor':'Criar e abrir editor'}</button>
          {preview?<button type="button" disabled={busy} onClick={()=>{pendingImport.current=null;pendingCreation.current=null;setPreview(null);setName('');setDescription('');setError('');}}>Cancelar importação</button>:<Link to={`/automations${setup.suffix}`}>Cancelar</Link>}</div>
      </form>
      </>}
      {manager&&!preview&&<button className="bot-switch" type="button" disabled={busy||!canCreate} onClick={()=>{setError('');setFileFailed(false);setLigo(!ligo);}}>
        {ligo?'Voltar à criação':'Revisar mapa da Ligo (R2)'}
      </button>}
    </>}
  </section>;
}
