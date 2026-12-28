import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {automationNodePorts,validateAutomationGraph} from '@jrc/contracts';
import {hashIdempotencyRequest} from '../../apps/api/src/modules/instances/idempotency.ts';
import {readBlockDraft} from '../../apps/web/src/automations/block-draft.ts';
import {connectorExample,planConnector} from '../../apps/web/src/automations/connector-contract.ts';
import {prepareConnectorHttp} from '../../apps/web/src/automations/connector-http.ts';
import {buildConnectorLab} from './flow-connector-lab.mjs';

// Deliberately small test doubles, not production vendor clients. This function
// and respondLab are also shipped verbatim to a credential-free n8n Code node.
export function projectLabResult(op,raw){
 if(!raw||typeof raw!=='object'||raw.error||raw.errors)return null;
 function ticket(id,status){
  if(!(typeof id==='string'||Number.isSafeInteger(id))||!String(id).trim()||
   !(typeof status==='string'&&status.trim()||Number.isSafeInteger(status)))return null;
  return {data:{reference:String(id),status},count:1};
 }
 function list(items,key='id'){
  if(!Array.isArray(items)||items.some(r=>!r||!(Number.isSafeInteger(r[key])||typeof r[key]==='string'&&r[key].trim())))return null;
  return {data:{reference:items.length?String(items[0][key]):'',status:items.length>0},count:items.length};
 }
 switch(op){
  case 'zendesk.ticket.get':return ticket(raw.ticket?.id,raw.ticket?.status);
  case 'jira.ticket.get':return ticket(raw.key,raw.fields?.status?.name);
  case 'glpi.ticket.get':return ticket(raw.id,raw.status);
  case 'topdesk.ticket.get':return ticket(raw.number,raw.processingStatus?.name);
  case 'vtex.cart.items':return list(raw.items);
  case 'vtex.catalog.list':case 'vtex.product.search':return list(raw,'productId');
  case 'jira.ticket.list':return list(raw.issues,'key');
  case 'zendesk.ticket.list':return list(raw.tickets);
  case 'jira.comment.list':case 'zendesk.comment.list':return list(raw.comments);
  case 'jira.priority.list':case 'jira.project.list':return list(raw.values);
  case 'ai.files.search':return list(raw.data);
  case 'webchat.contact.lookup':case 'whatsapp.contact.lookup':return list(raw.contacts);
  case 'topdesk.requester.validate':case 'topdesk.interaction.list':case 'topdesk.attachment.list':
  case 'topdesk.ticket.list':case 'topdesk.category.list':case 'topdesk.group.list':
  case 'glpi.ticket.list':case 'glpi.comment.list':case 'glpi.group.list':
  case 'jira.issue_type.list':case 'jira.status.list':case 'vtex.category.list':return list(raw);
  default:return null;
 }
}

export function respondLab(input,expected,project){
 const deny={ok:false};
 if(!input||Object.keys(input).sort().join()!=='events,run,suite'||input.run!==expected.run||
   input.suite!==expected.suite||!Array.isArray(input.events)||input.events.length!==58)return deny;
 const results=[];
 for(const [i,event] of input.events.entries()){
  const model=expected.events[i];
  if(JSON.stringify(event)!==JSON.stringify(model))return deny;
  const {operation}=model.body;
  if(model.key){
   results.push({operation,receipt:{operation,key:model.key,requestHash:model.requestHash,
     reference:'LAB-'+i,status:'CONFIRMED'}});
   continue;
  }
  const row={id:i+1,key:'HML-'+i,productId:String(i+1)},items=[row];
  const fixtures={
   'zendesk.ticket.get':{ticket:{id:i+1,status:'open'}},
   'jira.ticket.get':{key:row.key,fields:{status:{name:'Open'}}},
   'glpi.ticket.get':{id:i+1,status:2},
   'topdesk.ticket.get':{number:row.key,processingStatus:{name:'New'}},
   'vtex.cart.items':{items:[]},'jira.ticket.list':{issues:items},'zendesk.ticket.list':{tickets:items},
   'zendesk.comment.list':{comments:items},'jira.comment.list':{comments:items},
   'jira.priority.list':{values:items},'jira.project.list':{values:items},
   'ai.files.search':{data:items},'whatsapp.contact.lookup':{contacts:[]},'webchat.contact.lookup':{contacts:items}
  };
  const response=project(operation,fixtures[operation]??items);
  if(!response||project(operation,{error:true})!==null)return deny;
  results.push({operation,response});
 }
 return {ok:true,run:expected.run,results};
}

