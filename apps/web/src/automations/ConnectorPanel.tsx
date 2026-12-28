import {useMemo,useState} from 'react';
import {DataFieldPathSchema,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {readExample,ResponseMapper,type Mapping} from './ResponseMapper.js';
import {readBlockDraft} from './block-draft.js';
import {available,type CatalogBlock} from './block-library.js';
import {planConnector,connectorIntentPort,type ConnectorPlan} from './connector-contract.js';
import {prepareConnectorHttp} from './connector-http.js';
import {planLocalDraft} from './local-draft-activation.js';
import './connector-panel.css';

type Props={node:FlowNode;graph:FlowGraph;catalog:readonly CatalogBlock[];editable:boolean;save:(next:FlowGraph)=>void};
type Sample={error:string}|{values:[string,string][]};
export function inspectSample(raw:string,fields:ConnectorPlan['mappings'],intentData?:FlowNode['data']):Sample{
 const result=readExample(raw);
 if('error' in result)return result;
 return inspectObject(result.body,fields,intentData);
}
function inspectObject(body:Record<string,unknown>,fields:ConnectorPlan['mappings'],intentData?:FlowNode['data']):Sample{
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
  values.push([target,typeof v==='string'?v:JSON.stringify(v)]);
 }
 return {values};
}

function ResponsePreview({plan,node,graph,editable,save}:Omit<Props,'catalog'>&{plan:ConnectorPlan}){
 function add({path,target}:Mapping){
  const draft=readBlockDraft(node.data);
  if(!editable||!draft)return 'Confira a permissão de edição.';
  const old=draft.groups.outputs??[];
  if(old.length>=20)return 'Limite de 20 mapeamentos. Remova um campo para continuar.';
  const outputs=[...old,{id:crypto.randomUUID(),values:{path,target}}];
  const data={...node.data,blockDraftV1:{...draft,groups:{...draft.groups,outputs}}};
  const updated=planConnector(data);
  if(!updated||updated.errors.length)return updated?.errors[0]??'Confira o caminho e o nome da variável.';
  save({...graph,nodes:graph.nodes.map(n=>n.id===node.id?{...n,data}:n)});
  return '';
 }
 function preview(body:Record<string,unknown>){
  const result=inspectObject(body,plan.mappings,plan.id==='JRC-003'?node.data:undefined);
  return <div aria-live="polite">{'error' in result?<p>{result.error}</p>:<>
   <p>Exemplo válido para os campos mapeados.</p>
   <dl>{result.values.map(([name,value],i)=><div key={i}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  </>}</div>;
 }
 return <>
  <details><summary>Dados da requisição</summary><pre>{JSON.stringify(plan.body,null,2)}</pre></details>
  <p>O retorno completo ficará em <code>{plan.target}</code>. Use dados fictícios. Só os nomes dos campos e das variáveis ficam no rascunho.</p>
  <ResponseMapper output={plan.target} mappings={plan.mappings} editable={editable}
   intent={plan.id==='JRC-003'} add={add} preview={preview}/>
 </>;
}
const info={
 read:'Consulta via n8n. Após converter, selecione a credencial da empresa, informe o endereço autorizado e revise as saídas.',
 write:'Esta ação pode alterar um serviço ou gerar custo. Você pode simular o retorno. A execução depende de proteção contra duplicidade no destino.',
 local:'Conversão local no Flow. Confira o comportamento antes de confirmar.',
 deferred:'Integração reservada. Mantenha este bloco como rascunho até validar o destino e o retorno.'
};
function Review({node,graph,catalog,editable,save}:Props){
 const plan=useMemo(()=>planConnector(node.data),[node.data]);
 const conversion=useMemo(()=>{
  if(!plan)return null;
  if(plan.mode==='local')return planLocalDraft(graph,node.id);
  return plan.mode==='read'&&!plan.errors.length?prepareConnectorHttp(graph,node.id,plan):null;
 },[graph,node.id,plan]);
 const [reviewed,setReviewed]=useState<FlowGraph|null>(null);
 if(!plan&&(node.data.studioOptionsV1||node.data.draftOptionsV1))return <p>As opções adicionais estão salvas no desenho. A conversão exige revisar e retirar as opções ainda sem execução.</p>;
 if(!plan)return <p>Revise o formato do rascunho antes de continuar.</p>;
 const next=conversion?.next;
 const allowed=next?.nodes.every(n=>graph.nodes.some(old=>old.id===n.id&&old.type===n.type)||
  catalog.some(c=>c.type===n.type&&available(c)));
 const notes=[...new Set([...(plan.mode==='local'&&conversion?[]:plan.errors),...conversion?.warnings??[]])];
 const local=plan.mode==='local';
 return <>
  <p>{info[plan.mode]}</p>
  {conversion&&'label' in conversion&&<strong>{String(conversion.label)}</strong>}
  {!local&&plan.mode!=='deferred'&&<code>{plan.operation}</code>}
  {!!notes.length&&<ul>{notes.map(note=><li key={note}>{note}</li>)}</ul>}
  {!plan.errors.length&&(plan.mode==='read'||plan.mode==='write')&&
    <ResponsePreview key={node.id+plan.operation} node={node} plan={plan} graph={graph} editable={editable} save={save}/>}
  {next&&!allowed&&<p>O catálogo desta empresa ainda não permite todos os blocos necessários.</p>}
  {editable&&next&&allowed&&(reviewed===next?<div className="connector-confirm">
   <p>O rascunho será substituído por {next.nodes.length-graph.nodes.length+1} bloco(s) editáveis. Use Desfazer para recuperar o original. Esta ação não publica o fluxo.</p>
   <button type="button" onClick={()=>save(next)}>Confirmar conversão</button>
   <button type="button" onClick={()=>setReviewed(null)}>Cancelar conversão</button>
  </div>:<button type="button" onClick={()=>setReviewed(next)}>{local?'Preparar blocos locais':'Preparar consulta HTTP'}</button>)}
 </>;
}
export function ConnectorPanel(props:Props){
 const [open,setOpen]=useState(false);
 return <details className="connector-panel" open={open}>
  <summary onClick={e=>{e.preventDefault();setOpen(!open)}}>Revisar integração</summary>
  {open&&<Review {...props}/>}
 </details>;
}
