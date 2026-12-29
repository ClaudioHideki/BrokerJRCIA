import {
  AutomationGraphV1Schema,DataJsonSchema,HttpQueryNodeConfigSchema,ResponseFieldsSchema,
  getDataNodeV2Schema,type FlowGraph,type FlowNode,
} from '@jrc/contracts';
import {planConnector,type ConnectorPlan} from './connector-contract.js';
import {supplierRule} from './connector-supplier.js';

type Result={next:FlowGraph|null;warnings:string[]};
type Selection={responseMode:'selected';timeoutMs:number};
const reject=(message:string):Result=>({next:null,warnings:[message]});
const unavailable='A configuração mudou ou está incompleta. Revise os campos antes de converter.';
const layoutLimit='O diagrama não comporta a consulta e os blocos de resposta. Libere espaço ou divida o fluxo.';

function samePlan(expected:ConnectorPlan,provided:ConnectorPlan){
 return DataJsonSchema.safeParse(provided).success&&provided?.mode==='read'&&
  provided.id===expected.id&&provided.operation===expected.operation&&provided.family===expected.family&&
  provided.target===expected.target&&Array.isArray(provided.errors)&&!provided.errors.length&&
  JSON.stringify(provided.body)===JSON.stringify(expected.body)&&
  JSON.stringify(provided.mappings)===JSON.stringify(expected.mappings);
}

// Never infer a new automatic loop from an old draft's continuation. Manual
// review remains possible for routes that return after a customer input.
function safeContinuation(graph:FlowGraph,source:string,target:string){
 const seen=new Set<string>(),pending=[target];
 while(pending.length){
  const id=pending.pop()!;
  if(id===source)return false;
  if(seen.has(id))continue;
  seen.add(id);
  const node=graph.nodes.find(n=>n.id===id);
  if(!node||node.type==='start'||node.type==='annotation')return false;
  for(const edge of graph.edges)if(edge.source===id)pending.push(edge.target);
 }
 return true;
}

function openPosition(nodes:FlowNode[],origin:FlowNode['position']){
 for(let i=0;i<1000;i++){
  const x=origin.x+(1+i%4)*320*(origin.x>98000?-1:1);
  const y=origin.y+Math.floor(i/4)*260*(origin.y>30000?-1:1);
  if(!nodes.some(n=>Math.abs(n.position.x-x)<290&&Math.abs(n.position.y-y)<220))return {x,y};
 }
 return null;
}

/** Builds one undoable, unpublished edit. No URL, credential, request or retry.
 * A POST receipt protects one outbox item, not a second business operation.
 * Until the adapter has durable per-tenant idempotency, refuse all writes. */
