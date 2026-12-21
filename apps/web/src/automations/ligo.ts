import { automationNodePorts, AutomationGraphV1Schema, type AutomationGraphV1 } from '@jrc/contracts';

type SourceNode = { id:string; type:string; fields:string[]; position:{x:number;y:number} };
type Link = { id:string; source:string; target:string };
export type Diagram = { name:string; root:string; nodes:SourceNode[]; edges:Link[] };
const literal=(s:string)=>!!s.trim() && !/\$\$|\{\{|https?:\/\/|authorization|bearer\s|api[_-]?key|password|token\s*[:=]/i.test(s);
const types = new Set('StartPoint Nps Text Menu Group Form Human Script APIV2 Image Video EMAIL Conditional Redirect BotTransfer RdStationSubmitLead RdStationInput'.split(' '));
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
  if(!edge || !/^review-\d+$/.test(edge.port) || !/^(option-\d+|timeout|exhausted)$/.test(port))return graph;
  const node=graph.nodes.find(n=>n.id===edge.source);
  if(node?.type!=='menu'||!automationNodePorts(node).includes(port))return graph;
  if(graph.edges.some(e=>e.source===edge.source && e.port===port))return graph;
  return {...graph,edges:graph.edges.map(e=>e.id===id?{...e,port}:e)};
}

export type ReviewRule={variavel:string;operador:string;valor:string;id_destino?:string|null;ordem?:number}
export type ReviewCondition={id:string;group:string;routes:ReviewRule[]}
export function readConditions(content:string,maps:Diagram[]):ReviewCondition[]{
 check(content.length<=2000000)
 const items:unknown=JSON.parse(content.replace(/^\uFEFF/,''))
 check(Array.isArray(items)&&items.length<=2000)
 const result:ReviewCondition[]=[]
 maps.forEach((diagram,index)=>{
  for(const n of diagram.nodes.filter(node=>node.type==='Conditional')){
   const matches=items.filter(i=>record(i)&&i.id===n.id&&i.diagrama===index&&i.tipo==='Conditional')
   check(matches.length===1)
   const item=matches[0]
   check(Array.isArray(item.comparacoes)&&item.quantidade===item.comparacoes.length&&item.quantidade<=100)
   const routes=item.comparacoes.map((r:unknown,i:number)=>{
    check(record(r)&&r.ordem===i+1&&typeof r.variavel==='string'&&typeof r.valor==='string'&&typeof r.operador==='string'&&['==','!=','contém','>'].includes(r.operador))
    const target=r.id_destino
    check(target==null||identifier(target)&&diagram.edges.some(e=>e.source===n.id&&e.target===target))
    return {variavel:r.variavel,valor:r.valor,operador:r.operador,ordem:i+1,id_destino:target??null}
   })
   result.push({id:n.id,group:diagram.root,routes})
  }
 })
 return result
}
// Only review one decision. Never execute a legacy script or assume a default edge.
export function decideLigo(routes:ReviewRule[],values:Record<string,unknown>){
 const hits:ReviewRule[]=[]
 for(const route of routes){
  const v=values[route.variavel]
  if(!Object.hasOwn(values,route.variavel)||!['string','number','boolean'].includes(typeof v))return {status:'missing'}
  const a=String(v),b=route.valor
  let yes=false
  switch(route.operador){
   case '==':yes=a===b;break
   case '!=':yes=a!==b;break
   case 'contém':yes=a.includes(b);break
   case '>':
    if(![a,b].every(x=>x.trim()&&Number.isFinite(Number(x))))return {status:'invalid'}
    yes=Number(a)>Number(b);break
   default:return {status:'invalid'}
  }
  if(yes)hits.push(route)
 }
 if(hits.length>1)return {status:'ambiguous'}
 if(!hits.length)return {status:'review_escape'}
 return hits[0]!.id_destino?{status:'matched',to:hits[0]!.id_destino}:{status:'unresolved'}
}

const normalizeKeyword=(s:string)=>s.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}+/gu,'')
export function readRules(content:string,maps:Diagram[]){
 check(content.length<=500000)
 const raw:unknown=JSON.parse(content.replace(/^\uFEFF/,''))
 check(Array.isArray(raw)&&raw.length<=100)
 return raw.map((item:unknown)=>{
 check(record(item)&&typeof item.regra==='string'&&item.regra.length<=10000&&Array.isArray(item.valores)&&Array.isArray(item.restricoes)&&item.restricoes.every(x=>typeof x==='boolean'))
 const [kind,...tokens]=item.regra.split(/\r?\nExecutar ação/)[0]!.split(/\r?\n/)
 check(kind==='Tempo de inatividade'||kind==='Ao receber a(s) palavra(s)')
 const id=item.regra.trim().match(/\b[a-f0-9]{24}$/)?.[0]
 const targets=id?maps.flatMap((map,diagram)=>map.nodes.filter(n=>n.id===id).map(n=>({diagram,id:n.id}))):[]
 let seconds:number|null=null
 if(kind==='Tempo de inatividade'){
 const value=item.valores[0]
 check(typeof value==='string'&&/^\d\d:[0-5]\d:[0-5]\d$/.test(value))
 seconds=value.split(':').reduce((total,part)=>total*60+Number(part),0)
 }
 return {labels:seconds===null?[...new Set(tokens.map(word=>word.trim()).filter(Boolean))]:[],words:seconds===null?[...new Set(tokens.map(normalizeKeyword).filter(Boolean))]:[],seconds,targets,restricted:item.restricoes.some(Boolean)}
 })
}
export function reviewKeyword(rules:ReturnType<typeof readRules>,value:string){
 const word=normalizeKeyword(value)
 if(!word)return 'none'
 const matches=rules.filter(r=>r.words.includes(word))
 if(!matches.length)return 'none'
 if(matches.some(r=>r.restricted))return 'restricted'
 if(matches.length>1||matches[0]!.targets.length>1)return 'ambiguous'
 return matches[0]!.targets.length?'matched':'unresolved'
}

