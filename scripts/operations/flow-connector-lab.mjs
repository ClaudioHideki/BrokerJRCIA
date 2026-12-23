import {randomUUID} from 'node:crypto';
import {references} from '../../apps/web/src/automations/ligo-palette.ts';
import {getDraftDefinition} from '../../apps/web/src/automations/block-draft.ts';
import {planConnector,connectorExample} from '../../apps/web/src/automations/connector-contract.ts';

// This function is also the entire validator inside the isolated n8n Code node.
// No network, credentials or workflow lookups. Only synthetic receipts leave it.
export function verifyConnectorBatch(b,expected){
 const deny={ok:false};
 if(!b||Object.keys(b).sort().join()!=='events,run,suite'||b.suite!=='FLOW_CONNECTORS_V1'||
    typeof b.run!=='string'||!/^[a-f0-9-]{36}$/.test(b.run)||!Array.isArray(b.events)||
    b.events.length!==expected.length+3)return deny;
 const results=[],seen=new Set();
 for(const [index,event] of b.events.entries()){
  if(event?.index!==index||Object.keys(event).sort().join()!=='body,index')return deny;
  const body=event.body;
  const spec=expected[index%expected.length];
  let reason='';
  if(body?.blockId!==spec.blockId||body?.operation!==spec.operation)reason='operation';
  else if(JSON.stringify(body)!==JSON.stringify(spec))reason='payload';
  else if(seen.has(body.blockId))reason='duplicate';
  if(reason){results.push({index,accepted:false,reason});continue}
  seen.add(body.blockId);
  results.push({index,accepted:true,operation:spec.operation,body:{
   simulated:true,data:{status:'LAB'},...(spec.blockId==='JRC-003'?{intent:'intent_1'}:{})
  }});
 }
 return {ok:true,suite:b.suite,run:b.run,results};
}

export function buildConnectorLab(){
 const rows=references.filter(([id])=>getDraftDefinition(id)).map(([id,,,name])=>{
  const plan=planConnector(connectorExample(id));
  if(!plan||plan.errors.length)throw Error('Invalid fixture '+id);
  return {id,name,mode:plan.mode,operation:plan.operation,body:plan.body};
 });
 const expected=rows.filter(row=>['read','write'].includes(row.mode)).map(row=>row.body);
 if(expected.length!==57||new Set(expected.map(e=>e.operation)).size!==57)throw Error('Check connector inventory');
 const events=expected.map((body,index)=>({index,body}));
 events.push({index:events.length,body:expected[0]});
 events.push({index:events.length,body:{...expected[1],operation:'invalid'}});
 events.push({index:events.length,body:{...expected[2],unexpected:true}});
 const request={suite:'FLOW_CONNECTORS_V1',run:randomUUID(),events};
 const raw=JSON.stringify(request);
 if(Buffer.byteLength(raw)>32768||/@|https?:|\{\{|token|credential|webhook|JRC-025|JRC-032/i.test(raw))throw Error('Check synthetic request');
 const input='Lote de exemplos do Flow',check='Conferir contratos sem executar ações';
 const workflow={
  name:'Flow | Contratos de conectores em homologação',active:false,
  nodes:[
   {id:randomUUID(),name:input,type:'n8n-nodes-base.webhook',typeVersion:2,position:[340,300],
    parameters:{httpMethod:'POST',path:'broker-connectors-hml-'+randomUUID(),responseMode:'lastNode',options:{}}},
   {id:randomUUID(),name:check,type:'n8n-nodes-base.code',typeVersion:2,position:[640,300],
    parameters:{jsCode:'const check=('+verifyConnectorBatch.toString()+');\nconst expected='+JSON.stringify(expected)+';\nreturn [{json:check($input.first().json.body,expected)}];'}}
  ],connections:{[input]:{main:[[{node:check,type:'main',index:0}]]}},settings:{executionOrder:'v1'}
 };
 return {workflow,request,expected,rows};
}
