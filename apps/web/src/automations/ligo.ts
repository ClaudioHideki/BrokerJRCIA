import { automationNodePorts, AutomationGraphV1Schema, type AutomationGraphV1 } from '@jrc/contracts';

type SourceNode = { id:string; type:string; fields:string[]; position:{x:number;y:number} };
type Link = { id:string; source:string; target:string };
export type Diagram = { name:string; root:string; nodes:SourceNode[]; edges:Link[] };
const types = new Set('StartPoint Text Menu Group Form Human Script APIV2 Image Video EMAIL Conditional Redirect BotTransfer RdStationSubmitLead RdStationInput'.split(' '));
function check(ok:unknown): asserts ok {
  if (!ok) throw new Error('Mapa R2 inconsistente. Confira grupos, identificadores, tipos e ligações.');
}
function record(value:unknown):value is Record<string,unknown>{
  return !!value && typeof value==='object' && !Array.isArray(value);
}
function identifier(value:unknown):value is string{
  return typeof value==='string' && /^[a-f0-9]{24}$/.test(value);
}
function readNode(value:unknown,index:number):SourceNode{
  check(record(value) && identifier(value.id) && typeof value.type==='string' && types.has(value.type));
  check(Array.isArray(value.fields) && value.fields.every(x=>typeof x==='string'));
  const match=typeof value.xy==='string' && /^translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)$/.exec(value.xy);
  const x=match?Number(match[1]):index*300, y=match?Number(match[2]):0;
  check(Number.isFinite(x) && Number.isFinite(y));
  return {id:value.id,type:value.type,fields:value.fields,position:{x,y}};
}
export function parseLigo(content:string):Diagram[]{
  check(content.length<=2_000_000);
  const raw:unknown=JSON.parse(content.replace(/^\uFEFF/,''));
  check(Array.isArray(raw) && raw.length>0 && raw.length<=100);
  const graphs=raw.map((g:unknown,index)=>{
    check(record(g) && typeof g.bot==='string' && g.bot===raw[0].bot && typeof g.nav==='string');
    check(Array.isArray(g.nodes) && g.nodes.length<=150 && Array.isArray(g.edges) && g.edges.length<=300);
    const nodes=g.nodes.map(readNode), ids=new Set(nodes.map(n=>n.id));
    const roots=nodes.filter(n=>n.type==='StartPoint');
    check(ids.size===nodes.length && roots.length===1);
    const edges=g.edges.map((e:unknown)=>{
      check(Array.isArray(e) && identifier(e[0]) && typeof e[1]==='string');
      const m=/^Edge from ([a-f0-9]{24}) to ([a-f0-9]{24})$/.exec(e[1]);
      check(m && m[1] && m[2] && ids.has(m[1]) && ids.has(m[2]));
      return {id:e[0],source:m[1],target:m[2]};
    });
    check(new Set(edges.map(e=>e.id)).size===edges.length);
    const name=(index?g.nav.split('/').pop()?.trim():'Principal') || 'Grupo '+index;
    return {name:name.slice(0,100),root:roots[0]!.id,nodes,edges};
  });
  const groups=graphs.flatMap(g=>g.nodes.filter(n=>n.type==='Group').map(n=>n.id));
  check(new Set(graphs.map(g=>g.root)).size===graphs.length && new Set(groups).size===groups.length);
  const visited=new Set<string>([graphs[0]!.root]);
  for(const id of visited){
    const graph=graphs.find(g=>g.root===id);
    check(graph);
    for(const node of graph.nodes) if(node.type==='Group'){
      check(!visited.has(node.id)); visited.add(node.id);
    }
  }
  check(visited.size===graphs.length);
  return graphs;
}

// Preserve references without executable content. Unknown types and unmapped
// ports are intentionally rejected by validateAutomationGraph at publish time.
export function buildLigoDraft(g:Diagram,copyText:boolean):AutomationGraphV1{
  const minX=Math.min(...g.nodes.map(n=>n.position.x)), minY=Math.min(...g.nodes.map(n=>n.position.y));
  const nodes=g.nodes.map((n,index)=>{
    const position={x:n.position.x-minX+60,y:n.position.y-minY+60};
    const base={id:n.id,position,label:n.type+' '+(index+1)};
    if(n.type==='StartPoint')return {...base,type:'start',label:'Início',data:{}};
    const [,text,...labels]=n.fields;
    const literal=(s:string)=>!!s.trim() && !/\$\$|\{\{|https?:\/\/|authorization|bearer\s|api[_-]?key|password|token\s*[:=]/i.test(s);
    if(copyText && text && literal(text) && text.length<=4096){
      if(n.type==='Text' && !labels.length)return {...base,type:'message',data:{text}};
      if(n.type==='Menu' && labels.length>=2 && labels.length<=10 && labels.every(s=>literal(s)&&s.length<=120)){
        return {...base,type:'menu',data:{text,options:labels.map((label,i)=>({value:String(i+1),label}))}};
      }
    }
    return {...base,type:'unsupported',label:'Revisar · '+base.label,data:{sourceType:n.type,sourceGroup:g.root}};
  });
  const edges=g.edges.map((e,i)=>{
    const type=nodes.find(n=>n.id===e.source)?.type;
    const simple=(type==='start'||type==='message') && g.edges.filter(x=>x.source===e.source).length===1;
    return {...e,port:simple?'next':'review-'+(i+1)};
  });
  return AutomationGraphV1Schema.parse({nodes,edges});
}

export function mapMenuEdge(graph:AutomationGraphV1,id:string,port:string):AutomationGraphV1{
  const edge=graph.edges.find(e=>e.id===id);
  if(!edge || !/^review-\d+$/.test(edge.port) || !/^option-\d+$/.test(port))return graph;
  const node=graph.nodes.find(n=>n.id===edge.source);
  if(node?.type!=='menu'||!automationNodePorts(node).includes(port))return graph;
  if(graph.edges.some(e=>e.source===edge.source && e.port===port))return graph;
  return {...graph,edges:graph.edges.map(e=>e.id===id?{...e,port}:e)};
}
