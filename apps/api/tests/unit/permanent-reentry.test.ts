import {describe, expect, it} from 'vitest';
import {canReuse, previousClosure,canResumeVerifiedRoute,canLookUpRoute} from '../../src/modules/integrations/permanent-reentry.js';

describe('permanent remote conversation', () => {
  const scope = {organizationId:'tenant',channelId:'channel',integrationId:'integration',accountId:11,inboxId:21};
  const remote = {id:42,account_id:11,inbox_id:21,status:'pending',meta:{sender:{id:7},assignee:null,team:null}};
  const config = 'tenant/channel/integration/11/21';
  it('only looks up the previous route for an untouched incoming live contact message',()=>{
    const entry={kind:'MIRROR_MESSAGE',payload:{},direction:'INCOMING',source:'CONTACT',attempted:false,owned:true};
    expect(canLookUpRoute(config,scope,entry)).toBe(true);
    expect(canLookUpRoute(undefined,scope,entry)).toBe(false);
    expect(canLookUpRoute(config,{...scope,channelId:'other'},entry)).toBe(false);
    for(const change of [{attempted:true},{source:'EXTERNAL_OBSERVED'},{direction:'OUTGOING'},{owned:false},{kind:'MIRROR_STATUS'}])
      expect(canLookUpRoute(config,scope,{...entry,...change})).toBe(false);
    for(const key of ['operation','contactId','sourceId','conversationId','remoteMessageId','liveIngressProof','mirrorProtocol'])
      expect(canLookUpRoute(config,scope,{...entry,payload:{[key]:'existing'}})).toBe(false);
  });
  it('takes the direct route only after the central confirms this resolved attendance',()=>{
    const done={...remote,status:'resolved',branef_resolution:{enabled:true,menu_reentry:true}};
    expect(canResumeVerifiedRoute(config,scope,done,42,7)).toBe(true);
    expect(canResumeVerifiedRoute(config,scope,done,42,8)).toBe(false);
    expect(canResumeVerifiedRoute(config,scope,{...done,branef_resolution:{enabled:true,menu_reentry:false}},42,7)).toBe(false);
    for(const status of ['open','pending','snoozed'])
      expect(canResumeVerifiedRoute(config,scope,{...done,status},42,7)).toBe(false);
  });
  it('admits a retained assignment only for a resolved conversation verified by the central',()=>{
    const closed={...remote,status:'resolved',branef_resolution:{enabled:true,menu_reentry:true},
      meta:{...remote.meta,team:{id:4},assignee:{id:18,type:'user'}}};
    expect(canReuse(config,scope,closed,42,7)).toBe(true);
    expect(canReuse(config,scope,{...closed,branef_resolution:{enabled:true,menu_reentry:false}},42,7)).toBe(false);
    expect(canReuse(config,scope,{...closed,status:'open'},42,7,'next/42','next')).toBe(false);
    expect(canReuse(config,scope,{...closed,status:'pending'},42,7)).toBe(false);
    expect(canReuse(config,scope,{...closed,meta:{...closed.meta,assignee_type:'AgentBot'}},42,7)).toBe(false);
    expect(canReuse(config,scope,closed,42,8)).toBe(false);
    expect(canReuse(undefined,scope,closed,42,7)).toBe(false);
  });
  it('requires opt-in for the precise scope and checks the sender and conversation', () => {
    expect(canReuse(config,scope,remote,42,7)).toBe(true);
    for (const key of Object.keys(scope))
      expect(canReuse(config,{...scope,[key]:'other'},remote,42,7)).toBe(false);
    expect(canReuse(undefined,scope,remote,42,7)).toBe(false);
    expect(canReuse(config,scope,remote,43,7)).toBe(false);
    expect(canReuse(config,scope,remote,42,8)).toBe(false);
  });
  it('recognizes only the confirmed predecessor while binding the new cycle',()=>{
    expect(previousClosure(true,'resolved',null,null)).toBe(true);
    expect(previousClosure(false,'resolved',null,null)).toBe(false);
    expect(previousClosure(true,'open',null,null)).toBe(false);
    expect(previousClosure(true,'resolved',7,null)).toBe(false);
    expect(previousClosure(true,'resolved',null,9)).toBe(false);
  });
  it('allows only one reviewed unassigned open pair to bind for human review',()=>{
    const open={...remote,status:'open'};
    expect(canReuse(config,scope,open,42,7,'next/42','next')).toBe(true);
    expect(canReuse(config,scope,open,42,7,'other/42','next')).toBe(false);
    expect(canReuse(config,scope,{...open,meta:{...open.meta,team:{id:3}}},42,7,'next/42','next')).toBe(false);
  });
  it('preserves a live handoff', () => {
    for (const status of ['open','snoozed'])
      expect(canReuse(config,scope,{...remote,status},42,7)).toBe(false);
    for (const key of ['assignee','team'])
      expect(canReuse(config,scope,{...remote,meta:{...remote.meta,[key]:{id:2}}},42,7)).toBe(false);
  });
});