export type LigoChoice={condition:ReviewCondition;escape:string;field:string;value:string}
export function canAdapt(condition:ReviewCondition,edges:Diagram['edges']){
 const route=condition.routes[0]
 const outgoing=edges.filter(e=>e.source===condition.id)
 return condition.routes.length===1 && !!route?.id_destino && ['==','!='].includes(route.operador)
   && outgoing.length===2 && new Set(outgoing.map(e=>e.target)).size===2
   && outgoing.some(e=>e.target===route.id_destino)
}
export function validLiteral(field:string,value:string){
 return /^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(field)
  && !Object.hasOwn(Object.prototype,field) && field!=='prototype'
  && !!value.trim() && value.length<=120 && !/[{}$\r\n]/.test(value)
}
export function applyChoice(graph:AutomationGraphV1,{condition,escape,field,value}:LigoChoice):AutomationGraphV1{
 const {id,group,routes}=condition,route=routes[0]
 const source=graph.nodes.find(n=>n.id===id)
 check(source?.type==='unsupported'&&source.data.sourceGroup===group&&source.data.sourceType==='Conditional')
 check(canAdapt(condition,graph.edges)&&route&&route.id_destino!==escape&&validLiteral(field,value))
 const outgoing=graph.edges.filter(e=>e.source===id)
 check(outgoing.some(e=>e.target===escape)&&outgoing.every(e=>/^review-\d+$/.test(e.port)&&graph.nodes.some(n=>n.id===e.target)))
 const data={field,value,operator:route.operador==='=='?'equals':'not_equals'}
 return AutomationGraphV1Schema.parse({
  nodes:graph.nodes.map(n=>n.id===id?{...n,label:'Condição · '+field,type:'condition',data}:n),
  edges:graph.edges.map(e=>e.source===id?{...e,port:e.target===route.id_destino?'yes':'no'}:e),
 })
}

