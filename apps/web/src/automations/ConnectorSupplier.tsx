import {useState,type ReactNode} from 'react';
import {DataJsonSchema,InputCaptureTypeSchema,parseInputCapture,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {draftIssue,draftOptionFields,readBlockDraft,type DraftOptions} from './block-draft.js';
import {planConnector,type ConnectorPlan} from './connector-contract.js';
import {supplierExample,supplierExampleIssue,supplierRule,type SupplierCase} from './connector-supplier.js';

type SupplierRule=NonNullable<ReturnType<typeof supplierRule>>;
type DraftProps={node:FlowNode;graph:FlowGraph;editable:boolean;save:(graph:FlowGraph)=>void};

function ExtraParameter({rule,node,graph,editable,save}:DraftProps&{rule:SupplierRule}){
  const [value,change]=useState('');
  const [rowId]=useState(()=>crypto.randomUUID());
  const draft=readBlockDraft(node.data);
  const [key,label]=rule.parameter;
  const inputs=draft?.groups.inputs??[];
  if(!editable||!draft||inputs.length>=20||inputs.some(r=>r.values.key?.toLowerCase()===key.toLowerCase()))return null;
  const values={key,value:value.trim()};
  const groups={...draft.groups,inputs:[...inputs,{id:rowId,values}]};
  const data={...node.data,blockDraftV1:{...draft,groups}};
  const revised=values.value?planConnector(data):null;
  const valid=!!revised&&!revised.errors.length;
  function add(){
    if(!editable||!valid)return;
    save({...graph,nodes:graph.nodes.map(n=>n.id===node.id?{...n,data}:n)});
  }
  return <details>
    <summary>Parâmetro opcional · {label}</summary>
    <p>Use apenas se o adaptador aceitar <code>extra.{key}</code>. A autorização depende da verificação do serviço.</p>
    <label>{label}
      <input value={value} autoComplete="off" maxLength={500} onChange={e=>change(e.target.value)}/>
    </label>
    {value&&<>
      {!valid&&<small role="status">Informe um valor ou variável sem endereços ou credenciais.</small>}
      <button type="button" disabled={!valid} onClick={add}>Incluir nos campos adicionais</button>
    </>}
  </details>;
}

type ExampleFields=(scenario:SupplierCase,initialExample:string,validate:(body:Record<string,unknown>)=>string)=>ReactNode;
export function SupplierTrial(props:DraftProps&{rule:SupplierRule;plan:ConnectorPlan;fields:ExampleFields}){
  const [scenario,choose]=useState<SupplierCase>('manual');
  const {rule,plan,fields}=props;
  const write=rule.shape==='receipt';
  return <>
    <ExtraParameter {...props}/>
    <label>Cenário do adaptador
      <select value={scenario} onChange={event=>choose(event.target.value as SupplierCase)}>
        <option value="manual">Digitar meu exemplo</option>
        <option value="success">{write?'Recibo de exemplo':'Consulta com resultado'}</option>
        {rule.shape==='list'&&<option value="empty">Sem resultados</option>}
        <option value="failure">{rule.failure}</option>
        <option value="pending">Sem confirmação</option>
      </select>
    </label>
    <small>Simulação local. Trocar o cenário substitui o exemplo. Confira os campos com o responsável pelo adaptador.</small>
    {scenario==='pending'?<p role="status">Resultado incerto. A operação precisa de conferência, sem reenvio.</p>
      :scenario==='failure'?<p role="status">HTTP {rule.status} · Falha simulada. {rule.failure}. Nenhum campo de sucesso disponível.</p>
      :<>
        {write&&scenario==='success'&&<p>O exemplo mostra o formato do recibo. A confirmação e a prevenção de duplicidade exigem validação no serviço.</p>}
        {fields(scenario,supplierExample(plan,rule,scenario),body=>supplierExampleIssue(plan,rule,scenario,body))}
      </>}
  </>;
}

export function StoreMenuPreview({node}:{node:FlowNode}){
  if(!DataJsonSchema.safeParse(node.data).success)return null;
  const draft=readBlockDraft(node.data);
  const options=node.data.draftOptionsV1 as DraftOptions|undefined;
  if(!draft||!options||!['JRC-038','JRC-041','JRC-043'].includes(draft.id))return null;
  const fields=draftOptionFields(draft.id).filter(f=>f.key!=='details'&&options.values[f.key]);
  return fields.length?<section aria-label="Prévia dos textos da loja">
    <strong>Prévia dos textos da loja</strong>
    <dl>{fields.map(({key,label})=><div key={key}><dt>{label}</dt><dd>{options.values[key]}</dd></div>)}</dl>
  </section>:null;
}

export function LeadPreview({node,capture}:{node:FlowNode;capture:FlowNode['data']|undefined}){
  const [raw,change]=useState('');
  const [attempt,selectAttempt]=useState(1);
  const draft=readBlockDraft(node.data);
  const format=InputCaptureTypeSchema.safeParse(draft?.values.format);
  if(draft?.id!=='JRC-062'||!format.success||!draft.values.variable)return null;
  const options=node.data.draftOptionsV1 as DraftOptions|undefined;
  const max=Number(capture?.maxAttempts??options?.values.attempts??3);
  if(!Number.isInteger(max)||max<1||max>100)return null;
  const current=Math.min(attempt,max);
  const error=String(capture?.errorMessage??options?.values.error??'Resposta inválida. Confira o formato e tente novamente.');
  const issue=draftIssue({key:'sample',kind:'long',label:'Resposta'},raw);
  const result=parseInputCapture(format.data,raw);
  return <>
    <label>Resposta fictícia do contato
      <input value={raw} maxLength={4096} autoComplete="off" onChange={event=>change(event.target.value)}/>
    </label>
    {max>1&&<label>Tentativa simulada
      <select value={current} onChange={event=>selectAttempt(Number(event.target.value))}>
        {Array.from({length:max},(_,i)=><option key={i} value={i+1}>{i+1} de {max}</option>)}
      </select>
    </label>}
    <small>Use apenas dados fictícios. A prévia verifica o formato no Flow e não cadastra o contato.</small>
    {max>1&&/[{}]/.test(error)&&<p>O Flow usa a mensagem de erro como texto literal, sem substituir variáveis.</p>}
    {raw&&(issue?<p role="status">{issue}</p>:result.valid?
      <dl aria-live="polite">
        <div><dt>{draft.values.variable}</dt><dd>{result.value}</dd></div>
        {draft.values.remote&&<div><dt>Campo externo</dt><dd>{draft.values.remote}</dd></div>}
      </dl>:<p role="status">{current===max?'Resposta inválida na última tentativa. O fluxo segue para Falha.':error}</p>)}
  </>;
}
