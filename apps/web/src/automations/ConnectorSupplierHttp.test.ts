import {expect,it} from 'vitest';
import {validateAutomationGraph,type FlowGraph,type FlowNode} from '@jrc/contracts';
import {readBlockDraft} from './block-draft.js';
import {supplierRule} from './connector-supplier.js';
import {connectorExample,planConnector} from './connector-contract.js';
import {prepareConnectorHttp} from './connector-http.js';

// Independent list of read-only adapter operations, in catalog order.
const queries=[
  [38,'vtex.category.list'],[40,'vtex.cart.items'],[41,'vtex.catalog.list'],[43,'vtex.product.search'],
  [45,'zendesk.ticket.list'],[46,'zendesk.ticket.get'],[47,'zendesk.comment.list'],
  [52,'jira.project.list'],[53,'jira.issue_type.list'],[54,'jira.status.list'],[55,'jira.ticket.list'],
  [56,'jira.ticket.get'],[57,'jira.priority.list'],[58,'jira.comment.list'],
  [65,'glpi.ticket.list'],[66,'glpi.ticket.get'],[67,'glpi.comment.list'],[70,'glpi.group.list'],
  [73,'topdesk.ticket.get'],[74,'topdesk.ticket.list'],[75,'topdesk.category.list'],[76,'topdesk.group.list'],
  [79,'topdesk.interaction.list'],[80,'topdesk.attachment.list'],[82,'topdesk.requester.validate'],
] as const;
const node=(id:string,type:string,data:FlowNode['data']={}):FlowNode=>({id,type,label:id,position:{x:0,y:0},data});
const edge=(source:string,port:string,target:string)=>({id:source+port,source,port,target});
function sample(number=46){
  const data=connectorExample('JRC-0'+number),draft=readBlockDraft(data)!;
  if(number!==62)draft.groups.outputs=[
    {id:'status',values:{path:'data.status',target:'estado'}},
    {id:'count',values:{path:'count',target:'quantidade'}},
  ];
  const graph:FlowGraph={
    nodes:[node('inicio','start'),node('consulta','unsupported',data),node('certo','end'),node('falha','end')],
    edges:[edge('inicio','next','consulta'),edge('consulta','success','certo'),edge('consulta','error','falha')],
  };
  const prepare=(timeoutMs=8500)=>prepareConnectorHttp(graph,'consulta',planConnector(data)!,{responseMode:'selected',timeoutMs});
  return {graph,draft,prepare};
}

it.each(queries)('converts JRC-0%i to a filtered %s and exercises the actual engine without transport',async(number,operation)=>{
  const {graph,draft,prepare}=sample(number);
  draft.groups.inputs=[{id:'custom',values:{key:'codigo',value:'{{pedido}}'}}];
  const initial=structuredClone(graph);
  const {next}=prepare();
  expect(graph).toEqual(initial);
  expect(next).not.toBeNull();
  const request=next!.nodes.find(n=>n.id==='consulta')!;
  expect(request).toMatchObject({type:'http',data:{
    httpConfigVersion:2,method:'POST',responseMode:'selected',headers:{},queryParameters:{},
    url:'',credentialId:'',timeoutMs:8500,retryAttempts:0,target:'resultado',
    responseFields:[{path:'data.status',target:'estado'},{path:'count',target:'quantidade'}],
  }});
  expect(JSON.parse(String(request.data.bodyJson))).toMatchObject({operation,blockId:'JRC-0'+number,extra:{codigo:'{{pedido}}'}});
  expect(request.data).not.toHaveProperty('credentialRevision');
  expect(validateAutomationGraph(next).map(d=>d.field).sort()).toEqual(['data.credentialId','data.credentialRevision','data.url']);
  expect(next!.edges.find(e=>e.id==='consultaerror')).toMatchObject({port:'client_error',target:'falha'});
  const stop=next!.edges.find(e=>e.port==='unknown')!.target;
  expect(next!.nodes.find(n=>n.id===stop)?.type).toBe('end');
  for(const port of ['server_error','timeout'])expect(next!.edges.find(e=>e.port===port)?.target).toBe(stop);

  // Simulation takes the event directly. Never install a destination, credentials or a dispatcher.
  const path='../../../api/src/modules/automations/simulation.ts';
  const {simulateConversation}=await import(/* @vite-ignore */ path);
  const simulate=(outcome:string,status?:number,body?:string)=>simulateConversation(
    {automationId:'local',version:1,runtimeStateVersion:2,graph:next},
    {text:'Teste',events:[{type:'HTTP_RESPONSE',nodeId:'consulta',outcome,...(status?{status,body}:{})}]},
    async()=>{throw Error('NO_SUBFLOW')});
  const ok=await simulate('success',200,'{"data":{"status":false},"count":0,"extra":"omitido"}');
  expect(ok.trace.at(-1)?.nodeId).toBe('certo');
  expect(ok.state.variables).toMatchObject({estado:false,quantidade:0,resultado:200});
  expect(JSON.stringify(ok.state.variables)).not.toContain('omitido');
  const denied=await simulate('client_error',403,'{"private":"omitido"}');
  expect(denied.trace.at(-1)?.nodeId).toBe('falha');
  expect(denied.state.variables.resultado).toBe(403);
  expect(denied.state.variables).not.toHaveProperty('estado');
  expect(JSON.stringify(denied.state.variables)).not.toContain('omitido');
  for(const [outcome,status,body] of [
    ['success',200,'{"data":{"status":1}}'],['success',200,'{"data":{"status":[]},"count":1}'],
    ['success',202,'{"data":{"status":true},"count":1}'],['server_error',503,'{}'],
    ['client_error',408,'{}'],['timeout'],['unknown'],
  ] as const){
    const result=await simulate(outcome,status,body);
    expect(result.status).toBe('WAITING');
    expect(result.trace.at(-1)?.output).toMatchObject({outcome:'unknown',pending:true});
    expect(result.effects).toHaveLength(1);
    expect(result.state.variables).not.toHaveProperty('estado');
  }
});