export type ApiMethod='GET'|'POST'|'PUT'|'PATCH'
export function readApiInventory(content:string,maps:Diagram[]){
 check(content.length<=2_000_000)
 const raw:unknown=JSON.parse(content.replace(/^\uFEFF/,''))
 check(Array.isArray(raw)&&raw.length<=5000)
 const ids=maps.flatMap(m=>m.nodes.filter(n=>n.type==='APIV2').map(n=>n.id))
 const valid=new Set(ids)
 check(ids.length>0&&ids.length===valid.size)
 const methods=new Map<string,ApiMethod>()
 for(const row of raw){
  if(!record(row)||row.tipo!=='APIV2'||!identifier(row.id)||!valid.has(row.id))continue
  const method=row.metodo
  check(!methods.has(row.id)&&(method==='GET'||method==='POST'||method==='PUT'||method==='PATCH'))
  methods.set(row.id,method)
 }
 check(methods.size===valid.size)
 return methods
}
export function apiDraft(id:string,method:ApiMethod){
 return {type:'http',label:'API v2 · '+method,data:{method,url:'',credentialId:'',queryParameters:{},target:identifier(id)?'api_'+id:'http.result',timeoutMs:15000,maxResponseBytes:32768,retryAttempts:0,
   ...(method==='GET'?{httpConfigVersion:1}:{httpConfigVersion:2,headers:{},bodyJson:'{}'})}}
}
export function adaptApiMethods(graph:AutomationGraphV1,methods:ReadonlyMap<string,ApiMethod>){
 if(!methods.size)return graph
 return AutomationGraphV1Schema.parse({...graph,nodes:graph.nodes.map(node=>{
  const method=methods.get(node.id)
  if(node.type!=='unsupported'||node.data.sourceType!=='APIV2'||!method)return node
  return {...node,...apiDraft(node.id,method)}
 })})
}

// Only visible directed edges. A redirect, a global trigger or a script can
// still enter components for which no path from StartPoint was drawn.
export function reviewTopology(d:Diagram){
 const next=new Map(d.nodes.map(n=>[n.id,[] as string[]]))
 for(const edge of d.edges)next.get(edge.source)!.push(edge.target)
 const routes=new Map([[d.root,[d.root]]])
 for(const [id,path] of routes)for(const to of next.get(id)!){
   if(!routes.has(to))routes.set(to,[...path,to])
 }
 // Diagrams are bounded to 150 nodes. Include detached cycles and self loops.
 const cycles:string[]=[],unreached:string[]=[]
 for(const {id} of d.nodes){
   if(!routes.has(id))unreached.push(id)
   const seen=new Set(next.get(id))
   for(const item of seen){
     if(item===id){cycles.push(id);break}
     for(const to of next.get(item)!)seen.add(to)
   }
 }
 return {routes,unreached,cycles}
}

function localMenu(text:string,variable:string,labels:string[]){
 return {menuConfigVersion:2,choiceStorage:'NUMBER',variable,text,maxAttempts:3,timeoutSeconds:300,
 errorMessage:'Opção inválida. Responda com o número da opção.',
 options:labels.map((label,i)=>({value:String(i+1),label}))}
}
export function makeSurvey(){
 return localMenu('Como você avalia o atendimento?','nota',['Muito ruim','Ruim','Regular','Bom','Muito bom'])
}

// No source edges, actions, expressions or destinations are reused here.
export function prepareMenuRoute(source:SourceNode):AutomationGraphV1{
 const labels=source.fields.slice(2).map(x=>x.trim())
 check(source.type==='Menu'&&labels.length>=2&&labels.length<=10&&labels.every(x=>x.length<=120&&literal(x)&&!/[{}\r\n]/.test(x)))
 const data=localMenu('Ensaio local. Escolha uma opção.','escolha',labels)
 const outcomes=[...labels.map((_,i)=>['option-'+(i+1),'Opção '+(i+1)+' selecionada.']),['exhausted','Limite de tentativas atingido.'],['timeout','Tempo esgotado.']] as [string,string][]
 const y=100*(outcomes.length-1)+60
 const node=(id:string,type:string,label:string,x:number,y:number,data:Record<string,unknown>={})=>({id,type,label,position:{x,y},data})
 const edge=(source:string,target:string,port='next')=>({id:source+'-'+port,source,target,port})
 return AutomationGraphV1Schema.parse({
 nodes:[node('start','start','Início',60,y),node('menu','menu','Ensaio de menu',380,y,data),
 ...outcomes.map(([port,text],i)=>node('result-'+port,'message',text,700,60+i*200,{text:text+' Fim do ensaio.'})),node('end','end','Fim',1020,y)],
 edges:[edge('start','menu'),...outcomes.flatMap(([port])=>[edge('menu','result-'+port,port),edge('result-'+port,'end')])]
 })
}
