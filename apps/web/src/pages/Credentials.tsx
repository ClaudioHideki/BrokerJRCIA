import { useEffect,useRef,useState,type FormEvent } from 'react';
import { useApiClient,useSession } from '../auth/SessionProvider.js';
import { ApiClientError } from '../api/client.js';
import {AiCredentialPolicySchema,type AiModelPolicy,HttpCredentialPolicySchema,openAIConversationModels} from '@jrc/contracts';
import {ZodError} from 'zod';
import {AiCredentialPolicyForm} from '../automations/AiCredentialPolicyForm.js';
import {HttpCredentialPolicyForm} from '../automations/HttpCredentialPolicyForm.js';
import {OpenAiActions,OpenAiCredentialForm,openAIMessage,type LoadOpenAIModels,type SubmitOpenAI} from './OpenAiCredentials.js';

import {ServicePicker,availableName,matchesName,isCustomAuth,httpDestination,isHttpKind,legacyAuth,type Service} from './CredentialPresets.js';
import {HttpAuthConnection,HttpAuthForm,type SubmitHttpAuth} from './CustomAuthCredentials.js';

import {CredentialDialog,CredentialList,type Credential} from './CredentialList.js';
const kinds=['HTTP_HEADER','BEARER','BASIC','POSTGRES','MYSQL','AI_PROVIDER','GENERIC_JSON'] as const;
const message=(error:unknown)=>error instanceof ApiClientError?`${error.message}${error.requestId?` Solicitação: ${error.requestId}`:''}`:'Não foi possível concluir.';

