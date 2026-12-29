import {useMemo,useState} from 'react';
import type {FlowGraph,FlowNode} from '@jrc/contracts';
import {available,type CatalogBlock} from './block-library.js';
import {readBlockDraft} from './block-draft.js';
import {planLocalDraft} from './local-draft-activation.js';
import {runChatbotTrial,trialFields} from './chatbot-trial.js';

type Props={graph:FlowGraph;node:FlowNode;catalog:readonly CatalogBlock[];editable:boolean;save:(graph:FlowGraph)=>void};

function AiConversion({graph,node,catalog,save}:Props){
 const plan=useMemo(()=>planLocalDraft(graph,node.id,'ai'),[graph,node.id]);
 const [reviewed,review]=useState<FlowGraph|null>(null);
 if(!plan)return null;
 const {next}=plan;
 const created=next?.nodes.filter(n=>!graph.nodes.some(old=>old.id===n.id&&old.type===n.type))??[];
 const allowed=created.every(n=>catalog.some(c=>c.type===n.type&&available(c)));
 return <>
  <strong>{plan.label}</strong>
  <ul>{plan.warnings.map(note=><li key={note}>{note}</li>)}</ul>
  {next&&!allowed&&<p>O catálogo desta empresa ainda não permite todos os blocos necessários.</p>}
  {next&&allowed&&(reviewed===next?<div className="connector-confirm">
   <p>O rascunho dará lugar a {created.length===1?'um bloco editável':created.length+' blocos editáveis'}. A conversão não publica o fluxo. Para recuperar o original, use Desfazer.</p>
   <button type="button" onClick={()=>save(next)}>Confirmar conversão de IA</button>
   <button type="button" onClick={()=>review(null)}>Cancelar conversão de IA</button>
  </div>:<button type="button" onClick={()=>review(next)}>Preparar blocos de IA</button>)}
 </>;
}

function Trial({graph,node}:Pick<Props,'graph'|'node'>){
 const fields=useMemo(()=>trialFields(node.data),[node.data]);
 const [sample,setSample]=useState<{data:FlowNode['data'];inputs:Record<string,string>;ran:boolean}|null>(null);
 if(!fields)return null;
 const inputs=sample?.data===node.data?sample.inputs:{};
 const update=(key:string,value:string)=>setSample({data:node.data,inputs:{...inputs,[key]:value},ran:false});
 const result=sample?.data===node.data&&sample.ran?runChatbotTrial(node.data,inputs):null;
 const destination=(port:string)=>graph.edges.find(e=>e.source===node.id&&e.port===port)?.target;
 const direct=result?.port?destination(result.port):undefined;
 const fallback=result?.port?.startsWith('draft-')?destination('success'):undefined;
 const target=graph.nodes.find(n=>n.id===(result?.target??direct??fallback)&&!['start','annotation'].includes(n.type));
 const conflict=result?.target&&direct&&result.target!==direct;
 return <details className="connector-panel chatbot-trial">
  <summary>Testar bloco localmente</summary>
  <p>Use dados fictícios. O teste não envia mensagens, não acessa serviços e não salva os exemplos.</p>
  {fields.map(({key,label,choices})=><label key={key}>{label}
   {choices?<select value={inputs[key]??choices[0]} onChange={e=>update(key,e.target.value)}>
    {choices.map(choice=><option key={choice}>{choice}</option>)}
   </select>:<input autoComplete="off" value={inputs[key]??''} maxLength={4096} onChange={e=>update(key,e.target.value)}/>}
  </label>)}
  <button type="button" onClick={()=>setSample({data:node.data,inputs,ran:true})}>Simular bloco</button>
  {result&&<div role="status">
   <p>{result.message}</p>
   {conflict?<p>O destino do botão difere da ligação. Confira os dois antes de continuar.</p>:
    result.port&&<p>Destino simulado · {target?target.label||target.id:'Saída sem ligação válida'}</p>}
   <dl>{Object.entries(result.details).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
  </div>}
 </details>;
}

export function ChatbotDraftTools(props:Props){
 const draft=readBlockDraft(props.node.data);
 const [open,setOpen]=useState(false);
 if(!props.editable||!draft)return null;
 return <>
  <Trial key={draft.id} graph={props.graph} node={props.node}/>
  {['JRC-003','JRC-015'].includes(draft.id)&&<details className="connector-panel" open={open}>
   <summary onClick={event=>{event.preventDefault();setOpen(!open)}}>Converter para blocos de IA</summary>
   {open&&<AiConversion {...props}/>}
  </details>}
 </>;
}
