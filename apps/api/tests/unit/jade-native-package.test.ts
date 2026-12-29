import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateAutomationGraph } from '@jrc/contracts';
import { preparePortablePackage } from '../../src/modules/automation-integrations/portable-package.js';
import { executeAutomation } from '../../src/modules/automations/engine.js';
import type { RuntimeState, PublishedAutomation } from '../../src/modules/automations/types.js';
import { createJadePackage } from '../../src/modules/automations/jade-native-package.js';

function setup(now=new Date('2026-12-29T14:00:00Z')){
 const prepared=preparePortablePackage(createJadePackage(),randomUUID);
 const published=new Map<string,PublishedAutomation>();
 const credentialId=randomUUID(),integrationId=randomUUID();
 for (const flow of prepared.flows){
   for(const node of flow.graph.nodes){
     if(node.type.startsWith('ai-'))Object.assign(node.data,{credentialId,credentialRevision:1});
     if(node.type==='handoff')Object.assign(node.data,{destination:{integrationId,destinationRevision:1,credentialRevision:1,accountId:1,inboxId:7},
        target:{agentId:null,teamId:node.id==='team_billing'?3:node.id==='team_support'?1:2}});
   }
   published.set(flow.id,{automationId:flow.id,version:1,runtimeStateVersion:2,graph:flow.graph});
 }
 let state:RuntimeState|undefined;
 async function turn(text:string,output?:unknown){
   const result=await executeAutomation(published.get(prepared.rootId)!,{now,eventType:output===undefined?'MESSAGE':'RESUME',text,
    ...(state?.waiting?.waitId?{inputWait:{waitId:state.waiting.waitId,admittedAt:now.getTime()}}:{}),
    ...(output===undefined?{}:{payload:{outcome:'success',output}})},async id=>published.get(id)!,state);
   state=result.state;
   return result;
 }
 return {prepared,published,turn};
}
describe('Jade nativa no Flow',()=>{
 it('imports editable, versioned subflows without a tenant, webhook or embedded credentials',()=>{
  const {prepared,published}=setup();
  expect(prepared.flows).toHaveLength(6);
  expect(JSON.stringify(createJadePackage())).not.toMatch(/n8n|https?:|credentialId|inboxId|teamId/i);
  expect(prepared.requirements.filter(r=>r.kind==='HANDOFF')).toHaveLength(3);
  for(const flow of published.values())expect(validateAutomationGraph(flow.graph)).toEqual([]);
 });
 it('asks for text on an unintelligible first turn and handles a direct commercial handoff',async()=>{
  const {turn}=setup();
  const first=await turn('');
  expect(first.state.waiting?.kind).toBe('EVENT');
  expect((await turn('quero contratar')).state.waiting?.kind).toBe('IO');
  const handoff=await turn('','COMERCIAL');
  expect(handoff.status).toBe('HANDOFF');
  expect(handoff.effects.filter(e=>e.kind==='HANDOFF')).toHaveLength(1);
 });
 it('collects the issue after a numeric menu choice and respects a human request',async()=>{
   const {turn}=setup();
   expect((await turn('1')).state.waiting?.nodeId).toBe('support_detail');
   const issue=await turn('sem sinal');
   expect(issue.state.variables.pedido).toBe('sem sinal');
   expect(issue.state.waiting?.nodeId).toBe('issue_identity');
   const other=setup();
   await other.turn('1');
   expect((await other.turn('SAIR')).status).toBe('COMPLETED');
 });
 it('keeps self-service open on Friday night and announces human hours only on transfer',async()=>{
   const {turn}=setup(new Date('2026-12-18T23:00:00Z'));
   expect((await turn('2')).state.waiting?.nodeId).toBe('issue_identity');
   await turn('','link seguro');
   expect((await turn('','DENIED')).effects.map(e=>e.nodeId)).toEqual(['closed','team_billing']);
 });
 it('never asks the AI to confirm a write and transfers failed validation to Finance',async()=>{
  const {turn}=setup();
  await turn('preciso da segunda via');
  expect((await turn('','SEGUNDA_VIA')).state.waiting?.nodeId).toBe('issue_identity');
  expect((await turn('','link seguro')).state.waiting?.nodeId).toBe('wait_identity');
  const blocked=await turn('','DENIED');
  expect(blocked.status).toBe('HANDOFF');
  expect(blocked.effects.at(-1)?.nodeId).toBe('team_billing');
 });
 it('requires explicit confirmation, preserves subject and prevents an unconfirmed write',async()=>{
  const {turn}=setup();
  await turn('sem sinal');
  await turn('','SUPORTE');
  await turn('','link seguro');
  const check=await turn('','VERIFIED');
  expect(check.state.waiting?.nodeId).toBe('support_lookup');
  const prompt=await turn('','CLEAR');
  expect(prompt.state.waiting?.nodeId).toBe('support_confirm');
  const refused=await turn('não');
  expect(refused.status).toBe('HANDOFF');
  expect(refused.effects.some(e=>e.nodeId==='support_write')).toBe(false);
 });
});
