import { LigoReview } from '../automations/LigoReview.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {channelSetupNavigation} from '../channels/setup-navigation.js';
import { welcomeFlow,operatorReceptionFlow,oiaVisualReconstructionFlow,oiaBoxTemplateFlow, type AutomationGraphV1 } from '@jrc/contracts';
import { useApiClient, useSession } from '../auth/SessionProvider.js';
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
  const [name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[availability,setAvailability]=useState<AutomationAvailability|null>(null);
  const [ligo,setLigo]=useState(false);
  const [template,setTemplate]=useState('WELCOME');
  const generation=useRef(0),pending=useRef(false),pendingImport=useRef<PendingImport|null>(null),pendingCreation=useRef<PendingCreation|null>(null);
  useEffect(()=>{generation.current++;const current=generation.current;setLigo(false);setName('');setTemplate('WELCOME');setPreview(null);setError('');setBusy(false);setAvailability(null);pending.current=false;pendingImport.current=null;pendingCreation.current=null;
    if(session)void client.request<AutomationAvailability>('/v1/automations/status').then(status=>{if(current===generation.current)setAvailability(status);}).catch(reason=>{if(current===generation.current)setError(reason instanceof ApiClientError?`${reason.message}${reason.requestId?` Solicitação: ${reason.requestId}`:''}`:'Não foi possível verificar a disponibilidade das automações. Recarregue a página.');});
    return()=>{generation.current++;pendingImport.current=null;pendingCreation.current=null;};},[client,session?.activeOrganization.id,tenantRevision]);
  const writable=Boolean(session&&['OWNER','ADMIN'].includes(session.activeOrganization.role));
  const canCreate=writable&&Boolean(availability?.canEdit??availability?.enabled);
  const fail=(reason:unknown)=>setError(reason instanceof ApiClientError?`${reason.message}${reason.requestId?` Solicitação: ${reason.requestId}`:''}`:reason instanceof Error?reason.message:'Não foi possível importar o arquivo.');
  async function importFile(file:File){
    if(pending.current||!canCreate)return;pending.current=true;setBusy(true);setError('');setPreview(null);pendingImport.current=null;pendingCreation.current=null;const current=generation.current;
    try{
      if(file.size>2_000_000)throw new Error('Selecione um JSON de até 2 MB.');
      const content=await file.text();
      try{JSON.parse(content.replace(/^\uFEFF/,''));}catch{throw new Error('JSON inválido. Selecione o arquivo completo.');}
      if(current!==generation.current)return;
      const imported=await client.request<Preview>('/v1/automation-imports/preview',{method:'POST',body:JSON.stringify({source:'AUTO',content})});
      if(current===generation.current){pendingImport.current={content,idempotencyKey:crypto.randomUUID(),persisted:null};setPreview(imported);setName(imported.name);}
    }catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  async function saveDraft(creationName:string,graph:AutomationGraphV1,current:number,confirmed:Preview|null){
      const signature=JSON.stringify({name:creationName,graph});
      if(pendingCreation.current?.signature!==signature)pendingCreation.current={signature,idempotencyKey:crypto.randomUUID()};
      const item=await createAutomation(client,creationName,graph,pendingCreation.current.idempotencyKey);
      if(current===generation.current){pendingImport.current=null;navigate(`/automations/${item.id}/edit${setup.suffix}`,{replace:true,state:confirmed?{importReport:confirmed.report}:null});}
  }
  async function saveLigo(title:string,graph:AutomationGraphV1){
    if(!canCreate||pending.current||!title.trim())return;
    const current=generation.current;
    pending.current=true;setBusy(true);setError('');
    try{await saveDraft(title,graph,current,null);}
    catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  async function submit(event:FormEvent){
    event.preventDefault();if(pending.current||!canCreate||!name.trim())return;
    pending.current=true;setBusy(true);setError('');const current=generation.current;
    try{
      let confirmed:Preview|null=null;
      if(preview){const importState=pendingImport.current;if(!importState)throw new Error('Selecione novamente o arquivo para importar.');
        if(!importState.persisted)importState.persisted=await client.request<Preview>('/v1/automation-imports',{method:'POST',headers:{'Idempotency-Key':importState.idempotencyKey},body:JSON.stringify({source:'AUTO',content:importState.content})});
        confirmed=importState.persisted;}
      // An import may finish after leaving this route or changing the tenant.
      // Do not start a second mutation with an obsolete UI context.
      if(current!==generation.current)return;
      const graph=confirmed?.graph??(template==='OPERATOR_RECEPTION'?operatorReceptionFlow():template==='OIA_VISUAL_HML'?oiaVisualReconstructionFlow():template==='OIA_BOX'?oiaBoxTemplateFlow():welcomeFlow()),creationName=name.trim();
      await saveDraft(creationName,graph,current,confirmed);
    }catch(reason){if(current===generation.current)fail(reason);}
    finally{if(current===generation.current){pending.current=false;setBusy(false);}}
  }
  return <section className="automation-page automation-narrow"><Link to={`/automations${setup.suffix}`}>← Voltar para automações</Link>{setup.channelPath&&<p><Link to={setup.channelPath}>Voltar à caixa para vincular e testar</Link></p>}<h1>Nova automação</h1>
    <p>Crie um chatbot JRC ou importe um arquivo JSON para continuar a edição.</p>
    {error&&<p role="alert" className="flows-alert flows-alert--error">{error}</p>}
    <AutomationAvailabilityNotice status={availability}/>
    {availability===null&&!error&&<p>Verificando disponibilidade das automações…</p>}
    {!writable?<p>Somente administradores da empresa podem criar automações.</p>:<>
      {!preview&&<button type="button" disabled={busy||!canCreate} onClick={()=>{setError('');setLigo(!ligo);}}>
        {ligo?'Voltar aos modelos':'Revisar mapa da Ligo (R2)'}
      </button>}
      {ligo?<LigoReview key={JSON.stringify([session?.activeOrganization.id,tenantRevision])}
        disabled={busy||!canCreate} onCreate={(title,graph)=>void saveLigo(title,graph)}/>:<>
      <label>Arquivo JSON<input type="file" accept="application/json,.json" disabled={busy||!canCreate} onChange={event=>{const file=event.target.files?.[0];if(file)void importFile(file);event.target.value='';}}/></label>
      <p>O formato é identificado automaticamente. Arquivos com recursos externos podem exigir adaptação.</p>
      {preview&&<ImportReview report={preview.report}/>}
      {!preview&&<><label>Modelo inicial<select disabled={busy||!canCreate} value={template} onChange={event=>setTemplate(event.target.value)}>
        <option value="OIA_BOX">URA por caixa — Português e English</option><option value="WELCOME">Boas-vindas simples</option><option value="OPERATOR_RECEPTION">Recepção da operadora: Comercial, Suporte e Financeiro</option><option value="OIA_VISUAL_HML">OIA — RECONSTRUÇÃO VISUAL HML — PARIDADE PARCIAL</option>
      </select></label>{template==='OPERATOR_RECEPTION'&&<p>Inclui seis assuntos e captura da solicitação com prazo de 15 minutos. No editor, escolha a caixa e o time ou agente de cada transferência antes de publicar. Não consulta ERP e não vincula nem ativa o bot automaticamente.</p>}</>}
      {!preview&&template==='OIA_BOX'&&<p>Modelo reutilizável com quatro departamentos. Revise textos e expediente, publique e configure times e atendentes em Flow → Caixas vinculadas. Os nomes virão da caixa JRC selecionada; não há destinatários de teste predefinidos.</p>}
      {!preview&&template==='OIA_VISUAL_HML'&&<p>Português e inglês, quatro departamentos e 26 caminhos. Horários e nomes iniciais são dados de teste: confirme o expediente e selecione os 13 destinos no catálogo da HML antes de publicar. Tentativas: 3; prazo de cada menu: 300 segundos. Paridade integral depende dos exports e configurações originais.</p>}
      <form onSubmit={event=>void submit(event)}><label>Nome da automação<input required maxLength={120} value={name} onChange={event=>setName(event.target.value)}/></label>
        <div className="flows-actions"><button className="flows-primary" disabled={busy||!canCreate||!name.trim()}>{busy?'Processando…':preview?'Importar rascunho e abrir editor':'Criar e abrir editor'}</button>
          {preview?<button type="button" disabled={busy} onClick={()=>{pendingImport.current=null;pendingCreation.current=null;setPreview(null);setName('');setError('');}}>Cancelar importação</button>:<Link to={`/automations${setup.suffix}`}>Cancelar</Link>}</div>
      </form>
      </>}
    </>}
  </section>;
}
