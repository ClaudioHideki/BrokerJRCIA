import {it,expect} from 'vitest';
import {rehearseTransfer,transferExamples} from '../scripts/operations/flow-transfer-lab.mjs';

it('uses the configured block to start just one session, routes callbacks and resumes once',async()=>{
 const {external}=transferExamples();
 const proof=await rehearseTransfer(external,'normal');
 expect(proof).toMatchObject({outcome:'RESUME_BOT',replayed:0,wrongSession:'IGNORE',duplicateStart:'ALREADY_REQUESTED',
  duplicateClose:'IGNORE',duplicateAgent:true,duplicateClient:'IGNORE',agentAccepted:'HUMAN_CONFIRMED'});
 expect(proof.trace.map(t=>t.method+' '+t.operation)).toEqual(['GET queues','GET availability','POST start','POST message','PUT status']);
 expect(proof.trace[2].body.histories[0].message).toBe('HML');
 expect(JSON.stringify(proof)).not.toMatch(/https?:|secret|credential|token|client@example|ignore-me/);
});
it('keeps transfer policy and fields separate by tenant and rejects user-supplied destinations',async()=>{
 const {external}=transferExamples();
 for(const values of [{service:'https://example.invalid'},{service:'OTHER'},{queue:'OTHER'},{session:'AGENT'},
  {timeout:'0'},{timeout:'-5'},{timeout:'999999'},{timeout:'1.2'},{endpoint:'LAB'},{variable:''}]){
  const node=structuredClone(external);
  Object.assign(node.blockDraftV1.values,values);
  const r=await rehearseTransfer(node,'normal');
  expect(r).toMatchObject({outcome:'BLOCKED',trace:[]});
 }
 for(const fault of ['otherTenant','ambiguous','wrongCallback','noQueue','unavailable','uncertain','timeout','queued','agentLost']){
  const r=await rehearseTransfer(external,fault);
  expect(r.outcome).toBe(({otherTenant:'BLOCKED',ambiguous:'BLOCKED',wrongCallback:'RECONCILE',
   noQueue:'QUEUE_UNAVAILABLE',unavailable:'NO_AGENT',uncertain:'RECONCILE',timeout:'RECONCILE',queued:'RECONCILE',agentLost:'RECONCILE'})[fault]);
  expect(r.trace.filter(t=>t.operation==='start').length).toBeLessThanOrEqual(1);
  expect(r.trace.some(t=>t.operation==='status')).toBe(false);
 }
});
it('allows a unique target bot and entry in the same scope and blocks loops and cross-company routes',async()=>{
 const {bot}=transferExamples();
 expect(await rehearseTransfer(bot,'normal')).toMatchObject({outcome:'BOT_ENTRY',trace:[],entry:'START',bot:'OTHER'});
 for(const fault of ['otherTenant','ambiguous','loop','unpublished','missingEntry']){
  expect(await rehearseTransfer(bot,fault)).toMatchObject({outcome:'BLOCKED',trace:[]});
 }
});
it('never treats a read, a write or a broken draft as a transfer',async()=>{
 for(const v of [null,{},transferExamples().external.blockDraftV1,{...transferExamples().external,extra:true}])
  expect(await rehearseTransfer(v,'normal')).toMatchObject({outcome:'BLOCKED',trace:[]});
});
