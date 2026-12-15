import {useEffect,useState} from 'react';
import {Link} from 'react-router';
import type {FlowGraph,FlowNode,AutomationDefinitionV1 as Bot} from '@jrc/contracts';
import type {ApiClient} from '../api/client.js';
import {listAutomations} from './api.js';
import {blockNames,diagramFamily,entryId,type Branch} from './diagram-family.js';
import './diagram-studio.css';

export interface Studio {
 item:Bot;branches:Branch[];dirty:boolean;suffix:string;close:()=>void;busy?:boolean;save?:()=>void;test?:()=>void;
}
export function useDiagramTree(client:ApiClient,item:Bot|null,organizationId?:string){
 const [index,setIndex]=useState<{scope:string;items:Bot[]}|null>(null);
 const [retry,setRetry]=useState(0);
 const [error,setError]=useState('');
 const imported=!!item&&/^[\da-f]{24}$/.test(entryId(item)??'');
 const scope=imported&&organizationId===item?.organizationId?organizationId+'/'+item.id:'';
 useEffect(()=>{
  let live=true;
  setError('');setIndex(null);
  if(scope)void listAutomations(client).then(items=>{
   if(live)setIndex({scope,items:items.filter(b=>b.organizationId===organizationId)});
  }).catch(()=>{if(live)setError(scope)});
  return ()=>{live=false};
 },[client,scope,retry,organizationId]);
 const branches=item&&index?.scope===scope?diagramFamily(index.items,item):item?[{item,depth:0}]:[];
 return {imported,branches,failed:!!scope&&error===scope,retry:()=>setRetry(x=>x+1)};
}
export const humanType=(n:FlowNode)=>n.type==='unsupported'?blockNames[String(n.data.sourceType)]??'Revisar':n.type==='start'?'Início':n.type==='menu'?'Menu':'';
export const childOf=(s:Studio,n:FlowNode)=>n.type==='unsupported'&&n.data.sourceType==='Group'?
 s.branches.find(b=>b.depth>0&&entryId(b.item)===n.id)?.item:undefined;
