import assert from 'node:assert/strict';
import {createN8nFlowReview,createHandoffStatusReview} from '../../apps/api/src/modules/automations/n8n-flow-review.ts';

// Proposed internal outcomes. These are NOT response schemas for vendor APIs.
// No ticket creation, account lookup, document check or billing link generation.
export function evaluateSupport(scope,action,answer){
 if(!scope||scope.verified!==true||!['billing','support'].includes(action))return 'BLOCKED';
 if(!answer||answer.error||typeof answer.found!=='boolean')return 'RECONCILE';
 if(answer.verified!==true||['organization','account','contact'].some(k=>
   typeof scope[k]!=='string'||!scope[k].trim()||answer[k]!==scope[k]))return 'BLOCKED';
 if(!answer.found)return 'NO_MATCH';
 if(answer.authorized!==true)return 'BLOCKED';
 if(action==='billing')return 'PREVIEW_COPY';
 if(typeof answer.duplicate!=='boolean')return 'RECONCILE';
 return answer.duplicate?'EXISTING_TICKET':'PREPARE_TICKET';
}
export function checkAudience(payload,caseId){
 if(!payload||typeof caseId!=='string'||!caseId.trim()||payload.caseId!==caseId||
  Object.keys(payload).sort().join()!=='caseId,eligible'||typeof payload.eligible!=='boolean')return 'RECONCILE';
 return payload.eligible?'ELIGIBLE':'INELIGIBLE';
}

export function exerciseOperations(){
 const agents=[['a','jade'],['a','nico'],['b','nico'],['b','mocchi'],['c','mochi']];
 let duplicate=0,wrongScope=0;
 for(const [organizationId,workflowId] of agents){
  const scope={organizationId,workflowId,profileId:'test',inboxId:'lab',conversationId:'conversation',
   messageId:'event',owner:'BOT',authenticated:true};
  const signal={tenant_id:organizationId,message_id:scope.messageId,conversation_id:scope.conversationId,
   ok_ligo:'SIM',ignorar_ligo:'NAO',acao:'RESPONDER',transferir_ligo:'NAO',mensagem:'A',tem_mensagem_2:'SIM',mensagem_2:'B'};
  const gate=createN8nFlowReview(scope,[]);
  assert.deepEqual(gate.review(signal),{kind:'REPLY',messages:['A','B']});
  assert.equal(gate.review(signal).kind,'DUPLICATE');
  duplicate++;
  assert.equal(createN8nFlowReview(scope,[]).review({...signal,tenant_id:'different'}).kind,'BLOCKED');
  wrongScope++;
  for(const owner of ['HUMAN','PENDING','UNCERTAIN'])
   assert.equal(createN8nFlowReview({...scope,owner},[]).review(signal).kind,'HOLD');
 }
 for(const [status,expected] of [['CONFIRMED','HUMAN_ACTIVE'],['CANCELLED','BOT_ACTIVE']]){
  const pending={organizationId:'b',inboxId:'lab',workflowId:'mocchi',profileId:'test',
   conversationId:'conversation',messageId:'event',sessionId:'session',requestId:'request',owner:'PENDING',authenticated:true};
  const gate=createHandoffStatusReview(pending);
  assert.equal(gate.receive({...pending,sessionId:'unrelated',status}),'IGNORE');
  wrongScope++;
  assert.equal(gate.receive({...pending,status:'QUEUED'}),'RECONCILE');
  assert.equal(gate.receive({...pending,status}),expected);
  assert.equal(gate.receive({...pending,status}),'IGNORE');
  duplicate++;
 }
 const scope={organization:'LAB',account:'HML',contact:'TEST',verified:true};
 const answer={...scope,found:true,duplicate:false,authorized:true};
 for(const [key,expected] of [[{},'PREPARE_TICKET'],[{duplicate:true},'EXISTING_TICKET'],
  [{found:false},'NO_MATCH'],[{duplicate:null},'RECONCILE']])
  assert.equal(evaluateSupport(scope,'support',{...answer,...key}),expected);
 for(const [key,expected] of [[{},'PREVIEW_COPY'],[{authorized:false},'BLOCKED'],
   [{error:true},'RECONCILE'],[{account:'OTHER'},'BLOCKED']])
  assert.equal(evaluateSupport(scope,'billing',{...answer,...key}),expected);
 for(const [eligible,expected] of [[true,'ELIGIBLE'],[false,'INELIGIBLE'],[null,'RECONCILE']])
  assert.equal(checkAudience({caseId:'LAB',eligible},'LAB'),expected);
 return {agents:agents.length,callbacks:2,duplicate,wrongScope,support:4,billing:4,eligibility:3,network:0};
}