const node=(id,type,data={})=>({id,label:id,position:{x:0,y:0},type,data});
const edge=(source,port,target)=>({id:source+'-'+port,source,port,target});
function query(id){
 const data=connectorExample(id),draft=readBlockDraft(data);
 draft.groups.outputs=[{id:'status',values:{path:'data.status',target:'estado'}},{id:'count',values:{path:'count',target:'quantidade'}}];
 draft.groups.inputs=[{id:'lab',values:{key:'origem',value:'{{message}}'}}];
 const plan=planConnector(data);
 assert.deepEqual(plan.errors,[]);
 const original={nodes:[node('start','start'),node('query','unsupported',data),node('accepted','variable',{variable:'fim',value:'OK'}),node('end','end')],
  edges:[edge('start','next','query'),edge('query','success','accepted'),edge('accepted','next','end')]};
 const graph=prepareConnectorHttp(original,'query',plan).next;
 const io=graph.nodes.find(n=>n.id==='query');
 assert(!io.data.credentialId&&!io.data.url&&io.data.retryAttempts===0);
 Object.assign(io.data,{url:'https://example.invalid/query',credentialId:randomUUID(),credentialRevision:1});
 for(const port of automationNodePorts(io)){
  if(!graph.edges.some(e=>e.source===io.id&&e.port===port))graph.edges.push(edge(io.id,port,'end'));
 }
 assert.deepEqual(validateAutomationGraph(graph),[]);
 return {graph,body:{...plan.body,extra:{origem:'HML-'+id}}};
}

export function buildProviderLab(){
 const {rows,workflow}=buildConnectorLab();
 const reads=rows.filter(r=>r.mode==='read').map(r=>query(r.id));
 const index=connectorExample('JRC-017');
 Object.assign(readBlockDraft(index).values,{operation:'Indexar',file:'LAB'});
 const extra=planConnector(index);
 assert.equal(extra.mode,'write');
 assert.deepEqual(extra.errors,[]);
 const organizationId=randomUUID();
 const writes=[...rows.filter(r=>r.mode==='write'),extra].map(({body})=>({
  item:{id:randomUUID(),kind:'IO_HTTP',organizationId},
  authority:{operation:body.operation,organizationId,authenticated:true},body
 }));
 const events=[...reads.map(({body})=>({body})),...writes.map(({body,item})=>({body,
   key:'jrc-v1-'+hashIdempotencyRequest({organizationId,outboxId:item.id}),requestHash:hashIdempotencyRequest(body)}))];
 assert.equal(new Set(events.map(e=>e.body.operation)).size,58);
 const expected={suite:'FLOW_PROVIDER_SIM_V2',run:randomUUID(),events};
 const raw=JSON.stringify(expected);
 assert(Buffer.byteLength(raw)<32768&&!/@|https?:|\{\{|token|credential|webhook|JRC-025|JRC-032/i.test(raw));
 const result=respondLab(expected,expected,projectLabResult);
 assert(result.ok&&Buffer.byteLength(JSON.stringify(result))<32768);
 workflow.name='Flow | Simulação de fornecedores e recibos · sem envio';
 workflow.nodes[0].parameters.path='flow-provider-lab-'+randomUUID();
 workflow.nodes[1].parameters.jsCode='const expected='+raw+';\nconst project=('+projectLabResult.toString()+');\nconst respond=('+respondLab.toString()+');\nreturn [{json:respond($input.first().json.body,expected,project)}];';
 return {workflow,reads,writes,expected,result};
}
