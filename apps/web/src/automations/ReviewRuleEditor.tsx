import {useId,useState} from 'react';
import {readGroupedRule,type FlowNode} from '@jrc/contracts';
import {billingHelp,literalAllowed,newStep,operations,stepError,validName,
 type Operation,type Queue,type Step} from './ReviewRuleEditorFields.js';
import './ReviewRuleEditor.css';

type Data=FlowNode['data'];
type Props={node:FlowNode;editable:boolean;onChange:(data:Data)=>void;names:string[]};
const comparisons={'==':'É igual a','!=':'É diferente de','>':'É maior que','contains':'Contém'};
type Case=[string,keyof typeof comparisons,string,string];
type Rule={kind:'program';steps:Step[]}|{kind:'branches';cases:Case[];otherwise:string};
const newCase=(port:string):Case=>['','==','',port];

export function blankReviewRule(kind:Rule['kind']):Data {
 const trial={op:'blocked'};
 return kind==='program'?{sourceType:'Script',trial,reviewProgram:{steps:[newStep('set')]}}:
  {sourceType:'Conditional',trial,reviewBranches:{cases:[newCase('regra-1')],otherwise:'senao'}};
}

// Incomplete new blocks stay blocked until the user explicitly applies a valid rule.
// Recognize only the two empty shapes. Never replace malformed imported settings.
function parse(data:Data):Rule|undefined {
 if(data.reviewProgram===undefined&&data.reviewBranches===undefined)return;
 if(data.reviewFixture!==undefined||data.n8nReview!==undefined||data.blockDraftV1!==undefined||data.voiceV1!==undefined)return;
 const rule=readGroupedRule(data);
 if(rule?.op==='review')return {kind:'program',steps:rule.program.steps};
 if(rule?.op==='branches'){
  const ports=[rule.otherwise,...rule.cases.map(row=>row[3])];
  if(ports.every(id=>/^[A-Za-z][A-Za-z0-9_-]{0,49}$/.test(id)))return {kind:'branches',cases:rule.cases,otherwise:rule.otherwise};
  return;
 }
 if(data.sourceType==='Script'&&JSON.stringify(data.reviewProgram)===JSON.stringify(blankReviewRule('program').reviewProgram)&&
   readGroupedRule({...data,reviewProgram:{steps:[['set','x','']]}})?.op==='review')return {kind:'program',steps:[newStep('set')]};
 const b=data.reviewBranches as {cases?:unknown;otherwise?:unknown}|undefined|null;
 if(data.sourceType==='Conditional'&&b?.otherwise==='senao'&&Object.keys(b).length===2&&
   JSON.stringify(b.cases)===JSON.stringify([newCase('regra-1')])&&
   readGroupedRule({...data,reviewBranches:{cases:[['x','==','1','regra-1']],otherwise:'senao'}})?.op==='branches')
  return {kind:'branches',cases:[newCase('regra-1')],otherwise:'senao'};
 return;
}

export function reviewPorts(data:Data):string[] {
 const rule=parse(data);
 if(!rule)return [];
 return rule.kind==='program'?['next']:[...new Set([...rule.cases.map(row=>row[3]),rule.otherwise])];
}
export function reviewPortLabel(data:Data,port:string):string {
 const rule=parse(data);
 if(rule?.kind==='program'&&port==='next')return 'Próximo';
 if(rule?.kind!=='branches')return port;
 const matching=rule.cases.flatMap((item,i)=>item[3]===port?[i+1]:[]);
 const label=matching.length===1?'Condição '+matching[0]:matching.length?'Condições '+matching.join(' e '):'';
 if(port===rule.otherwise)return label?label+' e caso contrário':'Caso contrário';
 return label||port;
}

function ordered<T>(list:T[],at:number,move:'up'|'down'|'remove'){
 const copy=list.slice(),[row]=copy.splice(at,1);
 if(move!=='remove')copy.splice(at+(move==='up'?-1:1),0,row!);
 return copy;
}
const replace=<T,>(list:T[],at:number,value:T)=>list.map((item,i)=>i===at?value:item);
function Tools({kind,index,count,update}:{kind:string;index:number;count:number;update:(move:'up'|'down'|'remove')=>void}){
 const name=' '+kind+' '+(index+1);
 return <div className="rr-controls">
  <button type="button" aria-label={'Subir'+name} disabled={index===0} onClick={()=>update('up')}>↑</button>
  <button type="button" aria-label={'Descer'+name} disabled={index===count-1} onClick={()=>update('down')}>↓</button>
  <button type="button" aria-label={'Remover'+name} disabled={count===1} onClick={()=>update('remove')}>Remover</button>
 </div>;
}

