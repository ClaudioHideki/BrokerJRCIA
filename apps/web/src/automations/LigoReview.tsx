import {reviewGraph} from './diagram-family.js';
import {LigoPlan} from './LigoPlan.js';
import {applyReviewPlan,type ReviewPlan} from './ligo-review-plan.js';
import {LigoRules} from './LigoRules.js';
import {LigoConditions} from './LigoConditions.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LigoOrigin, AutomationGraphV1 } from '@jrc/contracts';
import { mapMenuEdge,prepareMenuRoute,reviewTopology,adaptApiMethods,readApiInventory,type ApiMethod,parseLigo, buildLigoDraft, type Diagram, type LigoChoice, applyChoice } from './ligo.js';

export type LigoItem={name:string;graph:AutomationGraphV1;ligo:LigoOrigin};
type Props={onRehearse?:(title:string,graph:AutomationGraphV1)=>void;onBatch?:(items:LigoItem[])=>void;disabled:boolean;onCreate:(name:string,graph:AutomationGraphV1,origin:LigoOrigin)=>void};
export function LigoReview({disabled,onCreate,onBatch,onRehearse}:Props){
  const [maps,setMaps]=useState<Diagram[]>([]);
  const [plan,setPlan]=useState<ReviewPlan|null>(null);
  const [methods,setMethods]=useState(new Map<string,ApiMethod>());
  const inventoryVersion=useRef(0);
  const [choices,setChoices]=useState<LigoChoice[]>([]);
  const [index,setIndex]=useState(0);
  const [menuPorts,setMenuPorts]=useState(new Map<string,string>());
  const [copy,setCopy]=useState(false);
  const [search,setSearch]=useState('');
  const [error,setError]=useState('');
  const [name,setName]=useState('');
  const [revision,setRevision]=useState('r2');
  const version=useRef(0);
  useEffect(()=>()=>{version.current++;},[]);
  function select(next:number,source=maps){
    setIndex(next);setMenuPorts(new Map());setCopy(false);setSearch('');
    setName(('Ligo · '+source[next]!.name).slice(0,120));
  }
  async function read(file:File){
    const id=++version.current;
    inventoryVersion.current++;setMethods(new Map());setChoices([]);setPlan(null);setMaps([]);setRevision('r2');setError('');
    try{
      if(file.size>2_000_000)throw new Error();
      const next=parseLigo(await file.text());
      if(version.current===id){setMaps(next);select(0,next);}
    }catch{
      if(version.current===id)setError('Escolha um mapa.json R2 completo, de até 2 MB.');
    }
  }
  function prepare(d:Diagram,includeText:boolean){
    const draft=buildLigoDraft(d,includeText)
    return plan?applyReviewPlan(draft,d,plan):adaptApiMethods(draft,methods)
  }
  function batch(review=false){
    try{
      const items=maps.map(d=>({name:('Ligo · '+d.name).slice(0,120),graph:review?reviewGraph(d,maps):prepare(d,false),ligo:{bot:maps[0]!.root,group:d.root,revision}}));
      if(new Blob([JSON.stringify({items})]).size>2000000)throw new Error();
      onBatch?.(items);
    }catch{setError('Lote incompatível com os limites do Broker. Revise por diagrama.');}
  }
  const source=maps[index];
  const graph=useMemo(()=>{
    if(!source)return null;
    try{
      let draft=choices.filter(c=>c.condition.group===source.root).reduce(applyChoice,prepare(source,copy));
      if(copy)for(const [edge,port] of menuPorts)draft=mapMenuEdge(draft,edge,port);
      return draft;
    }catch{return null;}
  },[source,copy,choices,methods,plan,menuPorts]);
  return <section aria-label="Revisão Ligo R2">
    <p>Selecione o mapa.json de um bot. A leitura é local. Cada diagrama gera um rascunho independente.</p>
    <label>Mapa da Ligo<input type="file" accept=".json" disabled={disabled} onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';if(file)void read(file);
    }}/></label>
    {error&&<p role="alert">{error}</p>}
    {source&&<>
      {!methods.size&&!choices.length&&maps.some(m=>m.nodes.some(n=>['APIV2','Script','Conditional','Form'].includes(n.type)))&&<LigoPlan rehearse={onRehearse} maps={maps} source={source} open={setSearch} disabled={disabled} apply={p=>{inventoryVersion.current++;setPlan(p);setSearch('')}}/>}
      {!plan&&maps.some(m=>m.nodes.some(n=>n.type==='APIV2'))&&<details><summary>Preparar blocos API v2</summary>
       <p>Selecione inventario.json do mesmo pacote. Apenas o método é aproveitado. Endereço, credencial, parâmetros, cabeçalhos, corpo e saídas precisam de revisão no editor. Use uma nova revisão para salvar alterações.</p>
       <label>Inventário de APIs<input type="file" accept=".json" disabled={disabled} onChange={async e=>{
        const file=e.target.files?.[0];e.target.value='';if(!file)return;
        const ticket=++inventoryVersion.current;setMethods(new Map());setError('');
        try{if(file.size>2000000)throw Error();const result=readApiInventory(await file.text(),maps);if(ticket===inventoryVersion.current)setMethods(result)}
        catch{if(ticket===inventoryVersion.current)setError('Confira se todos os blocos API v2 estão no inventário uma única vez e usam um método compatível.')}
       }}/></label>
       {methods.size>0&&<p role="status">{methods.size} blocos de API preparados neste mapa. <button type="button" disabled={disabled} onClick={()=>setMethods(new Map())}>Desfazer preparação</button></p>}
      </details>}
      <LigoRules maps={maps} open={(i,id)=>{select(i);setSearch(id)}}/>
      {!plan&&<LigoConditions maps={maps} active={source.root} choices={choices} change={setChoices} disabled={disabled} open={(i,id)=>{select(i);setSearch(id)}}/>}
      <label>Diagrama ({maps.length})<select disabled={disabled} value={index} onChange={e=>select(Number(e.target.value))}>
        {maps.map((g,i)=><option key={g.root} value={i}>{g.name} · {g.nodes.length} blocos</option>)}
      </select></label>
      <label><input type="checkbox" disabled={disabled} checked={copy} onChange={e=>{setMenuPorts(new Map());setCopy(e.target.checked)}}/>
        Incluir textos literais e opções de menu. Confira dados pessoais e segredos antes de salvar.</label>
      {!graph?<p role="alert">Diagrama incompatível com os limites do Broker.</p>:<>
        <p role="status">{graph.nodes.length} blocos · {graph.edges.length} ligações · {graph.nodes.filter(n=>n.type==='unsupported').length} blocos para substituir</p>
        <p>As saídas sem opção identificada requerem revisão no editor. Scripts, APIs e regras globais não serão ativados.</p>
        <DiagramRoutes key={source.root} source={source} focus={setSearch}/>
        <label>Buscar bloco por tipo, nome ou ID<input value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <ol style={{maxHeight:300,overflow:'auto',overflowWrap:'anywhere'}}>
          {graph.nodes.map((node,i)=>{
            const original=source.nodes[i]??{...source.nodes[0]!,type:'Form',id:node.id,fields:[]};
            if(![node.id,original.type,original.fields[0],node.label].join(' ').toLowerCase().includes(search.toLowerCase()))return null;
            const target=maps.findIndex(g=>g.root===node.id);
            return <li key={node.id}><strong>{original.type} → {node.type==='unsupported'?'Revisar':node.type}</strong>
              <br/><small>{node.id}</small>
              {node.type==='http'&&<p>{String(node.data.method)} · configurar destino e saídas</p>}
              {node.data.text!=null&&<p>{String(node.data.text)}</p>}
              {node.type==='menu'&&<p>{original.fields.slice(2).join(' · ')}</p>}
              {node.type==='menu'&&copy&&<MenuLinks graph={graph} source={source} menuId={node.id} disabled={disabled}
                change={(id,port)=>setMenuPorts(previous=>{
                  const next=new Map(previous);
                  if(port)next.set(id,port);else next.delete(id);
                  return next;
                })}/>}
              {node.type==='menu'&&onRehearse&&<div>
                <button type="button" disabled={disabled} onClick={()=>{
                  try{const trial=prepareMenuRoute(original);setError('');onRehearse(('Ensaio · '+source.name+' · '+(i+1)).slice(0,120),trial)}
                  catch{setError('Confira as opções. Use rótulos simples sem variáveis ou quebras de linha.')}
                }}>Criar ensaio de menu</button>
                <small> Rascunho separado com opções, três tentativas e espera de cinco minutos. Cada saída encerra o ensaio.</small>
              </div>}
              {original.type==='Group'&&target>=0&&<button type="button" disabled={disabled} onClick={()=>select(target)}>Abrir {maps[target]!.name}</button>}
            </li>;
          })}
        </ol>
        <label>Revisão de origem<input value={revision} disabled={disabled} maxLength={80} onChange={e=>setRevision(e.target.value)}/></label>
        <p>A mesma revisão reabre o rascunho com suas edições. Se alterar o conteúdo importado, use outra revisão.</p>
        {!/^[\w.-]{1,80}$/.test(revision)&&<p role="alert">Use letras sem acento, números, ponto, hífen ou sublinhado.</p>}
        <label>Nome do rascunho<input maxLength={120} value={name} disabled={disabled} onChange={e=>setName(e.target.value)}/></label>
        <button className="flows-primary" type="button" disabled={disabled||!name.trim()||!/^[\w.-]{1,80}$/.test(revision)} onClick={()=>onCreate(name.trim(),graph,{bot:maps[0]!.root,group:source.root,revision})}>Criar rascunho da Ligo</button>
        {choices.length>0&&<p role="status">{choices.length} adaptação(ões) na prévia. Salve cada diagrama separadamente ou <button type="button" disabled={disabled} onClick={()=>setChoices([])}>Descartar adaptações</button>.</p>}
        {onBatch&&maps.length>1&&!copy&&!choices.length&&<button type="button" disabled={disabled||!/^[\w.-]{1,80}$/.test(revision)} onClick={()=>batch()}>Importar {maps.length} diagramas {plan?"com adaptações":"sem textos"}</button>}
        {onBatch&&maps.length>1&&!copy&&!choices.length&&!plan&&!methods.size&&<div>
          <p>Confirme que os nomes dos grupos, títulos e opções podem ser salvos nesta empresa. O mapa preserva as ligações para revisão e exclui mensagens, scripts e endereços externos.</p>
          <button type="button" disabled={disabled||!/^[\w.-]{1,80}$/.test(revision)} onClick={()=>batch(true)}>Importar mapa com títulos e opções</button>
        </div>}
      </>}
    </>}
  </section>;
}
function DiagramRoutes({source,focus}:{source:Diagram;focus:(id:string)=>void}){
 const review=useMemo(()=>reviewTopology(source),[source])
 const [selected,setSelected]=useState(source.root)
 const route=review.routes.get(selected)
 const title=(id:string)=>{
 const index=source.nodes.findIndex(n=>n.id===id)
 return (index+1)+' · '+source.nodes[index]!.type
 }
 return <details>
 <summary>Conferir caminhos · {review.routes.size} de {source.nodes.length} blocos ligados ao início</summary>
 <p>{review.unreached.length} sem caminho visível desde o início · {review.cycles.length} em ciclos. Atalhos e scripts podem alterar o percurso.</p>
 <label>Destino para revisão<select value={selected} onChange={e=>setSelected(e.target.value)}>
 {source.nodes.map(n=><option key={n.id} value={n.id}>{title(n.id)}{review.unreached.includes(n.id)?' · sem caminho':''}{review.cycles.includes(n.id)?' · ciclo':''}</option>)}
 </select></label>
 <p>{route?'Menor caminho visível. Selecione uma etapa para filtrar.':'Confira as entradas deste bloco.'}</p>
 <div style={{display:'flex',flexWrap:'wrap',gap:6}}>{(route??[selected]).map(id=><button type="button" key={id} onClick={()=>focus(id)}>{title(id)}</button>)}</div>
 {(['source','target'] as const).map(side=>{
 const links=source.edges.filter(e=>e[side]===selected)
 return <p key={side}>{side==='source'?'Saídas':'Entradas'} ({links.length}) {links.map(e=>{
 const id=side==='source'?e.target:e.source
 return <button type="button" key={e.id} onClick={()=>setSelected(id)}>{title(id)}</button>
 })}</p>
 })}
 <button type="button" onClick={()=>focus('')}>Limpar filtro de blocos</button>
 </details>
}

