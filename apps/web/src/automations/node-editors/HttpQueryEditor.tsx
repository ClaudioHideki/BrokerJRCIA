import {ResponseMapper} from '../ResponseMapper.js';
import {useEffect,useRef,useState} from 'react';
import {HttpQueryNodeConfigSchema,matchesHttpCredentialBaseUrl,ResponseFieldsSchema,type FlowNode,type HttpCredentialCatalogPage} from '@jrc/contracts';
import {HttpPayloadEditor} from './HttpPayloadEditor.js';
import type {ApiClient} from '../../api/client.js';
import {getHttpCredentialCatalogPage} from '../api.js';
import {JadeStepEditor} from './JadeStepEditor.js';
import './HttpQueryEditor.css';

type Credential=HttpCredentialCatalogPage['data'][number];
type HttpProps={node:FlowNode;editable:boolean;client:ApiClient;organizationId:string;rootAutomationId:string;onChange:(data:Record<string,unknown>)=>void};
const urlSchema=HttpQueryNodeConfigSchema.options[0].shape.url;
const authKey=/^(?:authorization|cookie|(?:access[-_]?|refresh[-_]?)?token|password|senha|secret|client[-_]?secret|(?:x[-_]?)?api[-_]?key)$/i;
const embeddedAuth=/\bbearer\s+\S+|https?:\/\/[^/\s?#]*@|[?&#"](?:authorization|cookie|(?:access[-_]?|refresh[-_]?)?token|password|senha|secret|client[-_]?secret|(?:x[-_]?)?api[-_]?key)"?\s*[:=]/i;
function containsAuth(value:string){
 if(embeddedAuth.test(value))return true;
 // A Basic credential encodes “username:password”. Product names can start with Basic too.
 for(const match of value.matchAll(/\bbasic\s+([a-z0-9+/]+={0,2})/gi)){
  try{if(atob(match[1]!).includes(':'))return true;}catch{ /* Not valid base64. */ }
 }
 return false;
}
const vaultHint='Cadastre os dados de autenticação em Credenciais. Não cole chaves ou senhas no bloco.';
function permits(row:Credential,url:string){
 return urlSchema.safeParse(url).success&&row.allowedOrigins.includes(new URL(url).origin)&&
   (!row.baseUrl||matchesHttpCredentialBaseUrl(row.baseUrl,url));
}
function sampleUrl(url:string,parameters:[string,unknown][]){
 const sample=new URL(url);
 for(const [name] of parameters)sample.searchParams.set(name,'exemplo');
 return sample.href;
}
export function HttpQueryEditor(props:HttpProps){
 return Object.hasOwn(props.node.data,'jadeConfigVersion')?<JadeStepEditor {...props}/>:
  <ExternalQueryEditor key={props.organizationId+':'+props.rootAutomationId+':'+props.node.id} {...props}/>;
}
function ExternalQueryEditor({node,editable,client,organizationId,rootAutomationId,onChange}:HttpProps){
 const [rows,setRows]=useState<Credential[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[localError,setLocalError]=useState(''),[cursor,setCursor]=useState<string|null>(null);
 const generation=useRef(0),controller=useRef<AbortController|null>(null),seen=useRef(new Set<string>());
 const context=useRef(''),key=organizationId+':'+rootAutomationId+':'+node.id;context.current=key;
 const modern=node.data.httpConfigVersion!==undefined;
 const load=async(next?:string)=>{
  if(!editable||!modern)return;const current=++generation.current;controller.current?.abort();const abort=new AbortController();controller.current=abort;setLoading(true);setError('');
  try{const page=await getHttpCredentialCatalogPage(client,organizationId,rootAutomationId,next,abort.signal);
   if(current!==generation.current||context.current!==key)return;
   if(page.nextCursor&&(page.nextCursor===next||seen.current.has(page.nextCursor)))throw new Error('PAGINATION_INVALID');
   if(!next)seen.current.clear();if(page.nextCursor)seen.current.add(page.nextCursor);
   setRows(previous=>[...new Map([...(next?previous:[]),...page.data].map(row=>[row.id,row])).values()]);setCursor(page.nextCursor);
  }catch{if(current===generation.current&&context.current===key){setError('Não foi possível carregar as credenciais. Atualize o catálogo ou confira seu acesso à empresa.');if(!next){setRows([]);setCursor(null);}}}
  finally{if(current===generation.current&&context.current===key)setLoading(false);}
 };
 useEffect(()=>{setRows([]);setCursor(null);setError('');seen.current.clear();void load();return()=>{generation.current++;controller.current?.abort();};},[client,organizationId,rootAutomationId,node.id,editable,modern]);
 const patch=(values:Record<string,unknown>)=>{if(!editable)return;setLocalError('');onChange({...node.data,...values})};
 if(!modern)return <div><p>Este bloco conserva uma configuração histórica. Converta explicitamente para uma consulta GET delimitada e selecione novamente a credencial antes de publicar.</p><button type="button" disabled={!editable} onClick={()=>onChange({httpConfigVersion:1,method:'GET',url:String(node.data.url??''),credentialId:'',queryParameters:{},target:String(node.data.target??'http.result'),timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0})}>Configurar consulta HTTPS</button></div>;
 const selected=rows.find(row=>row.id===node.data.credentialId),parameters=node.data.queryParameters&&typeof node.data.queryParameters==='object'&&!Array.isArray(node.data.queryParameters)?Object.entries(node.data.queryParameters as Record<string,unknown>):[];
 const url=String(node.data.url??''),writing=node.data.httpConfigVersion===2;
 const profile=node.data.requestProfile;
 const stale=selected&&selected.revision!==node.data.credentialRevision;
 const invalidBase=selected?.baseUrl&&!permits(selected,selected.baseUrl);
 const parsed=HttpQueryNodeConfigSchema.safeParse(node.data);
 const issue=parsed.success?null:parsed.error.issues[0];
 const needsUrl=url&&!urlSchema.safeParse(url).success;
 let policyMessage='';
 if(stale)policyMessage='A credencial está desatualizada. Confira o endereço antes de usar a revisão atual.';
 else if(selected&&!selected.allowedOrigins.length)policyMessage='Defina os destinos HTTPS permitidos para esta credencial em Credenciais e atualize este catálogo.';
 else if(invalidBase)policyMessage='A URL base não está entre os destinos permitidos desta credencial.';
 else if(needsUrl)policyMessage='Informe uma URL HTTPS fixa. Use a seção Parâmetros para os dados da consulta.';
 else if(selected&&url&&!permits(selected,url))policyMessage=selected.baseUrl
   ?'Este destino não está permitido. Use a URL base da credencial ou um caminho dentro dela.'
   :'Este destino não está permitido. Escolha um endereço autorizado em Credenciais.';
 else if(!selected&&node.data.credentialId&&!loading&&!error)policyMessage='A credencial selecionada não está disponível. Atualize o catálogo e escolha uma credencial ativa desta empresa.';
 const validation=issue&&selected&&url&&!loading?(
   issue.path[0]==='queryParameters'?'Revise os parâmetros. Cada nome deve começar por uma letra ou sublinhado.':
   issue.path[0]==='headers'?'Revise os cabeçalhos opcionais da requisição.':
   issue.path[0]==='target'?'Informe uma variável de saída válida.':
   issue.path[0]==='responseFields'?'Escolha os campos da resposta e uma variável diferente para o código HTTP.':
   issue.path[0]==='bodyJson'&&!profile?'':issue.message
 ):'';
 const warning=error||localError||policyMessage||validation;
 function chooseCredential(id:string){
  if(!editable||loading)return;
  if(!id){
   const next:Record<string,unknown>={...node.data,credentialId:''};delete next.credentialRevision;
   setLocalError('');onChange(next);return;
  }
  const row=rows.find(value=>value.id===id);
  if(!row)return;
  if(row.baseUrl&&!permits(row,row.baseUrl)){setLocalError('A URL base não está entre os destinos permitidos desta credencial.');return}
  const binding={credentialId:row.id,credentialRevision:row.revision};
  if(!url.trim()){patch({...binding,url:row.baseUrl??''});return}
  if(permits(row,url)){patch(binding);return}
  const action=row.baseUrl?'substituir o endereço pela nova URL base':'limpar o endereço';
  if(!window.confirm('A credencial não permite o endereço atual. Deseja '+action+'? Revise os dados da requisição antes de publicar.'))return;
  patch({...binding,url:row.baseUrl??''});
 }
 function changeMethod(method:string){
  if(!editable||!['GET','POST','PUT','PATCH'].includes(method)||method===node.data.method)return;
  const next={...node.data};
  if(method==='GET'){
   if(writing&&!window.confirm('Voltar a GET remove o corpo JSON, o perfil e os cabeçalhos adicionais. Continuar?'))return;
   delete next.bodyJson;delete next.headers;
  }else if(profile&&!window.confirm('Este perfil usa POST. Remover o perfil e manter o corpo JSON como uma requisição personalizada?'))return;
  delete next.requestProfile;delete next.forwardService;delete next.contextVariable;
  setLocalError('');
  onChange(method==='GET'?{...next,httpConfigVersion:1,method}:
   {...next,httpConfigVersion:2,method,headers,bodyJson:node.data.bodyJson??'{}',retryAttempts:0});
 }
 function setText(field:'url'|'bodyJson',value:string){
  if(containsAuth(value)){setLocalError(vaultHint);return}
  patch({[field]:value});
 }
 const replaceParameters=(values:Array<[string,unknown]>)=>patch({queryParameters:Object.fromEntries(values)});
 function parameter(index:number,name:string,value:string){
  if(authKey.test(name)||containsAuth(value)){setLocalError(vaultHint);return}
  if(parameters.some(([other],i)=>i!==index&&other===name)){setLocalError('Use nomes diferentes para os parâmetros.');return}
  replaceParameters(parameters.map((entry,i)=>i===index?[name,value]:entry));
 }
 const parsedFields=ResponseFieldsSchema.safeParse(node.data.responseFields);
 const fields=parsedFields.success?parsedFields.data:[];
 function responseMode(mode:string){
   if(mode==='selected'){patch({responseMode:mode,responseFields:[]});return}
   if(fields.length&&!window.confirm('Remover o mapeamento dos campos da resposta?'))return;
   const data={...node.data};delete data.responseFields;onChange({...data,responseMode:mode});
 }
 const headers=(node.data.headers??{}) as Record<string,string>;
 const header=(name:string,value:string)=>{
  if(containsAuth(value)){setLocalError(vaultHint);return}
  const next={...headers};if(value)next[name]=value;else delete next[name];patch({headers:next});
 };
 const sampleKey=String(node.data.credentialId??'')+':'+String(node.data.credentialRevision??'');
 return <div className="jrc-api-v2">
  <h4>API v2</h4>
  <section>
   <label>Credencial da consulta
    <select disabled={!editable||loading||!rows.length} value={String(node.data.credentialId??'')} onChange={e=>chooseCredential(e.target.value)}>
     <option value="">{loading?'Carregando…':'Selecione pelo nome'}</option>
     {rows.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
   </label>
   {editable&&<div className="api-links">
    <button type="button" disabled={loading} onClick={()=>void load()}>Atualizar credenciais</button>
    {cursor&&<button type="button" disabled={loading} onClick={()=>void load(cursor)}>Carregar mais credenciais</button>}
    {stale&&<button type="button" disabled={loading} onClick={()=>chooseCredential(selected.id)}>Usar revisão atual</button>}
   </div>}
   {editable&&!loading&&!rows.length&&!error&&<p>Nenhuma credencial HTTP ativa. Cadastre a conexão em Credenciais.</p>}
   {selected?.baseUrl?<small>URL base <code>{selected.baseUrl}</code>. Complete o caminho da operação abaixo.</small>:
    selected?<small>Destinos permitidos · {selected.allowedOrigins.join(', ')||'configure em Credenciais'}</small>:
    <small>A autenticação fica em Credenciais. Use apenas os dados da operação neste bloco.</small>}
   <div className="api-destination">
    <label>Método HTTP
     <select disabled={!editable} value={String(node.data.method)} onChange={e=>changeMethod(e.target.value)}>
      {['GET','POST','PUT','PATCH'].map(method=><option key={method}>{method}</option>)}
     </select>
    </label>
    <label>Endereço HTTPS da consulta
     <input disabled={!editable} autoComplete="off" spellCheck={false} maxLength={2048} value={url}
      onChange={event=>setText('url',event.target.value)} placeholder="https://api.exemplo.com/recurso"/>
    </label>
   </div>
   {warning&&<p role="alert">{warning}</p>}
  </section>
  <section>
   <h5>Parâmetros de consulta</h5>
   {parameters.map(([name,value],index)=><div className="api-pair" key={index}>
    <label>Nome<input aria-label={'Nome do parâmetro '+(index+1)} disabled={!editable} maxLength={64} value={name}
     autoComplete="off" onChange={e=>parameter(index,e.target.value,String(value??''))}/></label>
    <label>Valor<input aria-label={'Valor do parâmetro '+(index+1)} disabled={!editable} maxLength={2048} value={String(value??'')}
     autoComplete="off" placeholder="{{variavel}}" onChange={e=>parameter(index,name,e.target.value)}/></label>
    <button type="button" disabled={!editable} aria-label={'Remover parâmetro '+(index+1)}
     onClick={()=>replaceParameters(parameters.filter((_entry,i)=>i!==index))}>×</button>
   </div>)}
   <button type="button" aria-label="Adicionar parâmetro de consulta" disabled={!editable||loading||parameters.length>=20} onClick={()=>{
    let index=1;while(parameters.some(([name])=>name==='parametro'+index))index++;
    replaceParameters([...parameters,['parametro'+index,'']]);
   }}>+ Adicionar parâmetro</button>
   {parameters.length>0&&selected&&parsed.success&&!warning&&<details>
    <summary>Prévia da requisição</summary>
    <pre aria-label="Prévia da URL">{parsed.data.method+' '+sampleUrl(url,parameters)}</pre>
    <small>Simulação local da URL. Cada valor de parâmetro é substituído por “exemplo”. Nenhuma requisição é enviada.</small>
   </details>}
  </section>
  {writing&&<section>
   <h5>Requisição JSON</h5>
   {profile==='N8N_AGENT_HML'
    ? <p role="status">Ensaio de agente n8n. Use a URL de teste e a credencial exclusiva do laboratório. O Broker confere a conversa e a caixa antes de enviar e ao receber a resposta.</p>
    : profile!=null&&<p>Perfil de consulta via POST · {String(profile)}. {profile==='FORWARD_CONTACT'?'Informe o destino e o contato.':profile==='DOCUMENT'?'Revise CPF e defina usuario e TenantId por empresa antes de usar.':'O código do cliente deve ser numérico. Informe o telefone nacional como texto e a OS somente na consulta por ordem.'}</p>}
   <small>Use variáveis nos valores, como {"{{message}}"}. Não inclua senhas ou tokens.</small>
   <HttpPayloadEditor key={sampleKey} body={String(node.data.bodyJson??'')} editable={editable} onChange={bodyJson=>setText('bodyJson',bodyJson)}/>
   <details>
    <summary>Cabeçalhos opcionais</summary>
    <small>Content-Type e Accept usam application/json. A autenticação vem da credencial selecionada.</small>
    <label>Accept-Language<input disabled={!editable} maxLength={35} value={headers['accept-language']??''} onChange={e=>header('accept-language',e.target.value)} placeholder="pt-BR"/></label>
    <label>X-Request-ID<input disabled={!editable} maxLength={128} value={headers['x-request-id']??''} onChange={e=>header('x-request-id',e.target.value)}/></label>
   </details>
   <small>Sem repetição automática. Se o retorno for incerto, confira a execução antes de tentar de novo.</small>
  </section>}
  <section>
   <h5>Dados de saída</h5>
   <label>Conteúdo da resposta em caso de sucesso
    <select disabled={!editable} value={String(node.data.responseMode??'full')} onChange={e=>responseMode(e.target.value)}>
     <option value="full">Status, cabeçalhos e corpo</option>
     <option value="body">Somente o corpo</option>
     <option value="selected">Escolher campos do JSON</option>
    </select>
   </label>
   <label>{node.data.responseMode==='selected'?'Guardar código HTTP na variável':'Guardar resposta na variável'}
    <input disabled={!editable} value={String(node.data.target??'')} onChange={event=>patch({target:event.target.value})}/>
   </label>
   {node.data.responseMode==='selected'&&<fieldset className="flow-http-fields" disabled={!editable}>
    <legend>Campos da resposta</legend>
    <p>Escolha até 16 valores simples. O Flow guarda os campos escolhidos e o código HTTP. Uma escrita com resposta incompleta ou 202 fica em revisão.</p>
    {fields.map(f=><div key={f.path}><code>{f.path}</code> → <strong>{f.target}</strong> <button type="button" aria-label={'Remover '+f.target} onClick={()=>patch({responseFields:fields.filter(other=>other.path!==f.path)})}>Remover</button></div>)}
    {editable&&fields.length<16&&<ResponseMapper key={sampleKey} scalarOnly mappings={fields} editable output={String(node.data.target??'')} add={field=>{
       const parsed=ResponseFieldsSchema.safeParse([...fields,field]);
       if(!parsed.success)return parsed.error.issues[0]?.message??'Verifique a variável.';
       patch({responseFields:parsed.data});return '';
    }}/>}
   </fieldset>}
  </section>
  <details>
   <summary>Limites e tentativas</summary>
   <label>Tempo limite da consulta (ms)<input disabled={!editable} type="number" min={100} max={30000} value={String(node.data.timeoutMs??'')} onChange={event=>patch({timeoutMs:Number(event.target.value)})}/></label>
   <label>Tamanho máximo da resposta (bytes)<input disabled={!editable} type="number" min={1024} max={32768} value={String(node.data.maxResponseBytes??'')} onChange={event=>patch({maxResponseBytes:Number(event.target.value)})}/></label>
   <label>Novas tentativas de consulta<select disabled={!editable||writing} value={String(node.data.retryAttempts??0)} onChange={event=>patch({retryAttempts:Number(event.target.value)})}>{[0,1,2].map(value=><option key={value}>{value}</option>)}</select></label>
  </details>
 </div>;
}
