import {useMemo,useState,type ReactNode} from 'react';
import {DataFieldPathSchema,DataJsonSchema,ResponseFieldsSchema,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {readExample,ResponseMapper,type Mapping} from './ResponseMapper.js';
import {readBlockDraft} from './block-draft.js';
import {available,type CatalogBlock} from './block-library.js';
import {planConnector,connectorIntentPort,type ConnectorPlan} from './connector-contract.js';
import {prepareConnectorHttp} from './connector-http.js';
import {planLocalDraft} from './local-draft-activation.js';
import {LeadPreview,StoreMenuPreview,SupplierTrial} from './ConnectorSupplier.js';
import {supplierRule} from './connector-supplier.js';
import './connector-panel.css';

type Props={node:FlowNode;graph:FlowGraph;catalog:readonly CatalogBlock[];editable:boolean;save:(next:FlowGraph)=>void};
type Sample={error:string}|{values:[string,string][]};
export function inspectSample(raw:string,fields:ConnectorPlan['mappings'],intentData?:FlowNode['data']):Sample{
 const result=readExample(raw);
 if('error' in result)return result;
 return inspectObject(result.body,fields,intentData);
}
function inspectObject(body:Record<string,unknown>,fields:ConnectorPlan['mappings'],intentData?:FlowNode['data'],scalarOnly=false):Sample{
 const values:[string,string][]=[];
 if(intentData){
  const key=(body as Record<string,unknown>).intent;
  if(typeof key!=='string'||!connectorIntentPort(intentData,key))return {error:'Use uma opção da lista no campo intent.'};
  values.push(['Saída','Opção '+key.slice(7)]);
 }
 for(const {path,target} of fields){
  if(!DataFieldPathSchema.safeParse(path).success)return {error:'Caminho inválido.'};
  let v:unknown=body;
  for(const part of path.split('.')){
   if(!v||typeof v!=='object'||Array.isArray(v)||!Object.hasOwn(v,part))return {error:'Campo ausente no exemplo — '+path};
   v=(v as Record<string,unknown>)[part];
  }
  if(scalarOnly&&v!==null&&typeof v==='object')return {error:'Escolha um valor simples para '+path+'.'};
  values.push([target,typeof v==='string'?v:JSON.stringify(v)]);
 }
 return {values};
}

function ResponsePreview({plan,node,graph,editable,save,selected,children}:Omit<Props,'catalog'>&{plan:ConnectorPlan;selected:boolean;children?:ReactNode}){
 const rule=supplierRule(plan);
 function add({path,target}:Mapping){
  const draft=readBlockDraft(node.data);
  if(!editable||!draft)return 'Confira a permissão de edição.';
  const old=draft.groups.outputs??[];
  if(old.length>=20)return 'Limite de 20 mapeamentos. Remova um campo para continuar.';
  if(selected&&!ResponseFieldsSchema.safeParse([...plan.mappings,{path,target}]).success)
   return 'Use até 16 campos distintos e sem nome reservado.';
  const outputs=[...old,{id:crypto.randomUUID(),values:{path,target}}];
  const data={...node.data,blockDraftV1:{...draft,groups:{...draft.groups,outputs}}};
  const updated=planConnector(data);
  if(!updated||updated.errors.length)return updated?.errors[0]??'Confira o caminho e o nome da variável.';
  save({...graph,nodes:graph.nodes.map(n=>n.id===node.id?{...n,data}:n)});
  return '';
 }
 function preview(body:Record<string,unknown>){
  const result=inspectObject(body,plan.mappings,plan.id==='JRC-003'?node.data:undefined,selected);
  return <div aria-live="polite">{'error' in result?<p>{result.error}</p>:<>
   <p>Exemplo válido para os campos mapeados.</p>
   <dl>{result.values.map(([name,value],i)=><div key={i}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
   {children}
  </>}</div>;
 }
 return <>
  <details><summary>Dados da requisição</summary><pre>{JSON.stringify(plan.body,null,2)}</pre></details>
  <p>{selected?<>O código HTTP ficará em <code>{plan.target}</code>. Escolha de 1 a 16 campos simples. O Flow descarta o resto da resposta.</>
   :plan.mode==='write'&&rule?<>O destino previsto é <code>{plan.target}</code>. A ação permanece em simulação.</>
   :<>O retorno completo ficará em <code>{plan.target}</code>.</>} Use dados fictícios. Só os nomes dos campos e das variáveis do exemplo ficam no rascunho.</p>
  {rule?<SupplierTrial rule={rule} plan={plan} node={node} graph={graph} editable={editable} save={save}
   fields={(key,initialExample,validateExample)=><ResponseMapper key={key} initialExample={initialExample}
    validateExample={validateExample} scalarOnly={selected} output={plan.target} mappings={plan.mappings}
    editable={editable} add={add} preview={preview}/>}/>
   :<ResponseMapper output={plan.target} mappings={plan.mappings} editable={editable}
    intent={plan.id==='JRC-003'} add={add} preview={preview}/>}
 </>;
}
const info={
 read:'Consulta via n8n. Após converter, selecione a credencial da empresa, informe o endereço autorizado e revise as saídas.',
 write:'Esta ação pode alterar um serviço ou gerar custo. Você pode simular o retorno. A execução depende de proteção contra duplicidade no destino.',
 local:'Conversão local no Flow. Confira o comportamento antes de confirmar.',
 deferred:'Integração reservada. Mantenha este bloco como rascunho até validar o destino e o retorno.'
};
function ConversionControls({graph,next,save,local,unique}:Pick<Props,'graph'|'save'>&{next:FlowGraph;local:boolean;unique:boolean}){
 const [accepted,accept]=useState<FlowGraph|null>(null);
 const [reviewed,setReviewed]=useState<FlowGraph|null>(null);
 return <>
  {unique&&<label>
   <input type="checkbox" checked={accepted===next} onChange={event=>{accept(event.target.checked?next:null);setReviewed(null)}}/>
   Confirmo que o adaptador verifica a filial e autoriza um único solicitante antes de retornar sucesso.
  </label>}
  {(!unique||accepted===next)&&(reviewed===next?<div className="connector-confirm">
   <p>O rascunho será substituído por {next.nodes.length-graph.nodes.length+1} bloco(s) editáveis. Use Desfazer para recuperar o original. Esta ação não publica o fluxo.</p>
   <button type="button" onClick={()=>save(next)}>Confirmar conversão</button>
   <button type="button" onClick={()=>setReviewed(null)}>Cancelar conversão</button>
  </div>:<button type="button" onClick={()=>setReviewed(next)}>{local?'Preparar blocos locais':'Preparar consulta HTTP'}</button>)}
 </>;
}
function Review({node,graph,catalog,editable,save}:Props){
 const plan=useMemo(()=>planConnector(node.data),[node.data]);
 const [selection,select]=useState(false);
 const [deadline,changeDeadline]=useState('15000');
 const offered=!!plan&&plan.mode==='read'&&!!supplierRule(plan)&&editable;
 const selected=offered&&selection;
 const conversion=useMemo(()=>{
  if(plan?.mode==='local'||(!plan&&node.data.draftOptionsV1&&!node.data.studioOptionsV1&&DataJsonSchema.safeParse(node.data).success))
   return planLocalDraft(graph,node.id);
  if(!plan)return null;
  return plan.mode==='read'&&!plan.errors.length?prepareConnectorHttp(graph,node.id,plan,
    selected?{responseMode:'selected',timeoutMs:Number(deadline)}:undefined):null;
 },[graph,node.id,node.data,plan,selected,deadline]);
 if(!plan&&!conversion&&(node.data.studioOptionsV1||node.data.draftOptionsV1))return <>
  <StoreMenuPreview node={node}/>
  <p>As opções adicionais estão salvas no desenho. A conversão exige revisar e retirar as opções ainda sem execução.</p>
 </>;
 if(!plan&&!conversion)return <p>Revise o formato do rascunho antes de continuar.</p>;
 const next=conversion?.next;
 const allowed=next?.nodes.every(n=>graph.nodes.some(old=>old.id===n.id&&old.type===n.type)||
  catalog.some(c=>c.type===n.type&&available(c)));
 const local=!plan||plan.mode==='local';
 const unique=!!plan&&supplierRule(plan)?.shape==='unique';
 const controls=editable&&next&&allowed?<ConversionControls graph={graph} next={next} save={save} local={local} unique={unique}/>:null;
 const notes=[...new Set([...(local&&conversion?[]:plan?.errors??[]),...conversion?.warnings??[]])];
 return <>
  {unique?<p>O adaptador deve normalizar o retorno e confirmar um único solicitante autorizado na filial.
   Use erro 4xx sem dados pessoais para ausência, ambiguidade ou acesso negado. O mapeamento HTTP não verifica identidade.
   Antes de converter, confira um exemplo com <code>count</code> igual a 1, <code>data.status</code> verdadeiro e <code>data.reference</code> preenchido.
  </p>:<p>{info[plan?.mode??'local']}</p>}
  {conversion&&'label' in conversion&&<strong>{String(conversion.label)}</strong>}
  {local&&<LeadPreview node={node} capture={next?.nodes.find(n=>n.id===node.id&&n.type==='input')?.data}/>}
  {plan&&!local&&plan.mode!=='deferred'&&<code>{plan.operation}</code>}
  {offered&&<>
   <label>Retorno da consulta
    <select value={selected?'selected':'body'} onChange={e=>select(e.target.value==='selected')}>
     <option value="body">Objeto JSON completo</option>
     <option value="selected">Somente campos selecionados · API v2</option>
    </select>
   </label>
   {selected&&<label>Tempo limite da consulta (ms)
    <input type="number" min={100} max={30000} value={deadline} onChange={e=>changeDeadline(e.target.value)}/>
   </label>}
   <small>O modo de retorno e o tempo limite são temporários. Confirme a conversão para aplicá-los.</small>
  </>}
  {!!notes.length&&<ul>{notes.map(note=><li key={note}>{note}</li>)}</ul>}
  {plan&&!plan.errors.length&&(plan.mode==='read'||plan.mode==='write')&&
    <ResponsePreview key={node.id+plan.operation} node={node} plan={plan} graph={graph} editable={editable} save={save} selected={selected}>
     {unique&&controls}
    </ResponsePreview>}
  {next&&!allowed&&<p>O catálogo desta empresa ainda não permite todos os blocos necessários.</p>}
  {!unique&&controls}
 </>;
}
export function ConnectorPanel(props:Props){
 const [open,setOpen]=useState(false);
 return <details className="connector-panel" open={open}>
  <summary onClick={e=>{e.preventDefault();setOpen(!open)}}>Revisar integração</summary>
  {open&&<Review key={props.node.id+':'+readBlockDraft(props.node.data)?.id} {...props}/>}
 </details>;
}