function MenuLinks({graph,source,menuId,disabled,change}:{
 graph:AutomationGraphV1;source:Diagram;menuId:string;disabled:boolean;change:(edge:string,port:string)=>void;
}){
 const links=graph.edges.filter(e=>e.source===menuId);
 if(!links.length)return <small>Sem ligações no mapa. Configure os destinos no editor.</small>;
 const labels=source.nodes.find(n=>n.id===menuId)?.fields.slice(2)??[];
 const pending=links.filter(e=>e.port.startsWith('review-')).length;
 return <fieldset style={{minWidth:0}}>
   <legend>Destinos do menu · {pending} de {links.length} por revisar</legend>
   <small>Confira o destino e escolha a opção correspondente. Trocar de diagrama ou desmarcar os textos limpa estas escolhas.</small>
   {links.map((edge,i)=>{
     const dest=graph.nodes.find(n=>n.id===edge.target);
     return <label key={edge.id} style={{display:'grid',gap:4,marginBlock:8}}>
       Saída do menu {graph.nodes.findIndex(n=>n.id===menuId)+1} · ligação {i+1} → {dest?.label} ({edge.target.slice(-6)})
       {typeof dest?.data.text==='string'&&<small>{dest.data.text.slice(0,100)}</small>}
       <select disabled={disabled} style={{maxWidth:'100%',minWidth:0}}
         value={edge.port.startsWith('review-')?'':edge.port}
         onChange={event=>change(edge.id,event.currentTarget.value)}>
         <option value="">Revisar depois</option>
         {labels.map((label,index)=>{
           const port='option-'+(index+1);
           return links.some(other=>other.id!==edge.id&&other.port===port)?null:
             <option key={port} value={port}>{index+1} · {label}</option>;
         })}
       </select>
     </label>;
   })}
 </fieldset>;
}