function Queues({rows,index,change}:{rows:Queue;index:number;change:(rows:Queue)=>void}){
 return <>
 {rows.map(([area,queue],i)=><div className="rr-queue" key={i}>
  <label>Área da fila {i+1} na etapa {index+1}<input maxLength={64} value={area}
   onChange={e=>change(replace(rows,i,[e.target.value.toUpperCase(),queue]))}/></label>
  <label>Destino da fila {i+1} na etapa {index+1}<input maxLength={64} value={queue}
   onChange={e=>change(replace(rows,i,[area,e.target.value]))}/></label>
  <button type="button" disabled={rows.length===1} onClick={()=>change(rows.filter((_,j)=>j!==i))}>Remover fila {i+1}</button>
 </div>)}
 <button type="button" disabled={rows.length>=32} onClick={()=>change([...rows,['','']])}>Adicionar fila</button>
 </>;
}

type StepFieldsProps={step:Step;index:number;fixed:boolean;listId:string;names:string[];change:(next:Step)=>void};
function StepFields({step,index,fixed,listId,names,change}:StepFieldsProps){
 const [op,...args]=step;
 const definition=operations[op];
 return <>
 {!fixed&&<label>Operação {index+1}<select value={op} onChange={e=>change(newStep(e.target.value as Operation))}>
  {Object.entries(operations).map(([key,v])=><option key={key} value={key}>{v.name}</option>)}
 </select></label>}
 {definition.help&&<p>{definition.help}</p>}
 {definition.fields.map((field,pos)=>{
  const value=args[pos]!,label=field.label+' '+(index+1);
  const alter=(v:string|Queue)=>change([op,...replace(args,pos,v)]);
  if(typeof value!=='string')return <Queues key={pos} rows={value} index={index} change={alter}/>;
  if(field.kind==='list')return <div key={pos}>
    <label>{label}<select value={value} onChange={e=>alter(e.target.value)}>
     {Object.entries(field.options!).map(([k,text])=><option key={k} value={k}>{text}</option>)}
    </select></label>
    {op==='billing'&&<p>{billingHelp[value]}</p>}
   </div>;
  if(field.kind==='model'||field.kind==='text')return <div key={pos}>
   <label>{label}<textarea value={value} rows={field.kind==='model'?4:2} maxLength={500} onChange={e=>alter(e.target.value)}/></label>
   {field.kind==='model'&&names.length>0&&<label>Inserir variável {index+1}
    <select value="" onChange={e=>{if(e.target.value)alter(value+'{'+e.target.value+'}')}}>
     <option value="">Escolha uma variável</option>
     {names.map(k=><option disabled={value.length+k.length+2>500} key={k}>{k}</option>)}
    </select>
   </label>}
  </div>;
  return <label key={pos}>{label}<input value={value} list={field.kind==='key'?undefined:listId} maxLength={64} onChange={e=>alter(e.target.value)}/></label>;
 })}
 </>;
}

function ProgramFields({steps,fixed,names,listId,change}:{
 steps:Step[];fixed:boolean;names:string[];listId:string;change:(steps:Step[])=>void
}){
 return <>
 {!fixed&&<p>Cada etapa lê os dados de entrada do bloco. Para usar o resultado de outra etapa como entrada, crie um bloco seguinte.</p>}
 {steps.map((step,i)=><details key={i} open={steps.length<=5||i===0||i===steps.length-1}>
  <summary>Etapa {i+1} · {operations[step[0]].name}</summary>
  <StepFields step={step} index={i} fixed={fixed} names={names} listId={listId} change={s=>change(replace(steps,i,s))}/>
  {!fixed&&<Tools kind="etapa" index={i} count={steps.length} update={move=>change(ordered(steps,i,move))}/>}
 </details>)}
 {!fixed&&<button type="button" disabled={steps.length===100} onClick={()=>change([...steps,newStep('set')])}>Adicionar etapa</button>}
 </>;
}

