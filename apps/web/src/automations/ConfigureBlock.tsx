import {useState} from 'react';
import {automationNodePorts, AutomationGraphV1Schema,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {adaptImport,adaptFormQuestions,expandAdaptedForm,suggestDraftId,suggestNativeType,adaptOrderedDecision} from './adapt-import.js';
import {blankBlockDraft,draftFromImport,draftPorts,draftPortLabel,draftBlockName,readBlockDraft} from './block-draft.js';
import {blankVoice,voiceName,voicePorts,keyLabel} from './VoiceDraftEditor.js';
import {blankReviewRule,reviewPorts,reviewPortLabel} from './ReviewRuleEditor.js';
import {basicBlocks,matchesBlock,normalizeBlockSearch,type LibraryBlock,voiceBlocks} from './block-library.js';
import './configure-block.css';

type Data=FlowNode['data'];
export const reviewRows:LibraryBlock[]=[
 {id:'native-review-program',type:'unsupported',draft:true,name:'Regra avançada',category:'MAIS BLOCOS JRC',
  hint:'Monte etapas com variáveis para simular no Flow.',aliases:'etapas programa'},
 {id:'native-review-branches',type:'unsupported',draft:true,name:'Decisão ordenada',category:'MAIS BLOCOS JRC',
  hint:'Defina prioridades e uma saída padrão para o simulador.',aliases:'casos rotas'},
];
export function customType(n:FlowNode) {
 if(n.type!=='unsupported')return;
 if(n.data.blockDraftV1)return 'draft';
 if(n.data.voiceV1)return 'voice';
 if(n.data.reviewProgram||n.data.reviewBranches)return 'review';
}
export function customTitle(n:FlowNode){
 switch(customType(n)){
 case 'draft':return draftBlockName(n.data);
 case 'voice':return voiceName(n.data);
 case 'review':return n.data.reviewBranches?'Decisão ordenada':'Regra avançada';
 }
}
export function customPorts(n:FlowNode){
 switch(customType(n)){
 case 'draft':return draftPorts(n.data);
 case 'voice':return voicePorts(n.data);
 case 'review':return reviewPorts(n.data);
 }
}
export function outputTitle(n:FlowNode,port:string){
 switch(customType(n)){
 case 'draft':return draftPortLabel(n.data,port);
 case 'voice':return port.startsWith('dtmf-')?keyLabel(n.data,port):undefined;
 case 'review':return reviewPortLabel(n.data,port);
 }
}
export function newDraft(row:LibraryBlock){
 if(row.id===reviewRows[0]!.id)return blankReviewRule('program');
 if(row.id===reviewRows[1]!.id)return blankReviewRule('branches');
 return row.category&&row.id.startsWith('JRC-')&&Number(row.id.slice(4))>=83?blankVoice(row.id):blankBlockDraft(row.id);
}

// Keep incoming links and avoid silently repurposing a former output.
export function replaceInGraph(graph:FlowGraph,n:FlowNode,reset=false):FlowGraph {
 const original=graph.nodes.find(v=>v.id===n.id);
 if(!original||original.type==='start'||n.type==='start')return graph;
 const was=customType(original);
 const valid=customPorts(n)??automationNodePorts(n);
 const used=new Set(graph.edges.filter(e=>e.source===n.id).map(e=>e.port));
 const unchanged=original.type===n.type&&was===customType(n)&&customTitle(n)===customTitle(original);
 let seq=1;
 const edges=graph.edges.map(e=>{
  if(e.source!==n.id||/^review-\d+$/.test(e.port))return e;
  if(!reset&&valid.includes(e.port)&&(unchanged||e.port==='next'))return e;
  while(used.has('review-'+seq))seq++;
  return {...e,port:'review-'+seq++};
 });
 return {...graph,nodes:graph.nodes.map(v=>v.id===n.id?n:v),edges};
}
type Props={graph:FlowGraph;node:FlowNode;rows:LibraryBlock[];editable:boolean;
 defaults:(row:LibraryBlock)=>Data;save:(next:FlowGraph)=>void};
const textTypes=['message','input','menu'];
function sameFunction(node:FlowNode,row:LibraryBlock){
 if(node.type!==row.type)return false;
 if(node.type==='unsupported'){
  if(node.data.voiceV1)return voiceName(node.data)===row.name&&
   (node.data.voiceV1 as {id?:unknown}).id===row.id;
  if(node.data.blockDraftV1)return readBlockDraft(node.data)?.id===row.id;
  if(node.data.reviewProgram)return row.id==='native-review-program';
  if(node.data.reviewBranches)return row.id==='native-review-branches';
  return false;
 }
 if(node.type==='input')return (node.data.inputType==='file')===(row.id==='JRC-010');
 if(node.type==='variable')return Boolean(node.data.scriptV1)===(row.id==='JRC-029');
 if(node.type==='menu'&&row.id==='native-rating')return false;
 return true;
}
function replacement(node:FlowNode,row:LibraryBlock,defaults:Props['defaults'],blank:boolean){
 const type=row.type!;
 const base=defaults(row);
 const warnings:string[]=[];
 const start={type,data:base,warnings};
 if(blank)return start;
 if(sameFunction(node,row))return {type,data:node.data,warnings:['A função atual já está selecionada. Os campos e as ligações serão mantidos.']};
 if(row.id==='native-review-branches'){
  const rules=adaptOrderedDecision(node);
  if(rules)return {type,data:rules,warnings:['Confira a ordem e associe cada saída, inclusive o caso padrão.']};
 }
 if(row.draft&&row.id===suggestDraftId(node))return {...start,data:draftFromImport(row.id,node.data)};
 if(row.draft||row.preview)return start;
 if(node.type==='unsupported'&&suggestNativeType(node)===type){
  return {type,...adaptImport(node,type,base)};
 }
 // Copy only a compatible message and named output. No credentials, bindings,
 // destinations, HTTP payloads, provider IDs or program internals cross types.
 if(textTypes.includes(node.type)&&textTypes.includes(type)&&typeof node.data.text==='string'){
  base.text=node.data.text;
 }
 if(['input','menu','variable'].includes(node.type)&&['input','menu'].includes(type)&&typeof node.data.variable==='string'){
  base.variable=node.data.variable;
 }
 return start;
}
export function ConfigureBlock({graph,node,rows,editable,defaults,save}:Props){
 const [open,toggle]=useState(false);
 const [choice,setChoice]=useState('');
 const [expanded,expand]=useState(false);
 const [query,search]=useState('');
 const [separate,keepOriginal]=useState(false);
 const [empty,setEmpty]=useState(false);
 const [problem,warn]=useState('');
 if(!editable||node.type==='start'||node.data.sourceType==='IMPORT_REVIEW_REQUIRED')return null;
 const candidates=[...rows,...voiceBlocks].filter(r=>r.type&&r.type!=='start'&&
   (r.type!=='annotation'||!graph.edges.some(e=>e.source===node.id||e.target===node.id)));
 const draft=suggestDraftId(node);
 const target=adaptOrderedDecision(node)?'native-review-branches':draft;
 const native=suggestNativeType(node);
 const suggested=candidates.find(r=>r.id===target)??candidates.find(r=>r.type===native);
 const term=normalizeBlockSearch(query);
 const matches=term?candidates.filter(candidate=>matchesBlock(candidate,term)):candidates;
 const row=matches.find(r=>r.id===choice);
 const basic=basicBlocks(candidates,Boolean(node.data.voiceV1));
 const choices=expanded||term?matches:row&&!basic.includes(row)?[...basic,row]:basic;
 const original=node.type==='unsupported'&&!customType(node);
 const selected=open&&row?replacement(node,row,defaults,empty||separate):null;
 const more=selected?.type==='input'&&!empty&&!separate?adaptFormQuestions(node).length:0;
 function addSeparate(target:LibraryBlock,data:Data){
  // Generate a fresh instance from the authorized catalog. The original can
  // have private fields, linked groups or credentials and stays intact.
  const labels=new Set(graph.nodes.map(n=>n.label));
  let label=target.name,index=2;
  while(labels.has(label))label=target.name+' '+index++;
  for(let i=0;i<=graph.nodes.length;i++){
   const position=i===0?{x:node.position.x+270,y:node.position.y}:
    {x:80+(i-1)%4*270,y:80+Math.floor((i-1)/4)*190};
   if(position.x>100000||position.y>100000||graph.nodes.some(n=>
      Math.abs(n.position.x-position.x)<230&&Math.abs(n.position.y-position.y)<150))continue;
   const fresh={id:crypto.randomUUID(),position,label,type:target.type!,data};
   return {...graph,nodes:[...graph.nodes,fresh]};
  }
  return null;
 }
 function apply(){
  if(!row||!selected||!editable)return;
  if(!empty&&!separate&&sameFunction(node,row)){toggle(false);warn('');return}
  const next={...node,type:selected.type,data:selected.data};
  let result:FlowGraph|null=separate?addSeparate(row,selected.data):replaceInGraph(graph,next,true);
  if(!empty&&!separate&&node.type==='unsupported'&&selected.type===native){
   result=replaceInGraph(graph,next);
  }
  if(result&&more>1)result=expandAdaptedForm(result,node);
  if(!result||!AutomationGraphV1Schema.safeParse(result).success){
   warn('Não foi possível adaptar o bloco. Verifique os campos e os limites deste diagrama. O original foi preservado.');return;
  }
  save(result);toggle(false);warn('');
 }
 return <div className="flow-change-type">
  {!open?<button type="button" onClick={()=>{setChoice(suggested?.id??'');setEmpty(false);expand(false);keepOriginal(false);search('');toggle(true)}}>
    {original?'Configurar ou trocar função':'Trocar função do bloco'}
  </button>:<fieldset className="flow-config">
   <legend>Configurar no mesmo lugar</legend>
   <label>Pesquisar função<input type="search" maxLength={120} autoComplete="off" placeholder="Nome, serviço ou código"
      value={query} onChange={e=>{search(e.target.value);setChoice('');warn('')}}
      onKeyDown={e=>{
       if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();search('');setChoice('')}
       if(e.key==='Enter'){e.preventDefault();if(term&&matches.length===1)setChoice(matches[0]!.id)}
      }}/></label>
   {term&&<small role="status">{!matches.length?'Nenhuma função encontrada':matches.length===1?'1 função encontrada':matches.length+' funções encontradas'}</small>}
   <label>Nova função<select value={choice} onChange={e=>{setChoice(e.target.value);warn('')}}>
    <option value="">Escolha o tipo de bloco</option>
    {[...new Set(choices.map(r=>r.category))].map(cat=><optgroup label={cat} key={cat}>
     {choices.filter(r=>r.category===cat).map(r=><option key={r.id} value={r.id}>
      {r.name}{r.draft?' · rascunho':r.preview?' · prévia':''}
     </option>)}
    </optgroup>)}
   </select></label>
   {!term&&<button type="button" aria-pressed={expanded} onClick={()=>expand(!expanded)}>{expanded?'Mostrar funções básicas':'Mostrar todas as funções'}</button>}
   <label className="flow-empty"><input type="checkbox" disabled={graph.nodes.length>=150} checked={separate} onChange={e=>keepOriginal(e.target.checked)}/>Manter original e criar bloco separado</label>
   {separate?<p>O novo bloco fica vazio e sem conexões. O original mantém a configuração e as ligações.</p>:<>
    <label className="flow-empty"><input type="checkbox" checked={empty} onChange={e=>setEmpty(e.target.checked)}/>Usar campos vazios</label>
    <p>O nome e as entradas ficam no lugar. {empty?'A configuração será reiniciada.':'Só os campos compatíveis serão aproveitados.'} Revise as saídas pendentes.</p>
   </>}
   {!separate&&node.data.sourceType==='Group'&&<p role="alert">A troca vai desvincular este grupo do mapa. O outro diagrama continuará salvo.</p>}
   {row?.draft&&<p>Configuração em rascunho, sem execução externa.</p>}
   {!separate&&row&&customType(node)&&!sameFunction(node,row)&&<p>As configurações específicas da função anterior serão descartadas. Para preservá-las, crie um bloco separado.</p>}
   {more>1&&<p>Serão criados {more} campos de formulário em sequência.</p>}
   {selected?.warnings.map((s,i)=><p key={i}>{s}</p>)}
   {problem&&<p role="alert">{problem}</p>}
   <button type="button" disabled={!row} onClick={apply}>Aplicar nova função</button>
   <button type="button" onClick={()=>{toggle(false);warn('')}}>Cancelar troca</button>
  </fieldset>}
 </div>;
}
