import {expect,it,vi} from 'vitest';
import {executeAutomation} from '../apps/api/src/modules/automations/engine.ts';
import {createAutomationHttpEffectDispatcher} from '../apps/api/src/modules/automations/http-effect.ts';
import {buildProviderLab,projectLabResult,respondLab} from '../scripts/operations/flow-provider-lab.mjs';
import {exercise} from '../scripts/operations/flow-provider-exercise.mjs';
function memory(){
 const db=new Map();
 return {
  async reserve({key,requestHash}){
   const old=db.get(key);
   if(old)return old.requestHash===requestHash?old:{kind:'CONFLICT'};
   db.set(key,{kind:'PENDING',requestHash});
   return {kind:'RESERVED'};
  },
  async confirm({key,requestHash},receipt){db.set(key,{kind:'CONFIRMED',requestHash,receipt});return true},
  async uncertain({key,requestHash}){db.set(key,{kind:'UNKNOWN',requestHash})},
 };
}
const execute=(lab,post)=>exercise(lab,{executeAutomation,createAutomationHttpEffectDispatcher,store:memory(),post});

it('runs 28 converted queries through the engine and reconciles 30 synthetic actions in one batch',async()=>{
 const lab=buildProviderLab();
 expect(lab.workflow.active).toBe(false);
 expect(lab.workflow.nodes.map(n=>n.type)).toEqual(['n8n-nodes-base.webhook','n8n-nodes-base.code']);
 expect(JSON.stringify(lab.workflow)).not.toMatch(/https?:|JRC-025|JRC-032|credentials|\$env|require\(|fetch\(/);
 const post=vi.fn(async b=>{
  expect(Buffer.byteLength(JSON.stringify(b))).toBeLessThan(32768);
  expect(JSON.stringify(b)).not.toMatch(/@|https?:|token|credential|webhook|JRC-025|JRC-032|\{\{/i);
  const res=respondLab(b,lab.expected,projectLabResult);
  expect(res.results).toHaveLength(58);
  expect(Buffer.byteLength(JSON.stringify(res))).toBeLessThan(32768);
  return res;
 });
 expect(await execute(lab,post)).toMatchObject({reads:28,confirmed:30,replays:30,blocked:30,unknown:30,duplicateCalls:0});
 expect(post).toHaveBeenCalledTimes(1);
},30000);
it('rejects missing, extra, reordered or changed records and unrelated batches before issuing receipts',()=>{
 const lab=buildProviderLab();
 for(const edit of [b=>b.events.reverse(),b=>b.events.pop(),b=>b.events.push(b.events[0]),
    b=>b.events[0].body.inputs.unknown=1,b=>b.run='other',b=>b.events[0].key='x',b=>b.url='other']){
  const body=structuredClone(lab.expected);
  edit(body);
  expect(respondLab(body,lab.expected,projectLabResult)).toEqual({ok:false});
 }
});
it('does not trust a substituted receipt or a different run, and never retries the network',async()=>{
 const lab=buildProviderLab();
 for(const tamper of [r=>r.run='other',r=>r.results.reverse(),r=>r.results.at(-1).receipt.reference='forged',r=>r.results[0].response.data.status='alterado']){
  const post=vi.fn(async b=>{const r=respondLab(b,lab.expected,projectLabResult);tamper(r);return r});
  await expect(execute(lab,post)).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
 }
},30000);
it('projects only the fields of the selected fixture, preserving false and zero',()=>{
 expect(projectLabResult('zendesk.ticket.get',{ticket:{id:42,status:'open',description:'hidden'}})).toEqual({data:{status:'open',reference:'42'},count:1});
 expect(projectLabResult('jira.ticket.get',{key:'LAB-1',fields:{status:{name:'open'}}}).data.status).toBe('open');
 expect(projectLabResult('vtex.cart.items',{items:[]})).toEqual({data:{status:false,reference:''},count:0});
 for(const raw of [null,{},{ticket:{id:1}},{ticket:{id:1,status:{}}},{error:true,ticket:{id:1,status:'ok'}}])
  expect(projectLabResult('zendesk.ticket.get',raw)).toBeNull();
 expect(projectLabResult('unknown',[])).toBeNull();
});
