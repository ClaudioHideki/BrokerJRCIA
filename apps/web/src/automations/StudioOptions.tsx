import {useId,useState} from 'react';
import {z} from 'zod';
import {ResponseMapper} from './ResponseMapper.js';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import './studio-options.css';

const types=['message','menu','input','delay','media','ai-generate','handoff','http','variable','redirect','subflow','condition','annotation','whatsapp-flow'];
const obj=z.record(z.string(),z.unknown());
const extra=z.strictObject({variant:z.string().max(64),values:z.record(z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,62}$/),z.union([z.boolean(),z.string().max(4096)]))});
type Values=z.infer<typeof extra>['values'];
// Keep the stored graph unpublishable until the relevant engine supports the new options.
// The editor alone restores the native inputs. Previously saved graphs are left untouched.
export function encodeStudio(graph:FlowGraph):FlowGraph {
 if(!graph.nodes.some(n=>types.includes(n.type)&&n.data.studioOptionsV1))return graph;
 return {...graph,nodes:graph.nodes.map(n=>{
  if(!types.includes(n.type)||!n.data.studioOptionsV1)return n;
  const {studioOptionsV1,...base}=n.data;
  return {...n,type:'unsupported',data:{sourceType:'StudioOptions',trial:{op:'blocked'},studioV1:{kind:n.type,base,options:studioOptionsV1}}};
 })};
}
export function decodeStudio(graph:FlowGraph):FlowGraph {
 if(!graph.nodes.some(n=>n.type==='unsupported'&&n.data.sourceType==='StudioOptions'))return graph;
 return {...graph,nodes:graph.nodes.map(n=>{
  if(n.type!=='unsupported'||n.data.sourceType!=='StudioOptions')return n;
  const value=z.strictObject({kind:z.string(),base:obj,options:extra}).safeParse(n.data.studioV1);
  if(!value.success||!types.includes(value.data.kind)||value.data.kind!==value.data.options.variant)return n;
  return {...n,type:value.data.kind,data:{...value.data.base,studioOptionsV1:value.data.options}};
 })};
}
export function moveOptionFields(data:FlowNode['data'],old:string,next?:string):FlowNode['data'] {
 const original=extra.safeParse(data.studioOptionsV1);
 if(!original.success||original.data.variant!=='menu')return data;
 const values=original.data.values;
 for(const key of ['caption_','synonyms_']){
  const value=values[key+old];delete values[key+old];
  if(next&&value!==undefined)values[key+next]=value;
 }
 return {...data,studioOptionsV1:{...original.data,values}};
}
const protectedInput=/(?:bearer\s+\S+|-----BEGIN [^-]*PRIVATE KEY|(?:authorization|password|senha|access_token|api[_-]?key|secret)\s*["']?\s*[:=]\s*["']?[^\s{]|https?:\/\/[^\s/]+@)/i;
type Props={node:FlowNode;graph:FlowGraph;editable:boolean;names:readonly string[];onChange:(data:FlowNode['data'])=>void};
export function StudioOptions({node,graph,editable,names,onChange}:Props){
 const uid=useId();
 const [error,setError]=useState('');
 const {data,type}=node;
 const draft=(data.blockDraftV1 as {id?:string}|undefined)?.id;
 if(!types.includes(type)&&!draft)return null;
 const variant=draft??type;
 const previous=extra.safeParse(data.studioOptionsV1);
 if(data.studioOptionsV1!==undefined&&(!previous.success||previous.data.variant!==variant))return <p role="alert">Opções de rascunho incompatíveis. Preserve a versão original.</p>;
 const v:Values=previous.success?previous.data.values:{};
 const has=!!data.studioOptionsV1;
 const value=(key:string)=>String(v[key]??'');
 const save=(values:Values)=>{
  if(!editable)return;
  const next={...data};
  if(Object.keys(values).length){
   if(!extra.safeParse({variant,values}).success||JSON.stringify(values).length>16000){setError('Reduza o tamanho das opções deste bloco.');return}
   next.studioOptionsV1={variant,values};
  }else delete next.studioOptionsV1;
  setError('');onChange(next);
 };
 const edit=(k:string,t:string|boolean)=>{
  if(typeof t==='string'&&protectedInput.test(t)){setError('Remova senhas e chaves. Use a referência de uma credencial.');return}
  const copy={...v};
  if(t==='')delete copy[k];else copy[k]=t;
  save(copy);
 };
 const flag=(k:string,title:string,initial=false)=><label className="jrc-more-flag"><input type="checkbox" checked={(v[k]??initial)===true} onChange={e=>edit(k,e.target.checked===initial?'':e.target.checked)}/>{title}</label>;
 const line=(k:string,title:string,kind='text',maxLength=160)=><label>{title}
  {kind==='long'?<textarea value={value(k)} rows={3} maxLength={maxLength} onChange={e=>edit(k,e.target.value)}/>:
   <input type={kind==='num'?'number':'text'} min={kind==='num'?0:undefined} max={kind==='num'?maxLength:undefined}
    value={value(k)} list={kind==='var'?uid:undefined} maxLength={maxLength} onChange={e=>edit(k,e.target.value)}/>}
 </label>;
 const choice=(k:string,label:string,items:string[])=><label>{label}<select value={value(k)} onChange={e=>edit(k,e.target.value)}>
  <option value="">Sem configuração</option>{items.map(v=><option key={v}>{v}</option>)}</select></label>;
 const target=(k:string,label:string)=><label>{label}<select value={value(k)} onChange={e=>edit(k,e.target.value)}>
  <option value="">Escolher bloco</option>
  {value(k)&&!graph.nodes.some(n=>n.id===value(k))&&<option value={value(k)}>Destino removido. Escolha outro.</option>}
  {graph.nodes.filter(n=>n.id!==node.id&&n.type!=='start'&&n.type!=='annotation').map(n=><option key={n.id} value={n.id}>{n.label}</option>)}</select></label>;
 const escape=['message','menu','input','condition','variable','http','handoff','ai-generate','media','JRC-003','JRC-006','JRC-020','JRC-062','JRC-063'].includes(variant);
 const idle=['message','menu','input','JRC-003','JRC-006'].includes(variant);
 return <details className="jrc-more" data-active={has}>
  <summary>Opções avançadas {has?'· Em rascunho':''}</summary>
  <small>Ao preencher, o bloco fica em rascunho. Estas opções são salvas para revisão e impedem a publicação até que sejam removidas ou convertidas.</small>
  <fieldset disabled={!editable}>
   <datalist id={uid}>{names.map(n=><option key={n} value={n}/>)}</datalist>
   <legend>Organização e acompanhamento</legend>
   {flag('shortcut','Acesso rápido')}{flag('checkpoint','Checkpoint')}
   {line('tags','Tags separadas por vírgula','text',512)}
   {line('typing','Tempo de digitação em segundos','num',3600)}
   {line('event','Descrição do evento','long',1000)}
   {['message','menu','input','JRC-062'].includes(variant)&&<>
    <strong>Mensagem e resposta</strong>
    {flag('ai','Usar IA neste bloco')}
    {line('alternative','Mensagens alternativas, uma por linha','long',4096)}
    {flag('omit','Omitir mensagem do bot no histórico')}
    {line('answer','Variável da resposta original','var')}
    {choice('storage','Tratamento da resposta',['Padrão','Não armazenar','Criptografar','Bot'])}
    {v.storage&&<small>Configuração de desenho. Não inclua dados pessoais no rascunho.</small>}
   </>}
   {type==='message'&&<>
    {line('suggestions','Sugestões para o webchat, uma por linha','long',1500)}
    {choice('validation','Formato da resposta esperada',['Texto','Número','E-mail','Telefone','CPF','CNPJ','Data'])}
    {v.validation&&<>
     {line('invalidText','Aviso para resposta inválida','long',1000)}
     {line('retries','Novas tentativas permitidas','num',20)}
     {target('invalidTarget','Destino ao esgotar tentativas')}
    </>}
   </>}
   {type==='delay'&&<>
    <strong>Mensagens do temporizador</strong>
    {flag('ai','Usar IA neste bloco')}
    {line('initial','Mensagem inicial da espera','long',1000)}
    {line('during','Mensagem se o cliente escrever durante a espera','long',1000)}
    {line('final','Mensagem final da espera','long',1000)}
   </>}
   {type==='input'&&data.inputType==='file'&&<>
    {line('accepted','Tipos de arquivo aceitos','text',400)}
    {choice('capture','Dado do arquivo a salvar',['Nome','URL'])}
   </>}
   {type==='menu'&&<>
    <strong>Apresentação das escolhas</strong>
    {line('selected','Variável da opção escolhida','var')}
    {flag('numbers','Exibir opções numéricas',true)}
    {flag('buttons','Exibir botões de sugestão')}
    {v.buttons&&<>{line('button','Título do botão')}{flag('captions','Incluir legendas nas opções')}</>}
    {Array.isArray(data.options)&&data.options.map((o,i)=>{
     const id=String(o?.value??'');
     return /^\d{1,3}$/.test(id)?<div key={id+'-'+i} className="jrc-more-row"><b>{id} · {String(o?.label||'Sem texto')}</b>
      {line('synonyms_'+id,'Sinônimos da opção '+id,'text',500)}
      {v.buttons&&v.captions&&line('caption_'+id,'Legenda da opção '+id)}
     </div>:null;
    })}
   </>}
   {type==='handoff'&&<>
    <strong>Disponibilidade do atendimento</strong>
    {line('calendar','Calendário de atendimento','var')}
    {flag('holidays','Respeitar dias de folga')}
    {target('closed','Destino fora do expediente')}
    {flag('checkOnline','Verificar atendentes disponíveis')}
    {target('unavailable','Destino se não houver atendente')}
    {flag('showAgent','Exibir nome do atendente')}
    <strong>Contexto da transferência</strong>
    {flag('includeHistory','Incluir histórico na transferência')}
    {line('contactRef','Variável de identificação do contato','var')}
    {line('internalNote','Observação interna','long',1000)}
    <small>Use apenas referências de variáveis e dados fictícios. Nenhum histórico será enviado pelo rascunho.</small>
   </>}
   {type==='media'&&<><strong>Identificação do anexo</strong>
    {choice('kind','Formato da mídia',['Imagem','Vídeo','Áudio','Documento'])}
    {line('mediaName','Nome do arquivo')}{line('title','Título da mídia')}
    {line('alt','Texto alternativo','long',1000)}{line('reference','URL da mídia ou variável','var',1000)}
    <small>O endereço não será consultado. Para envio, use um arquivo autorizado.</small></>}
   {type==='http'&&<><strong>Retorno da integração</strong>
    {choice('api','Formato do retorno',['API','API v2'])}
    {v.api==='API'&&<>
     <small>A versão 1 usa uma estrutura de retorno definida pela integração.</small>
     {flag('useReply','Usar mensagens da resposta da API')}
    </>}
    {v.api==='API v2'&&<>
     <small>Use um exemplo fictício para desenhar o mapeamento. O exemplo não é salvo. Estas saídas ficam em revisão, sem execução.</small>
     <ResponseMapper editable={editable} output={String(data.target??'')}
      mappings={value('outputMap').split('\n').flatMap(line=>{
       const parts=line.split(/\s*(?:=>|->|=)\s*/);
       return parts.length===2?[{path:parts[0]!.trim(),target:parts[1]!.trim()}]:[];
      })}
      add={({path,target})=>{
       const current=value('outputMap');
       const updated=current+(current&&!current.endsWith('\n')?'\n':'')+path+' = '+target;
       if(updated.length>2500)return 'Limite de 2.500 caracteres nos mapeamentos.';
       edit('outputMap',updated);
       return '';
      }}/>
    </>}
    {line('processing','Mensagem durante o processamento','long',1000)}
    {flag('awaitResponse','Aguardar resposta da API')}
    {v.awaitResponse&&<>{line('waitMs','Prazo em milissegundos','num',600000)}
     <small>O prazo de referência na Ligo é de 10.000 ms. O conector do Broker mantém seus próprios limites.</small></>}
    {line('outputMap','Mapeamento das saídas, um caminho e variável por linha','long',2500)}
    <small>Use o painel HTTP para o endereço, as credenciais e o corpo da chamada.</small></>}
   {type==='redirect'&&flag('last','Ativar último checkpoint')}
   {idle&&<><strong>Ociosidade</strong>
    {flag('idle','Ligar temporizador de ociosidade')}
    {v.idle&&<>{line('idleSec','Ociosidade em segundos','num',86400)}{target('idleTarget','Destino de ociosidade')}</>}</>}
   {escape&&<><strong>Rota de fuga e escape</strong>
    {line('ignore','Rotas a ignorar, uma por linha','long',1000)}
    {flag('last','Ativar último checkpoint')}
    {!v.last&&<>{choice('exit','Ação de escape',['Mensagem','Bloco'])}
     {v.exit==='Mensagem'&&line('end','Mensagem de finalização','long',1000)}
     {v.exit==='Bloco'&&target('exitTarget','Bloco de escape')}</>}
   </>}
   {error&&<p role="alert">{error}</p>}
   {has&&<button type="button" onClick={()=>save({})}>Remover opções avançadas</button>}
  </fieldset>
 </details>;
}
