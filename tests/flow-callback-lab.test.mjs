import {it,expect} from 'vitest';
import {createCallbackLab} from '../scripts/operations/flow-callback-lab.mjs';
const scope={organizationId:'org',inboxId:'box',profileId:'test',conversationId:'C',sessionId:'session',requestId:'request'};
const auth={...scope,authenticated:true,sessionVerified:true};
const text={id:'C',id_message:'AGENT1',message:'REPLY',type:'Text',agent_name:'TEST'};
const message=(gate,a=auth,p=text)=>gate.review('message',a,p);
it('rejects wrong tenant, inbox, request, conversation, profile or session without consuming a good message',()=>{
 const gate=createCallbackLab(scope,['CLIENT1']);
 for(const key of Object.keys(scope))expect(message(gate,{...auth,[key]:'wrong'})).toEqual({kind:'BLOCKED'});
 for(const key of ['authenticated','sessionVerified'])expect(message(gate,{...auth,[key]:false})).toEqual({kind:'BLOCKED'});
 for(const change of [{id:'other'},{id_message:''},{id_message:'CLIENT1'},{type:'File'},{session_key:'not-forwarded'},{url:'other'}])
   expect(message(gate,auth,{...text,...change})).toEqual({kind:'BLOCKED'});
 expect(message(gate)).toEqual({kind:'PREVIEW_TEXT',messageId:'AGENT1',message:'REPLY'});
 expect(message(gate)).toEqual({kind:'DUPLICATE'});
 expect(message(gate,auth,{...text,message:'different'})).toEqual({kind:'RECONCILE'});
});
it('allows monotone receipts only for known outgoing records and a single finalization',()=>{
 const gate=createCallbackLab(scope,['CLIENT1']);
 const receipt=(status,id_message='CLIENT1')=>gate.review('status',auth,{id:'C',id_message,status}).kind;
 expect(receipt('sent','UNKNOWN')).toBe('BLOCKED');
 expect(receipt('delivered')).toBe('PREVIEW_STATUS');
 expect(receipt('delivered')).toBe('DUPLICATE');
 expect(receipt('sent')).toBe('STALE');
 expect(receipt('failed')).toBe('RECONCILE');
 expect(receipt('read')).toBe('PREVIEW_STATUS');
 const finish=()=>gate.review('finalize',auth,{id:'C',message:'HML'}).kind;
 expect(finish()).toBe('RESUME_ONCE');
 expect(finish()).toBe('DUPLICATE');
 expect(message(gate)).toEqual({kind:'BLOCKED'});
 expect(receipt('read')).toBe('BLOCKED');
});
it('isolates simultaneous sessions and holds contradictory states',()=>{
 const first=createCallbackLab(scope,['CLIENT1']),second=createCallbackLab({...scope,sessionId:'other'},['CLIENT1']);
 expect(message(second)).toEqual({kind:'BLOCKED'});
 expect(message(first).kind).toBe('PREVIEW_TEXT');
 expect(message(second,{...auth,sessionId:'other'}).kind).toBe('PREVIEW_TEXT');
 expect(first.review('status',auth,{id:'C',id_message:'CLIENT1',status:'failed'}).kind).toBe('PREVIEW_STATUS');
 expect(first.review('status',auth,{id:'C',id_message:'CLIENT1',status:'read'}).kind).toBe('RECONCILE');
});