export const pathTo=(s:Studio,b:Bot)=>'/automations/'+b.id+'/edit'+s.suffix;
export type Drawer='library'|'details'|'tree'|'find'|'';
export function StudioBar({s,panel,open,focus,editable}:{s:Studio;panel:Drawer;open:(v:Drawer)=>void;focus:(id:string)=>void;editable:boolean}){
 const [query,setQuery]=useState('');
 const root=s.branches[0]!.item;
 const group=s.item.id!==root.id;
 const total=s.branches.reduce((n,b)=>n+b.item.draft.graph.nodes.length,0);
 const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const nodes=s.item.draft.graph.nodes.filter(n=>normalize(n.label+' '+humanType(n)+' '+n.id).includes(normalize(query.trim())));
 function toggle(v:Drawer){open(panel===v?'':v)}
 const jump=(id:string)=>{open('');focus(id)};
 return <>
  <header className="jrc-top">
   <Link aria-label="Voltar aos bots" to={'/automations'+s.suffix} className="jrc-back">‹ <b>JRC</b></Link>
   <nav aria-label="Caminho do diagrama">
    {group&&<><Link to={pathTo(s,root)} title={root.name}>Principal</Link><span> / </span></>}
    <strong title={s.item.name}>{s.item.name}</strong>
   </nav>
   <span className="jrc-state">{s.dirty?'Alterado':editable?'Salvo':'Leitura'} · r{s.item.draft.revision}</span>
   {editable&&<div className="jrc-quick"><button type="button" disabled={!s.dirty||s.busy} onClick={s.save}>Salvar mapa</button>
    <button type="button" disabled={s.dirty||s.busy} onClick={s.test}>Testar fluxo</button></div>}
   <button type="button" className="jrc-actions" onClick={s.close}>Ferramentas</button>
  </header>
  <nav className="jrc-switch" aria-label="Navegar no mapa">
   <button type="button" aria-expanded={panel==='tree'} onClick={()=>toggle('tree')}>Diagramas <b>{s.branches.length}</b></button>
   <button type="button" aria-expanded={panel==='library'} onClick={()=>toggle('library')}>Blocos</button>
   <button type="button" aria-expanded={panel==='find'} onClick={()=>toggle('find')}>Buscar</button>
   <button type="button" aria-expanded={panel==='details'} onClick={()=>toggle('details')}>Detalhes</button>
  </nav>
  {panel==='tree'&&<aside className="jrc-list">
   <button type="button" className="jrc-x" aria-label="Fechar diagramas" onClick={()=>open('')}>×</button>
   <h3>Diagramas</h3><p>{total} blocos em {s.branches.length} diagramas</p>
   {s.branches.map(({item,depth})=><Link key={item.id} aria-current={item.id===s.item.id?'page':undefined}
    style={{paddingLeft:12+Math.min(depth,4)*12}} onClick={()=>open('')} to={pathTo(s,item)}>
    <span>{depth?'↳ '+item.name:'Principal'}</span><b>{item.draft.graph.nodes.length}</b></Link>)}
  </aside>}
  {panel==='find'&&<aside className="jrc-list">
   <button type="button" className="jrc-x" aria-label="Fechar busca" onClick={()=>open('')}>×</button>
   <h3>Buscar neste diagrama</h3>
   <input autoFocus type="search" placeholder="Nome, categoria ou ID" aria-label="Buscar no diagrama" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&nodes[0])jump(nodes[0].id)}}/>
   {nodes.length===0&&<p>Nenhum bloco encontrado.</p>}
   {nodes.map(n=><button type="button" key={n.id} onClick={()=>jump(n.id)}>{n.label}<small>{humanType(n)}</small></button>)}
  </aside>}
 </>;
}
export function MiniMap({graph,node,go}:{graph:FlowGraph;node:string;go:(id:string)=>void}){
 const xs=graph.nodes.map(n=>n.position.x),ys=graph.nodes.map(n=>n.position.y);
 const minX=Math.min(...xs)-100,minY=Math.min(...ys)-90;
 const w=Math.max(...xs)-minX+330,h=Math.max(...ys)-minY+210;
 const byId=new Map(graph.nodes.map(n=>[n.id,n]));
 return <svg className="jrc-mini" role="group" aria-label="Minimapa dos blocos" viewBox={[minX,minY,w,h].join(' ')}>
  {graph.edges.map(e=>{
   const a=byId.get(e.source),b=byId.get(e.target);
   return a&&b&&<line key={e.id} x1={a.position.x+110} y1={a.position.y+50} x2={b.position.x+110} y2={b.position.y+50} stroke="#a1b6ce" strokeWidth={16}/>;
  })}
  {graph.nodes.map(n=><rect key={n.id} x={n.position.x} y={n.position.y} width={216} height={114} rx={28} fill={n.id===node?'#074076':n.type==='start'||n.data.sourceType==='Group'?'#009787':'#96aac2'} onClick={()=>go(n.id)}><title>{n.label}</title></rect>)}
 </svg>;
}
export function Neighbours({graph,node,go}:{graph:FlowGraph;node:FlowNode;go:(id:string)=>void}){
 return <div className="jrc-links"><strong>Conexões no mapa</strong>
 {graph.edges.filter(e=>e.source===node.id||e.target===node.id).map(e=>{
  const out=e.source===node.id;
  const other=graph.nodes.find(n=>n.id===(out?e.target:e.source));
  return other&&<button type="button" key={e.id} onClick={()=>go(other.id)}>{out?'Ir para ':'Voltar para '}{other.label}{e.port.startsWith('review-')?' · conferir saída':''}</button>
 })}
 {!graph.edges.some(e=>e.source===node.id||e.target===node.id)&&<p>Sem conexões locais no mapa.</p>}
 </div>;
}