export function CredentialsPage(){
 const {session,switchPending}=useSession();
 if(!session||switchPending)return null;
 const org=session.activeOrganization;
 return <CredentialManager key={[org.id,session.user?.id,org.role].join(':')} editable={['OWNER','ADMIN'].includes(org.role)}/>;
}
function CredentialManager({editable}:{editable:boolean}){
 const client=useApiClient(),[items,setItems]=useState<Credential[]>([]),[name,setName]=useState(''),[type,setType]=useState<(typeof kinds)[number]>('BEARER'),[aiBaseUrl,setAiBaseUrl]=useState(''),[aiKey,setAiKey]=useState(''),[aiPolicy,setAiPolicy]=useState<{models:AiModelPolicy[];monthlyCostMicros:number}|null>(null),[secret,setSecret]=useState(''),[origins,setOrigins]=useState(''),[token,setToken]=useState(''),[headerName,setHeaderName]=useState(''),[headerValue,setHeaderValue]=useState(''),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [service,setService]=useState<Service>('OpenAI');
 const [selected,setSelected]=useState<string|null>(null),[loading,setLoading]=useState(true);
 const current=useRef(false),latestRead=useRef(0);
 async function refresh(){
   if(!current.current)return;
   const generation=++latestRead.current;
   const result=await client.request<{data:Credential[]}>('/v1/credentials');
   if(current.current&&latestRead.current===generation){setItems(result.data);setLoading(false);return result.data;}
 }
 useEffect(()=>{
   current.current=true;
   void refresh().catch(reason=>{if(current.current){setLoading(false);setError(message(reason));}});
   return ()=>{current.current=false;latestRead.current++;};
 },[client]);
 async function create(event:FormEvent){event.preventDefault();if(!editable||busy)return;setNotice('');setBusy(true);setError('');try{const parsed=type==='BEARER'?{token}:type==='HTTP_HEADER'?{name:headerName,value:headerValue}:type==='BASIC'?{username,password}:type==='AI_PROVIDER'?{baseUrl:aiBaseUrl,apiKey:aiKey}:JSON.parse(secret) as Record<string,unknown>;const metadata=['BEARER','BASIC','HTTP_HEADER'].includes(type)?HttpCredentialPolicySchema.parse({allowedOrigins:origins.split(/\r?\n/u).map(value=>value.trim()).filter(Boolean)}):type==='AI_PROVIDER'?{aiPolicy:AiCredentialPolicySchema.parse(aiPolicy)}:{};await client.request('/v1/credentials',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({name,type,secret:parsed,metadata})});setName('');setAiBaseUrl('');setAiKey('');setAiPolicy(null);setSecret('');setToken('');setHeaderName('');setHeaderValue('');setUsername('');setPassword('');setOrigins('');setNotice('Credencial criada. O segredo foi removido do formulário.');await refresh();}catch(reason){setError(reason instanceof ZodError?'Informe de 1 a 20 destinos HTTPS públicos, um por linha e sem caminhos ou tokens.':reason instanceof SyntaxError?'Informe o segredo como objeto JSON válido.':message(reason));}finally{setBusy(false);}}
 async function action(path:string,init:RequestInit,success:string){if(!editable||busy)return;setNotice('');setBusy(true);setError('');try{await client.request(path,init);setNotice(success);await refresh();}catch(reason){setError(message(reason));}finally{setBusy(false);}}
 const loadModels:LoadOpenAIModels=async({id,revision})=>{
   if(!editable||busy)return null;
   setBusy(true);setNotice('');setError('');
   try{
     const result=await client.request<{revision:number;models:string[]}>('/v1/credentials/'+id+'/openai-models');
     if(!current.current)return null;
     if(result?.revision!==revision){setError('A credencial mudou. Atualize a página antes de continuar.');return null;}
     const available=openAIConversationModels.filter(name=>Array.isArray(result.models)&&result.models.includes(name));
     if(!available.length){setError('Nenhum modelo de conversa ativo está disponível para esta chave. Confira as permissões na OpenAI.');return null;}
     return available;
   }catch(reason){setError(openAIMessage(reason,'list'));return null;}
   finally{setBusy(false);}
 };
 const submitOpenAI:SubmitOpenAI=async input=>{
   if(!editable||busy)return false;
   setBusy(true);setNotice('');setError('');
   const {kind,model}=input;
   try{
     const base='OpenAI · '+model;
     if(kind==='create'&&items.some(item=>item.status==='ACTIVE'&&matchesName(item.name,base))){
       setError('Já existe uma credencial com este nome. Para atualizar a chave, use “Trocar chave” nas credenciais salvas.');
       return false;
     }
     const result=kind==='create'?
       await client.request<Credential>('/v1/credentials',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},
         body:JSON.stringify({name:availableName(items,base),type:'AI_PROVIDER',secret:input.secret,metadata:{openaiModel:model}})}):
       kind==='rotate'?
         await client.request<Credential>('/v1/credentials/'+input.id,{method:'PUT',body:JSON.stringify({revision:input.revision,secret:input.secret})}):
       kind==='model'?
         await client.request<Credential>('/v1/credentials/'+input.id+'/openai-model',{method:'POST',body:JSON.stringify({revision:input.revision,model})}):
         await client.request<Credential>('/v1/credentials/'+input.id+'/test',{method:'POST',body:'{}'});
     if(!current.current)return false;
     const confirmed=result?.type==='AI_PROVIDER'&&result.status==='ACTIVE'&&result.metadata?.openaiModel===model&&
       (kind==='create'||result.id===input.id)&&(kind!=='test'||Boolean(result.lastTestedAt))&&
       (kind!=='model'||result.revision>input.revision);
     if(!confirmed)setError('O servidor não confirmou o modelo no modo simples. Confira a versão do Broker e a lista de credenciais antes de tentar novamente.');
     else setNotice(kind==='test'?'Chave aceita e modelo disponível. Para validar o saldo, teste uma mensagem no Flow.':
       kind==='model'?'Modelo atualizado. Revise os blocos no Flow para usar a nova revisão da credencial.':
       kind==='rotate'?'Chave da OpenAI atualizada. Revise o vínculo dos blocos no Flow.':'Credencial da OpenAI salva. Verifique o acesso ao modelo antes de testar o Flow.');
     try{
       const rows=await refresh();
       if(confirmed&&kind==='create'&&rows?.some(row=>row.id===result.id))setSelected(result.id);
     }catch{if(confirmed)setError('Atualize a página para ver a nova lista de credenciais.');}
     return confirmed;
   }catch(reason){setError(openAIMessage(reason,kind));return false;}
   finally{setBusy(false);}
 };
 const submitHttpAuth:SubmitHttpAuth=async({name,type,origin,baseUrl,secret,existing})=>{
   if(!editable||busy)return false;
   setBusy(true);setNotice('');setError('');
   try{
     const custom=type==='HTTP_HEADER'&&'headers' in secret;
     const metadata={allowedOrigins:[origin],baseUrl,...(custom?{customAuth:true}:{})};
     const result=existing?
       await client.request<Credential>('/v1/credentials/'+existing.id,{method:'PUT',body:JSON.stringify({revision:existing.revision,secret})}):
       await client.request<Credential>('/v1/credentials',{method:'POST',headers:{'Idempotency-Key':crypto.randomUUID()},
         body:JSON.stringify({name,type,metadata,secret})});
     if(!current.current)return false;
     const destination=result&&httpDestination(result);
     const confirmed=result?.status==='ACTIVE'&&result.name===name&&result.type===type&&isCustomAuth(result)===custom&&
       destination?.origin===origin&&destination.baseUrl===baseUrl&&
       (!existing||result.id===existing.id&&result.revision===existing.revision+1);
     if(!confirmed)setError('O servidor não confirmou a URL base e o tipo de autenticação. Confira a lista antes de tentar novamente.');
     else setNotice(existing?'Credencial atualizada. Revise os vínculos no Flow antes de publicar.':
       'Credencial salva. O acesso ao serviço ainda não foi testado.');
     try{
       const rows=await refresh();
       if(confirmed&&!existing&&rows?.some(row=>row.id===result.id))setSelected(result.id);
     }catch{if(confirmed)setError('Atualize a página para ver a nova lista de credenciais.');}
     return confirmed;
   }catch(reason){
     if(current.current)setError(reason instanceof ApiClientError&&reason.code==='CREDENTIAL_HTTP_INVALID'
       ?'Confira a URL base e os campos da autenticação escolhida.'
       :'Não foi possível confirmar a gravação. Confira as credenciais salvas antes de tentar novamente.');
     return false;
   }finally{if(current.current)setBusy(false);}
 };
 function choose(next:Service){
   if(busy||service===next)return;
   clearForm();setService(next);setError('');setNotice('');
 }
 function clearForm(){
   setName('');setType('BEARER');setAiBaseUrl('');setAiKey('');setAiPolicy(null);
   setSecret('');setOrigins('');setToken('');setHeaderName('');setHeaderValue('');setUsername('');setPassword('');
 }
 function open(id:string|null){
   if(busy)return;
   clearForm();setSelected(id);setService('OpenAI');setError('');setNotice('');
 }
 const selectedItem=items.find(row=>row.id===selected);
 const feedback=<>
   {error&&<p role="alert" className="flows-alert flows-alert--error">{error}</p>}
   {notice&&<p role="status" className="flows-alert">{notice}</p>}
 </>;
 return <section className="automation-page credential-page">
   <CredentialList items={items} editable={editable} loading={loading} busy={busy||loading} open={open}/>
   {!selected&&feedback}
   {selected&&(selectedItem||selected==='new'&&editable)&&<CredentialDialog key={selected} item={selectedItem} busy={busy} close={()=>open(null)} feedback={feedback}>
   {selected==='new'&&<>
     <ServicePicker service={service} busy={busy} choose={choose}/>
     {service==='OpenAI'?<OpenAiCredentialForm busy={busy} submit={submitOpenAI}/>:
       <HttpAuthForm key={service} custom={service==='Personalizada'} items={items} busy={busy} submit={submitHttpAuth}/>}
    {editable&&<details key={"advanced-"+service} className="credential-advanced"><summary>Nova credencial</summary>
        <p>{type==='GENERIC_JSON'?'Para enviar cabeçalhos HTTP no Flow, escolha Personalizada acima. O JSON genérico armazena dados para outros conectores.':'Configuração avançada para outros serviços e APIs.'}</p>
        <form className="credential-form" onSubmit={event=>void create(event)}><label>Nome<input required value={name} onChange={event=>setName(event.target.value)}/></label>
        <label>Tipo<select value={type} onChange={event=>setType(event.target.value as typeof type)}>{kinds.map(kind=><option key={kind}>{kind}</option>)}</select></label>
        {type==='BEARER'?<label>Token da credencial<input type="password" autoComplete="new-password" required value={token} onChange={event=>setToken(event.target.value)}/></label>:type==='BASIC'?<><label>Usuário da credencial<input required value={username} onChange={event=>setUsername(event.target.value)}/></label><label>Senha da credencial<input type="password" autoComplete="new-password" required value={password} onChange={event=>setPassword(event.target.value)}/></label></>:type==='HTTP_HEADER'?<><label>Nome do header<input required value={headerName} onChange={event=>setHeaderName(event.target.value)}/></label><label>Valor do header<input type="password" autoComplete="new-password" required value={headerValue} onChange={event=>setHeaderValue(event.target.value)}/></label></>:type==='AI_PROVIDER'?<><label>Endpoint HTTPS do provedor<input type="url" required value={aiBaseUrl} onChange={event=>setAiBaseUrl(event.target.value)}/></label><label>Chave do provedor de IA<input type="password" autoComplete="new-password" required value={aiKey} onChange={event=>setAiKey(event.target.value)}/></label><p>{aiPolicy?'Política administrativa definida.':'Defina e salve abaixo a política administrativa antes de salvar a credencial.'}</p></>:<label>Segredo em JSON<textarea aria-label="Segredo em JSON" required value={secret} onChange={event=>setSecret(event.target.value)}/></label>}
        {['BEARER','BASIC','HTTP_HEADER'].includes(type)&&<label>Destinos HTTPS permitidos<textarea required value={origins} onChange={event=>setOrigins(event.target.value)} placeholder="https://api.empresa.com"/><small>Um origin por linha, sem caminho ou token.</small></label>}
        <button className="flows-primary" disabled={busy||type==='AI_PROVIDER'&&!aiPolicy}>Salvar credencial</button></form>
        {type==='AI_PROVIDER'&&<AiCredentialPolicyForm key={type} name={name||'Nova credencial'} policy={aiPolicy??{models:[],monthlyCostMicros:1000000}} disabled={busy} onSave={policy=>{setAiPolicy(policy);setNotice('Política definida. Salve a credencial com o endpoint e a chave.');}}/>}</details>}
   </>}
   {selectedItem&&(()=>{
      const item=selectedItem;
      const model=item.type==='AI_PROVIDER'&&typeof item.metadata?.openaiModel==='string'?item.metadata.openaiModel:null;
      const custom=isCustomAuth(item);
      const local=isHttpKind(item.type);
      const fixed=local&&(custom||item.metadata?.baseUrl!==undefined||!!legacyAuth(item));
      const scoped=fixed||!!httpDestination(item);
      return <article>
        {item.status==='REVOKED'?<p>Esta credencial foi revogada. Crie uma nova para voltar a usar o serviço.</p>:model?<div className="vault-connection">
          {!error&&!notice&&<p className={'vault-check'+(item.lastTestedAt?' is-verified':'')}>{item.lastTestedAt?'Acesso ao modelo verificado em '+new Date(item.lastTestedAt).toLocaleString('pt-BR'):'Chave salva. Verifique o acesso ao modelo.'}</p>}
          <p>Modelo de conversa · {model}</p>
          <dl className="vault-fields"><dt>URL da OpenAI</dt><dd>https://api.openai.com/v1</dd>
          <dt>Chave da API</dt><dd aria-label="Chave protegida">••••••••••••••••</dd></dl>
        </div>:scoped?<HttpAuthConnection key={item.id+':'+item.revision} item={item} editable={editable} busy={busy} submit={submitHttpAuth}/>:
        <p>Credencial salva. O valor original fica protegido.</p>}
        {!model&&item.type==='AI_PROVIDER'&&item.status==='ACTIVE'&&<details>
          <summary>Configurações avançadas de IA</summary>
          <AiCredentialPolicyForm key={item.id+':'+item.revision} name={item.name} policy={AiCredentialPolicySchema.safeParse(item.metadata?.aiPolicy).success?AiCredentialPolicySchema.parse(item.metadata?.aiPolicy):{models:[],monthlyCostMicros:1000000}} disabled={!editable||busy} onSave={policy=>void action('/v1/credentials/'+item.id+'/ai-policy',{method:'PUT',body:JSON.stringify({revision:item.revision,...policy})},'Política de IA atualizada. Selecione novamente a credencial e o modelo nos blocos antes de publicar.')}/>
        </details>}
        {local&&!fixed&&item.status==='ACTIVE'&&<details><summary>Destinos permitidos</summary><HttpCredentialPolicyForm key={item.id+':'+item.revision} name={item.name} allowedOrigins={Array.isArray(item.metadata?.allowedOrigins)?item.metadata.allowedOrigins.filter((value):value is string=>typeof value==='string'):[]} disabled={!editable||busy} onSave={allowedOrigins=>void action(`/v1/credentials/${item.id}/http-policy`,{method:'PUT',body:JSON.stringify({revision:item.revision,allowedOrigins})},'Destinos atualizados. Selecione novamente esta credencial nos blocos de consulta antes de publicar.')}/></details>}
        {editable&&item.status==='ACTIVE'&&<div className="flows-actions">
          {model?<OpenAiActions key={item.id+':'+item.revision} id={item.id} model={model} revision={item.revision} busy={busy} submit={submitOpenAI} loadModels={loadModels}/>:
          custom?<button disabled={busy} onClick={()=>void action('/v1/credentials/'+item.id+'/test',{method:'POST',body:'{}'},'Formato válido. Nenhuma chamada foi enviada ao fornecedor.')}>Verificar formato</button>:
          scoped?<button disabled={busy} onClick={()=>void action('/v1/credentials/'+item.id+'/test',{method:'POST',body:'{}'},
            'Validação local concluída, sem contato com o fornecedor.')}>Testar</button>:<>
            <button disabled={busy} onClick={()=>void action('/v1/credentials/'+item.id+'/test',{method:'POST',body:'{}'},
              local?'Validação local concluída, sem contato com o fornecedor.':'Teste concluído.')}>Testar</button>
            <button disabled={busy} onClick={()=>{const next=window.prompt('Novo segredo em JSON');if(next)try{void action(`/v1/credentials/${item.id}`,{method:'PUT',body:JSON.stringify({revision:item.revision,secret:JSON.parse(next)})},'Credencial rotacionada.');}catch{setError('JSON inválido.');}}}>Rotacionar</button>
          </>}
          <button disabled={busy} className="credential-revoke" onClick={()=>{if(window.confirm('Revogar “'+item.name+'”? Os fluxos que usam esta chave poderão parar.'))void action(`/v1/credentials/${item.id}`,{method:'DELETE',body:JSON.stringify({revision:item.revision})},'Credencial revogada.');}}>Revogar</button>
        </div>}
      </article>;
   })()}
   </CredentialDialog>}
 </section>;
}
