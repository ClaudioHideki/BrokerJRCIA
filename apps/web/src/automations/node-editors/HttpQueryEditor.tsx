import {ResponseMapper} from '../ResponseMapper.js';
import {ResponseFieldsSchema} from '@jrc/contracts';
import {useEffect,useRef,useState} from 'react';
import {HttpQueryNodeConfigSchema,type FlowNode,type HttpCredentialCatalogPage} from '@jrc/contracts';
import {HttpPayloadEditor} from './HttpPayloadEditor.js';
import type {ApiClient} from '../../api/client.js';
import {getHttpCredentialCatalogPage} from '../api.js';
import {JadeStepEditor} from './JadeStepEditor.js';

type Credential=HttpCredentialCatalogPage['data'][number];
type HttpProps={node:FlowNode;editable:boolean;client:ApiClient;organizationId:string;rootAutomationId:string;onChange:(data:Record<string,unknown>)=>void};
export function HttpQueryEditor(props:HttpProps){
 return Object.hasOwn(props.node.data,'jadeConfigVersion')?<JadeStepEditor {...props}/>:<ExternalQueryEditor {...props}/>;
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
 const patch=(values:Record<string,unknown>)=>onChange({...node.data,...values});
 if(!modern)return <div><p>Este bloco conserva uma configuração histórica. Converta explicitamente para uma consulta GET delimitada e selecione novamente a credencial antes de publicar.</p><button type="button" disabled={!editable} onClick={()=>onChange({httpConfigVersion:1,method:'GET',url:String(node.data.url??''),credentialId:'',queryParameters:{},target:String(node.data.target??'http.result'),timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0})}>Configurar consulta HTTPS</button></div>;
 const selected=rows.find(row=>row.id===node.data.credentialId),parameters=node.data.queryParameters&&typeof node.data.queryParameters==='object'&&!Array.isArray(node.data.queryParameters)?Object.entries(node.data.queryParameters as Record<string,unknown>):[];
 let policyMessage='';
 if(selected&&selected.revision!==node.data.credentialRevision)policyMessage='A credencial está desatualizada. Selecione o nome novamente para usar a revisão atual.';
 else if(selected&&!selected.allowedOrigins.length)policyMessage='Defina os destinos HTTPS permitidos para esta credencial em Credenciais e atualize este catálogo.';
 else if(selected)try{if(!selected.allowedOrigins.includes(new URL(String(node.data.url)).origin))policyMessage='Este destino não está permitido. Escolha um endereço permitido ou peça ao administrador para atualizar a política em Credenciais.';}catch{policyMessage='Informe um endereço HTTPS fixo, sem query, fragmento, token ou template.';}
 else if(node.data.credentialId&&!loading&&!error)policyMessage='A credencial selecionada não está disponível. Atualize o catálogo e escolha uma credencial ativa desta empresa.';
 const parsed=HttpQueryNodeConfigSchema.safeParse(node.data),validation=parsed.success?'':parsed.error.issues[0]?.message??'';
 const warning=error||localError||policyMessage||(!loading&&validation?'Revise os campos da consulta: '+validation:'');
 const replaceParameters=(values:Array<[string,unknown]>)=>patch({queryParameters:Object.fromEntries(values)});
 const writing=node.data.httpConfigVersion===2;
 const parsedFields=ResponseFieldsSchema.safeParse(node.data.responseFields);
 const fields=parsedFields.success?parsedFields.data:[];
 function responseMode(mode:string){
   if(mode==='selected'){patch({responseMode:mode,responseFields:[]});return}
   if(fields.length&&!window.confirm('Remover o mapeamento dos campos da resposta?'))return;
   const data={...node.data};delete data.responseFields;onChange({...data,responseMode:mode});
 }
 const headers=(node.data.headers??{}) as Record<string,string>;
 const header=(name:string,value:string)=>{const next={...headers};if(value)next[name]=value;else delete next[name];patch({headers:next});};
 return <div><h4>API v2</h4><p>Use um endereço HTTPS autorizado. Configure a autenticação em Credenciais.</p>
  <label>Método HTTP<select disabled={!editable} value={String(node.data.method)} onChange={e=>{
    const method=e.target.value;
    if(method==='GET'){
     if(writing&&!window.confirm('Voltar a GET remove o corpo JSON e os cabeçalhos adicionais. Continuar?'))return;
     const next={...node.data};delete next.bodyJson;delete next.headers;delete next.requestProfile;delete next.forwardService;delete next.contextVariable;onChange({...next,httpConfigVersion:1,method});
    }else patch({httpConfigVersion:2,method,headers,bodyJson:node.data.bodyJson??'{}',retryAttempts:0});
  }}>{['GET','POST','PUT','PATCH'].map(method=><option key={method}>{method}</option>)}</select></label>
  {writing&&<fieldset disabled={!editable}><legend>Requisição JSON</legend>
  {node.data.method==='POST'&&<button type="button" onClick={()=>{
   if(node.data.bodyJson&&node.data.bodyJson!=='{}'&&!window.confirm('Substituir o corpo pelo modelo de encaminhamento?'))return;
   patch({requestProfile:'FORWARD_CONTACT',bodyJson:JSON.stringify({destination:'{{destino}}',contact:'{{contact}}'}),retryAttempts:0});
  }}>Usar destino e contato</button>}
  <p>Content-Type e Accept usam application/json. Use variáveis nos valores, como {"{{message}}"}. Não inclua senhas ou tokens.</p>
  <label>Accept-Language<input maxLength={35} value={headers['accept-language']??''} onChange={e=>header('accept-language',e.target.value)} placeholder="pt-BR"/></label>
  <label>X-Request-ID<input maxLength={128} value={headers['x-request-id']??''} onChange={e=>header('x-request-id',e.target.value)}/></label>
  {node.data.requestProfile==='N8N_AGENT_HML'
    ? <p role="status">Ensaio de agente n8n. Use a URL de teste e a credencial exclusiva do laboratório. O Broker confere a conversa e a caixa antes de enviar e ao receber a resposta.</p>
    : node.data.requestProfile!=null&&<p>Perfil de consulta via POST · {String(node.data.requestProfile)}. {node.data.requestProfile==='FORWARD_CONTACT'?'Informe o destino e o contato. Em caso de entrega incerta, confira o recibo antes de repetir.':node.data.requestProfile==='DOCUMENT'?'Revise CPF e defina usuario e TenantId por empresa antes de usar. Não informe segredos no corpo.':'O código do cliente deve ser numérico. Informe o telefone nacional como texto e a OS somente na consulta por ordem.'}</p>}
  <HttpPayloadEditor key={key} body={String(node.data.bodyJson??'')} editable={editable} onChange={bodyJson=>patch({bodyJson})}/>
  <p>Sem repetição automática. Se o retorno for incerto, confira a execução antes de tentar de novo.</p></fieldset>}
  <label>Credencial da consulta<select disabled={!editable||loading||!rows.length} value={String(node.data.credentialId??'')} onChange={event=>{const row=rows.find(value=>value.id===event.target.value);if(row)patch({credentialId:row.id,credentialRevision:row.revision});else{const next:Record<string,unknown>={...node.data,credentialId:''};delete next.credentialRevision;onChange(next);}}}><option value="">Selecione pelo nome</option>{rows.map(row=><option key={row.id} value={row.id}>{row.name} · {row.type}</option>)}</select></label>
  <button type="button" disabled={!editable||loading} onClick={()=>void load()}>Atualizar credenciais</button>{cursor&&<button type="button" disabled={!editable||loading} onClick={()=>void load(cursor)}>Carregar mais credenciais</button>}
  {!loading&&!rows.length&&!error&&<p>Nenhuma credencial HTTP ativa. Cadastre uma credencial e seus destinos permitidos em Credenciais.</p>}
  {selected&&<p>Destinos permitidos: {selected.allowedOrigins.join(', ')||'configure em Credenciais'}</p>}
  {warning&&<p role="alert">{warning}</p>}
  <label>Endereço HTTPS da consulta<input disabled={!editable} maxLength={2048} value={String(node.data.url??'')} onChange={event=>patch({url:event.target.value})} placeholder="https://api.empresa.com/clientes"/></label>
  <label>Conteúdo da resposta em caso de sucesso<select disabled={!editable} value={String(node.data.responseMode??'full')} onChange={e=>responseMode(e.target.value)}><option value="full">Status, cabeçalhos e corpo</option><option value="body">Somente o corpo</option><option value="selected">Escolher campos do JSON</option></select></label>
  {node.data.responseMode==='selected'&&<fieldset className="flow-http-fields" disabled={!editable}>
   <legend>Campos da resposta</legend>
   <p>Escolha até 16 valores simples. O Flow guarda apenas os campos escolhidos e o código HTTP. Uma escrita com resposta incompleta ou 202 fica em revisão para evitar repetição.</p>
   {fields.map(f=><div key={f.path}><code>{f.path}</code> → <strong>{f.target}</strong> <button type="button" aria-label={'Remover '+f.target} onClick={()=>patch({responseFields:fields.filter(other=>other.path!==f.path)})}>Remover</button></div>)}
   {editable&&fields.length<16&&<ResponseMapper key={key} scalarOnly mappings={fields} editable output={String(node.data.target??'')} add={field=>{
      const parsed=ResponseFieldsSchema.safeParse([...fields,field]);
      if(!parsed.success)return parsed.error.issues[0]?.message??'Verifique a variável.';
      patch({responseFields:parsed.data});return '';
   }}/>}
  </fieldset>}
  <label>{node.data.responseMode==='selected'?'Guardar código HTTP na variável':'Guardar resposta na variável'}<input disabled={!editable} value={String(node.data.target??'')} onChange={event=>patch({target:event.target.value})}/></label>
  <h4>Parâmetros de consulta</h4>{parameters.map(([name,value],index)=><div key={index}><label>Nome do parâmetro {index+1}<input disabled={!editable} maxLength={64} value={name} onChange={event=>{const next=event.target.value;if(parameters.some(([other],i)=>i!==index&&other===next)){setLocalError('Use nomes diferentes para os parâmetros.');return;}setLocalError('');replaceParameters(parameters.map((entry,i)=>i===index?[next,entry[1]]:entry));}}/></label><label>Valor do parâmetro {index+1}<input disabled={!editable} maxLength={2048} value={String(value??'')} onChange={event=>replaceParameters(parameters.map((entry,i)=>i===index?[entry[0],event.target.value]:entry))}/></label><button type="button" disabled={!editable} onClick={()=>replaceParameters(parameters.filter((_entry,i)=>i!==index))}>Remover parâmetro {index+1}</button></div>)}
  <button type="button" disabled={!editable||loading||parameters.length>=20} onClick={()=>{let index=1;while(parameters.some(([name])=>name==='parametro'+index))index++;replaceParameters([...parameters,['parametro'+index,'']]);}}>Adicionar parâmetro de consulta</button>
  <label>Tempo limite da consulta (ms)<input disabled={!editable} type="number" min={100} max={30000} value={String(node.data.timeoutMs??'')} onChange={event=>patch({timeoutMs:Number(event.target.value)})}/></label>
  <label>Tamanho máximo da resposta (bytes)<input disabled={!editable} type="number" min={1024} max={32768} value={String(node.data.maxResponseBytes??'')} onChange={event=>patch({maxResponseBytes:Number(event.target.value)})}/></label>
  <label>Novas tentativas de consulta<select disabled={!editable||writing} value={String(node.data.retryAttempts??0)} onChange={event=>patch({retryAttempts:Number(event.target.value)})}>{[0,1,2].map(value=><option key={value}>{value}</option>)}</select></label>
 </div>;
}
