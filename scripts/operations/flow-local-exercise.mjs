import assert from 'node:assert/strict';
import {connectorExample} from '../../apps/web/src/automations/connector-contract.ts';
import {readBlockDraft} from '../../apps/web/src/automations/block-draft.ts';
import {planLocalDraft} from '../../apps/web/src/automations/local-draft-activation.ts';
import {rehearseTransfer,transferExamples} from './flow-transfer-lab.mjs';

function project(id){
 const node=(id,type,data={})=>({id,type,data,label:id,position:{x:0,y:0}});
 const edge=(source,port,target)=>({id:source+'-'+port,source,port,target});
 const data=connectorExample(id);
 const {values}=readBlockDraft(data);
 if(id==='JRC-006')values.scale='0 a 10';
 if(id==='JRC-062')values.format='text';
 const nodes=[node('start','start'),node('local','unsupported',data),node('ok','message',{text:'OK'}),
  node('bad','message',{text:'ERROR'}),node('end','end')];
 const edges=[edge('start','next','local'),edge('local','success','ok'),edge('local','error','bad'),
  edge('ok','next','end'),edge('bad','next','end')];
 const graph=planLocalDraft({nodes,edges},'local')?.next;
 assert(graph,id);
 return graph;
}
export async function exerciseLocal(engine){
 const noExternal=async()=>{throw Error('unexpected external flow')};
 const now=new Date('2030-01-01T00:00:00Z');
 let localPaths=0;
 for(const id of ['JRC-005','JRC-006','JRC-008','JRC-062']){
  const root={graph:project(id),automationId:'lab',version:1,runtimeStateVersion:2};
  const cases=id==='JRC-006'?[...Array.from({length:11},(_,i)=>String(i)),'-1','11','X']:
    id==='JRC-062'?['HML']:['1','2'];
  for(const answer of cases){
   const first=await engine(root,{now,eventType:'MESSAGE',text:'LAB'},noExternal);
   assert.equal(first.status,'WAITING');
   assert(!first.effects.some(e=>e.kind.startsWith('IO_')));
   const final=await engine(root,{now,eventType:'MESSAGE',text:answer,inputWait:{
    waitId:first.state.waiting.waitId,admittedAt:now.getTime()}},noExternal,first.state);
   const invalid=id==='JRC-006'&&['-1','11','X'].includes(answer);
   assert.equal(final.status,'COMPLETED');
   assert.equal(final.state.variables.resultado,invalid?undefined:answer,id);
   assert.equal(final.effects.length,1);
   assert.equal(final.effects[0].kind,'SEND_TEXT');
   assert.equal(final.effects[0].payload.text,invalid?'ERROR':'OK');
   localPaths++;
  }
 }
 const {external,bot}=transferExamples();
 const humanCases={normal:'RESUME_BOT',otherTenant:'BLOCKED',ambiguous:'BLOCKED',wrongCallback:'RECONCILE',
  noQueue:'QUEUE_UNAVAILABLE',unavailable:'NO_AGENT',uncertain:'RECONCILE',timeout:'RECONCILE',queued:'RECONCILE',agentLost:'RECONCILE'};
 for(const [mode,outcome] of Object.entries(humanCases)){
  const proof=await rehearseTransfer(external,mode);
  assert.equal(proof.outcome,outcome);
  assert(proof.trace.filter(t=>t.operation==='start').length<=1);
  if(mode==='normal'){
   assert.equal(proof.duplicateClient,'IGNORE');
   assert.equal(proof.duplicateAgent,true);
   assert.equal(proof.duplicateClose,'IGNORE');
   assert.equal(proof.wrongSession,'IGNORE');
   assert.equal(proof.replayed,0);
  }
 }
 const botCases=['normal','otherTenant','ambiguous','loop','unpublished','missingEntry'];
 for(const mode of botCases){
  assert.equal((await rehearseTransfer(bot,mode)).outcome,mode==='normal'?'BOT_ENTRY':'BLOCKED');
 }
 return {local:4,localPaths,external:Object.keys(humanCases).length,bot:botCases.length,posts:0};
}
