import type {AutomationDefinitionV1 as Bot} from '@jrc/contracts';
import {buildLigoDraft,type Diagram} from './ligo.js';

export const blockNames:Record<string,string>={
 StartPoint:'Início',Group:'Grupo',Text:'Mensagem',Script:'Script',APIV2:'API v2',Human:'Atendimento humano',
 Conditional:'Condição',EMAIL:'E-mail',Redirect:'Redirecionamento',Menu:'Menu',Video:'Vídeo',Image:'Imagem',Form:'Formulário',Nps:'Pesquisa'
};
export type Branch={item:Bot;depth:number};
export const entryId=(item:Bot)=>item.draft.graph.nodes.find(n=>n.type==='start')?.id;
export function diagramFamily(items:Bot[],active:Bot):Branch[]{
 const standalone=[{item:active,depth:0}];
 const roots=new Map<string,Bot[]>(), parents=new Map<string,Bot[]>();
 for(const item of items){
  if(item.organizationId!==active.organizationId||item.lifecycleStatus==='ARCHIVED')continue;
  const key=entryId(item);
  if(!key)continue;
  roots.set(key,[...(roots.get(key)??[]),item]);
  for(const node of item.draft.graph.nodes){
   if(node.type==='unsupported'&&node.data.sourceType==='Group'&&node.data.sourceGroup===key)
    parents.set(node.id,[...(parents.get(node.id)??[]),item]);
  }
 }
 const seen=new Set<string>();
 let top=active;
 while(true){
  const key=entryId(top);
  if(!key||roots.get(key)?.length!==1||seen.has(key))return standalone;
  seen.add(key);
  const parent=parents.get(key);
  if(!parent)break;
  if(parent.length!==1)return standalone;
  top=parent[0]!;
 }
 const entries:Branch[]=[];
 function visit(item:Bot,depth:number):boolean{
  if(depth>=100||entries.some(e=>e.item.id===item.id))return false;
  entries.push({item,depth});
  return item.draft.graph.nodes.every(n=>{
   if(n.type!=='unsupported'||n.data.sourceType!=='Group')return true;
   const children=roots.get(n.id);
   return children?.length===1&&parents.get(n.id)?.length===1&&visit(children[0]!,depth+1);
  });
 }
 return visit(top,0)&&entries.some(e=>e.item.id===active.id)?entries:standalone;
}

// Structural review only. Scripts, endpoints, media URLs, form values and
// conversation bodies never become executable configuration.
export function reviewGraph(d:Diagram,all:Diagram[]){
 const short=(value:string|undefined)=>value&&value.length<=65&&/^[\p{L}\p{M} _.,!?()-]+$/u.test(value)&&
  !/senha|passw|token|secret|auth|chave|credencial|api.?key/i.test(value)?value.trim():'';
 const graph=buildLigoDraft({...d,nodes:d.nodes.map(n=>{
  if(n.type!=='Menu')return {...n,fields:[]};
  const options=n.fields.slice(2).map((v,i)=>short(v)||'Opção '+(i+1));
  return {...n,fields:['','Escolha uma opção',...options]};
 })},true);
 graph.nodes.forEach((node,i)=>{
  const src=d.nodes[i]!;
  const name=src.type==='Group'?all.find(g=>g.root===src.id)?.name:short(src.fields[0]);
  node.label=(src.type==='StartPoint'?'Início':name||((blockNames[src.type]??src.type)+' '+(i+1))).slice(0,70);
 });
 // Keep the source order and coordinates unless two cards would overlap.
 const placed:{x:number;y:number;bottom:number}[]=[];
 for(const node of graph.nodes){
  const height=node.type==='menu'&&Array.isArray(node.data.options)?180+node.data.options.length*25:152;
  const {x}=node.position;
  let {y}=node.position;
  for(const box of placed.filter(b=>Math.abs(x-b.x)<240).sort((a,b)=>a.y-b.y)){
   if(y<box.bottom&&y+height>box.y)y=box.bottom;
  }
  node.position.y=y;
  placed.push({x,y,bottom:y+height});
 }
 return graph;
}