it('refuses ambiguous routes, invalid projections and unsupported deadlines without falling back to a raw response',()=>{
  for(const change of ['missing','stale','duplicate','cycle','start','empty','overflow','reserved','status']){
    const {graph,draft,prepare}=sample();
    if(change==='missing')graph.edges.pop();
    if(change==='stale')graph.edges.push(edge('consulta','review-1','falha'));
    if(change==='duplicate')graph.edges.push({...edge('consulta','success','falha'),id:'other'});
    if(change==='cycle')graph.edges[1]!.target='consulta';
    if(change==='start')graph.edges[2]!.target='inicio';
    if(change==='empty')draft.groups.outputs=[];
    if(change==='overflow')draft.groups.outputs=Array.from({length:17},(_,i)=>({id:'s'+i,values:{path:'f'+i,target:'v'+i}}));
    if(change==='reserved')draft.groups.outputs![0]!.values.target='preferenciaResposta';
    if(change==='status')draft.values.variable='preferenciaResposta';
    const before=structuredClone(graph);
    expect(prepare().next,change).toBeNull();
    expect(graph).toEqual(before);
  }
  for(const timeout of [0,99,30001,101.5])expect(sample().prepare(timeout).next).toBeNull();
});
it('keeps every mutation and local operation out of filtered API v2 even with a forged mode',()=>{
  for(let i=36;i<=82;i++){
    if(queries.some(([number])=>number===i))continue;
    const {graph}=sample(i);
    const plan=planConnector(graph.nodes[1]!.data)!;
    expect(plan.errors).toEqual([]);
    expect(prepareConnectorHttp(graph,'consulta',{...plan,mode:'read'},{responseMode:'selected',timeoutMs:1000}).next,i.toString()).toBeNull();
  }
});

it('persists each suggested parameter under extra without shadowing required fields or leaking mapping names',()=>{
  for(let i=36;i<=82;i++){
    if(i===62)continue;
    const {graph,draft}=sample(i);
    const data=graph.nodes[1]!.data,initial=planConnector(data)!;
    const [key]=supplierRule(initial)!.parameter;
    draft.groups.inputs=[{id:'extra',values:{key,value:'{{referencia}}'}}];
    const saved=planConnector(JSON.parse(JSON.stringify(data)))!;
    expect(saved.errors,initial.operation).toEqual([]);
    expect(saved.body).toEqual({...initial.body,extra:{[key]:'{{referencia}}'}});
    draft.groups.inputs.push({id:'another',values:{key:key.toUpperCase(),value:'LAB'}});
    expect(planConnector(data)?.body).toEqual({});
  }
});

it.each([
  [36,'product','{{produto}}','{{produto}}'],[37,'product','SKU','SKU'],[40,'product','{{produto}}','{{produto}}'],
  [41,'details','Sim',true],[43,'details','Não',false],
] as const)('keeps the reviewed VTEX option on JRC-0%i while preserving all original inputs',(number,key,value,expected)=>{
  const {graph,draft,prepare}=sample(number);
  const data=graph.nodes[1]!.data,initial=planConnector(data)!;
  data.draftOptionsV1={id:initial.id,values:{[key]:value},groups:{}};
  const before=structuredClone(graph),review=planConnector(data)!;
  expect(review).toMatchObject({errors:[],body:{inputs:{[key]:expected}}});
  expect(review.body.inputs).toMatchObject(initial.body.inputs as Record<string,unknown>);
  if(number===36||number===37)expect(prepare().next).toBeNull();
  else{
    const request=prepare().next!.nodes.find(node=>node.id==='consulta')!;
    expect(JSON.parse(String(request.data.bodyJson))).toEqual(review.body);
  }
  expect(graph).toEqual(before);
  draft.groups.inputs=[{id:'x',values:{key,value:'conflito'}}];
  expect(planConnector(data)?.body).toEqual({});
  expect(prepare().next).toBeNull();
});

it('rejects unsupported VTEX messages, injected fields and unsafe product references before any conversion',()=>{
  for(const [number,values] of [[38,{all:'Todos'}],[41,{details:'Sim',menu:'Confira'}],[43,{heading:'Lista'}],
    [40,{product:'{{token}}'}],[40,{product:' '}],[40,{product:'{{produto}}',unknown:'x'}]] as const){
    const {graph}=sample(number);
    const data=graph.nodes[1]!.data,prior=planConnector(data)!;
    data.draftOptionsV1={id:prior.id,values,groups:{}};
    expect(prepareConnectorHttp(graph,'consulta',prior,{responseMode:'selected',timeoutMs:1000}).next).toBeNull();
    expect(planConnector(data)?.body??{}).toEqual({});
  }
});
it('maps checkout and total only on the simulated receipt and rejects collisions',()=>{
  const {graph,prepare,draft}=sample(42);
  const data=graph.nodes[1]!.data,before=planConnector(data)!;
  data.draftOptionsV1={id:'JRC-042',values:{checkout:'link_teste',total:'total_teste'},groups:{}};
  const mapped=planConnector(data)!;
  expect(mapped.body).toEqual(before.body);
  expect(mapped.mappings).toEqual([...before.mappings,{path:'data.checkout',target:'link_teste'},{path:'data.total',target:'total_teste'}]);
  expect(prepare().next).toBeNull();
  draft.groups.outputs!.push({id:'dup',values:{path:'data.other',target:'total_teste'}});
  expect(planConnector(data)?.body).toEqual({});
});
