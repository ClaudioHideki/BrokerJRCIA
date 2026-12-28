import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {dispatchConnectorWrite} from '../apps/api/src/modules/automations/connector-write-receipt.ts';
import {connectorExample,planConnector} from '../apps/web/src/automations/connector-contract.ts';
import {readBlockDraft} from '../apps/web/src/automations/block-draft.ts';
import {buildConnectorLab,verifyConnectorBatch} from '../scripts/operations/flow-connector-lab.mjs';

it('generates only an inactive, two-node n8n lab and synthetic test examples',async()=>{
 const {workflow,request,expected,rows}=await buildConnectorLab();
 expect(rows).toHaveLength(63);
 expect(workflow.active).toBe(false);
 expect(workflow.nodes.map(n=>n.type)).toEqual(['n8n-nodes-base.webhook','n8n-nodes-base.code']);
 expect(workflow.nodes[0].parameters.path).toMatch(/^broker-connectors-hml-[a-f0-9-]{36}$/);
 expect(workflow.nodes[1].parameters.jsCode).not.toMatch(/\brequire\s*\(|fetch\s*\(|https?:\/\/|\$env|\$credentials/);
 expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(32768);
 expect(JSON.stringify(request)).not.toMatch(/@|https?:|\{\{|token|credential|webhook|JRC-025|JRC-032/i);
 expect(request.events).toHaveLength(60);
 expect(expected).toHaveLength(57);
 const response=verifyConnectorBatch(request,expected);
 expect(response.results.filter(r=>r.accepted)).toHaveLength(57);
 expect(response.results.slice(-3).map(r=>r.reason)).toEqual(['duplicate','operation','payload']);
 expect(response.run).toBe(request.run);
 expect(response.results[0].body.intent).toBe('intent_1');
 expect(response.results[1].body.data.status).toBe('LAB');
 expect(response.results.every(r=>!r.accepted||r.body.simulated===true)).toBe(true);
 expect(Buffer.byteLength(JSON.stringify(response))).toBeLessThan(32768);
 for(const patch of [{events:[]},{run:'x'},{suite:'other'},{tenantId:'x'},{events:request.events.toReversed()}]){
  expect(verifyConnectorBatch({...request,...patch},expected)).toEqual({ok:false});
 }
 const bad=structuredClone(request);
 bad.events[0].body.inputs.loop='REJECT';
 const res=verifyConnectorBatch(bad,expected);
 expect(res.results[0]).toEqual({index:0,accepted:false,reason:'payload'});
 expect(JSON.stringify(res)).not.toContain('REJECT');
});

it('aligns the independent server allowlist with the examples, including the alternative file operation',async()=>{
 const data=connectorExample('JRC-017');
 Object.assign(readBlockDraft(data).values,{operation:'Indexar',file:'LAB'});
 const rows=[...buildConnectorLab().rows,planConnector(data)];
 const organizationId=randomUUID();
 let calls=0;
 for(const {mode,operation,body} of rows){
  const result=await dispatchConnectorWrite({
   reserve:async()=>({kind:'RESERVED'}),confirm:async()=>true,uncertain:async()=>{}
  },{
   item:{organizationId,id:randomUUID(),kind:'IO_HTTP'},
   authority:{organizationId,authenticated:true,operation},body
  },async request=>{
   calls++;
   return {status:'CONFIRMED',key:request.headers['Idempotency-Key'],
    operation,requestHash:request.requestHash,reference:'lab-only'};
  });
  expect(result.kind,operation).toBe(mode==='write'?'CONFIRMED':'BLOCKED');
 }
 expect(calls).toBe(30);
});