function BranchFields({cases,otherwise,listId,change}:{cases:Case[];otherwise:string;listId:string;change:(cases:Case[])=>void}){
 return <>
 <p>A primeira condição satisfeita define a saída. Se nenhuma corresponder, o fluxo segue por “Caso contrário”. Uma variável ausente interrompe o teste.</p>
 {cases.map(([name,test,value,port],i)=>{
  const shared=cases.some((c,k)=>k!==i&&c[3]===port)||port===otherwise;
  const update=(row:Case)=>change(replace(cases,i,row));
  return <div className="rr-condition" key={i}>
   <strong>Condição {i+1}</strong>
   <label>Variável {i+1}<input list={listId} maxLength={64} value={name} onChange={e=>update([e.target.value,test,value,port])}/></label>
   <label>Comparação {i+1}<select value={test} onChange={e=>update([name,e.target.value as Case[1],value,port])}>
    {Object.entries(comparisons).map(([k,v])=><option key={k} value={k}>{v}</option>)}
   </select></label>
   <label>Valor da condição {i+1}<input value={value} maxLength={250} inputMode={test==='>'?'numeric':'text'} onChange={e=>update([name,test,e.target.value,port])}/></label>
   {shared&&<><p>Esta condição compartilha uma saída. Separe a saída para indicar outro destino.</p>
    <button type="button" onClick={()=>update([name,test,value,'regra-'+crypto.randomUUID()])}>Separar saída da condição {i+1}</button></>}
   <Tools kind="condição" index={i} count={cases.length} update={move=>change(ordered(cases,i,move))}/>
  </div>;
 })}
 <button type="button" disabled={cases.length===32} onClick={()=>change([...cases,newCase('regra-'+crypto.randomUUID())])}>Adicionar condição</button>
 <p>Após aplicar, confira o destino das condições e da saída “Caso contrário”.</p>
 </>;
}

function branchError(cases:Case[]) {
 for(const [i,[name,operator,value]] of cases.entries()){
  const at='Condição '+(i+1)+' · ';
  if(!validName(name))return at+'Informe uma variável válida, com letras, números ou sublinhados.';
  if(!value.trim()||!literalAllowed(value))return at+'Informe um valor de teste sem links ou dados sensíveis.';
  if(operator==='>'&&!/^\d{1,15}$/.test(value))return at+'Use um número inteiro de até 15 dígitos.';
  if(cases.slice(0,i).some(c=>c[0]===name&&c[1]===operator&&c[2]===value))return at+'Uma condição anterior já cobre esta comparação.';
 }
 return undefined;
}
function Fields({node,editable,names,onChange,initial}:Props&{initial:Rule}){
 const [rule,setRule]=useState(initial);
 const listId=useId();
 const choices=[...new Set(names.filter(validName))];
 const next=rule.kind==='program'?{...node.data,reviewProgram:{steps:rule.steps}}:
  {...node.data,reviewBranches:{cases:rule.cases,otherwise:rule.otherwise}};
 const issue=(rule.kind==='program'?stepError(rule.steps):branchError(rule.cases))??
  (!readGroupedRule(next)?'Confira os campos antes de aplicar.':undefined);
 const changed=JSON.stringify(rule)!==JSON.stringify(initial);
 return <fieldset className="rr-editor" disabled={!editable}>
  <legend>{rule.kind==='program'?'Regra avançada':'Decisão ordenada'}</legend>
  <p>Somente para simulação. Use dados fictícios. Nenhuma ação externa será executada.</p>
  <datalist id={listId}>{choices.map(k=><option value={k} key={k}/>)}</datalist>
  {rule.kind==='program'?
   <ProgramFields steps={rule.steps} fixed={node.data.sourceType==='Text'} listId={listId} names={choices} change={steps=>setRule({...rule,steps})}/>:
   <BranchFields cases={rule.cases} otherwise={rule.otherwise} listId={listId} change={cases=>setRule({...rule,cases})}/>}
  {issue&&<p role="alert">{issue}</p>}
  {changed&&!issue&&<p role="status">Alterações pendentes. Aplique antes de sair deste bloco.</p>}
  <div className="rr-controls">
   <button type="button" disabled={!editable||!changed||!!issue} onClick={()=>{if(editable&&changed&&!issue)onChange(next)}}>Aplicar alterações</button>
   <button type="button" disabled={!changed} onClick={()=>setRule(initial)}>Descartar alterações</button>
  </div>
 </fieldset>;
}
export function ReviewRuleEditor(props:Props){
 const {node}=props;
 const rule=parse(node.data);
 if(!rule)return <p role="alert">Regra incompatível com o simulador. A configuração original foi preservada.</p>;
 return <Fields key={JSON.stringify([node.id,node.data.sourceType,rule])} {...props} initial={rule}/>;
}