export function prepareConnectorHttp(graph:FlowGraph,nodeId:string,plan:ConnectorPlan,selection?:Selection):Result{
 const original=graph.nodes.find(n=>n.id===nodeId);
 if(original?.type!=='unsupported')return reject(unavailable);
 const current=planConnector(original.data);
 if(!current||current.errors.length)return reject(unavailable);
 if(current.mode==='write')return reject('A escrita exige idempotência persistente no serviço de destino. Mantenha o bloco em simulação.');
 if(current.mode!=='read'||!samePlan(current,plan))return reject(unavailable);

 const ids=new Set(graph.nodes.map(n=>n.id));
 if(ids.size!==graph.nodes.length||new Set(graph.edges.map(e=>e.id)).size!==graph.edges.length||
    graph.edges.some(e=>!ids.has(e.source)||!ids.has(e.target)))return reject('Confira os identificadores e os destinos do diagrama.');
 const {target,mappings}=current;
 const extraNodes=selection?1:4+mappings.length;
 if(graph.nodes.length+extraNodes>150||graph.edges.length+(selection?3:2*extraNodes-1)>300)return reject(layoutLimit);
 if(selection){
  if(selection.responseMode!=='selected'||!supplierRule(current))return reject(unavailable);
  if(!ResponseFieldsSchema.safeParse(mappings).success||!ResponseFieldsSchema.safeParse([{path:'status',target}]).success)
   return reject('Escolha de 1 a 16 campos simples e variáveis sem função reservada. A variável principal recebe o código HTTP.');
  if(!Number.isInteger(selection.timeoutMs)||selection.timeoutMs<100||selection.timeoutMs>30000)
   return reject('Informe um tempo limite inteiro entre 100 e 30.000 ms.');
 }

 // Keep raw output (including transport details on failure) separate from
 // public result variables. Paths are relative to the parsed success body.
 const prefix='consulta_'+crypto.randomUUID().replaceAll('-','')+'_';
 const data={
  httpConfigVersion:2,method:'POST',url:'',credentialId:'',headers:{},queryParameters:{},
  ...(selection?{responseMode:'selected',responseFields:mappings,target}:{responseMode:'body',target:prefix+'corpo'}),
  bodyJson:JSON.stringify(current.body),timeoutMs:selection?.timeoutMs??15000,maxResponseBytes:32768,retryAttempts:0,
 };
 // Check the actual write contract, allowing only the fields the operator must set.
 const checked=HttpQueryNodeConfigSchema.safeParse(data);
 if(checked.success||checked.error.issues.some(i=>!['url','credentialId','credentialRevision'].includes(String(i.path[0]))))
  return reject('O corpo da requisição não atende ao contrato de consulta HTTP.');

 const request:FlowNode={...original,type:'http',data};
 const nodes=graph.nodes.map(n=>n.id===nodeId?request:n);
 const edges:FlowGraph['edges']=[];
 const link=(source:string,port:string,targetId:string)=>edges.push({id:crypto.randomUUID(),source,port,target:targetId});
 const add=(type:string,label:string,config:FlowNode['data'])=>{
  const position=openPosition(nodes,original.position);
  if(!position)return null;
  const id=crypto.randomUUID();
  nodes.push({id,type,position,label,data:config});
  return id;
 };
 const stop=add('end','Interromper consulta sem confirmação',{});
 if(!stop)return reject(layoutLimit);
 link(nodeId,'unknown',stop);
 const outgoing=graph.edges.filter(e=>e.source===nodeId);
 if(selection){
  // Never infer a retry or a public message for an unconfirmed POST. Only
  // conclusive client errors use the author's existing failure branch.
  if(outgoing.length!==2||!outgoing.some(e=>e.port==='success')||!outgoing.some(e=>e.port==='error')
   ||!outgoing.every(e=>safeContinuation(graph,nodeId,e.target)))
   return reject('Ligue Sucesso e Falha a destinos válidos. Remova saídas antigas, repetidas ou que voltem à consulta.');
  link(nodeId,'server_error',stop);
  link(nodeId,'timeout',stop);
  const revised=graph.edges.map(e=>e.source===nodeId&&e.port==='error'?{...e,port:'client_error'}:e);
  const next={nodes,edges:[...revised,...edges]};
  if(!AutomationGraphV1Schema.safeParse(next).success)return reject(layoutLimit);
  return {next,warnings:[
   'Selecione a credencial e o endereço HTTPS de um adaptador autorizado para consultas desta empresa.',
   'Sucesso mantém o destino escolhido. Falha recebe erros 4xx confirmados, exceto 408.',
   'HTTP 202, 408, 5xx ou retorno incompleto exigem conferência. As demais saídas de falha vão para Encerrar, sem nova tentativa.',
  ]};
 }
 let tail=nodeId;
 const append=(type:'json-parse'|'expression'|'data-pick'|'data-rename'|'data-set'|'data-merge',label:string,values:FlowNode['data'])=>{
  const config={configVersion:2,errorVariable:prefix+'erro',...values};
  if(!getDataNodeV2Schema(type).safeParse(config).success)return false;
  const id=add(type,label,config);
  if(!id)return false;
  link(tail,'success',id);
  link(id,'error',stop);
  tail=id;
  return true;
 };
 const parsed=prefix+'json';
 if(!append('json-parse','Ler resposta em JSON',{source:data.target,target:parsed}))return reject(layoutLimit);
 if(mappings.length){
  // Validate every required path before the first FIELD assignment. Do not
  // read from the flattened pick output, since its keys may contain dots.
  const keys=[...new Set(mappings.map(m=>m.path))];
  if(!append('data-pick','Conferir campos da resposta',{source:parsed,target:data.target,keys})||
     !append('data-rename','Guardar resposta validada',{source:parsed,target}))return reject(layoutLimit);
  for(const item of mappings){
   if(!append('expression','Extrair '+item.target,{source:target,operation:'FIELD',field:item.path,target:item.target}))
    return reject('Confira os caminhos e as variáveis de saída.');
  }
 }else{
  // Typed merge accepts only plain JSON objects. An empty first operand
  // preserves every provider field and rejects scalars before writing target.
  if(!append('data-set','Preparar objeto de resposta',{target:data.target,valueSource:{kind:'LITERAL',value:{}}})||
     !append('data-merge','Conferir e guardar resposta',{sources:[data.target,parsed],target}))return reject(layoutLimit);
 }

 const successes=outgoing.filter(e=>e.port==='success');
 const safe=successes.length===1&&safeContinuation(graph,nodeId,successes[0]!.target);
 const reserved=new Set(outgoing.map(e=>e.port)),kept=new Set<string>();
 let ordinal=1;
 const revised=graph.edges.map(edge=>{
  if(edge.source!==nodeId)return edge;
  if(safe&&edge.port==='success')return {...edge,source:tail};
  let port=edge.port;
  if(!/^review-\d+$/.test(port)||kept.has(port)){
   while(reserved.has('review-'+ordinal))ordinal++;
   port='review-'+ordinal++;
  }
  kept.add(port);
  return {...edge,port};
 });
 const next={nodes,edges:[...revised,...edges]};
 if(!AutomationGraphV1Schema.safeParse(next).success)return reject(layoutLimit);
 const warnings=[
  'Escolha o endereço HTTPS autorizado do n8n e a credencial da empresa. A integração precisa aceitar somente consultas.',
  'O adaptador deve retornar um objeto JSON em HTTP 2xx e indicar falhas com 4xx ou 5xx. Confira as saídas de erro e tempo limite.',
  'A leitura inválida ou o resultado desconhecido encerram este fluxo. Uma entrega incerta requer conferência manual, sem reenvio.',
 ];
 if(!safe)warnings.push('Defina a continuação após o último bloco de leitura da resposta.');
 if(kept.size)warnings.push('Revise as ligações anteriores ('+kept.size+'). Associe cada destino à saída correta antes de publicar.');
 return {next,warnings};
}
