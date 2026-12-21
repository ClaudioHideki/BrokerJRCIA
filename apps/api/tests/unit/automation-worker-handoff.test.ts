import { describe,expect,it,vi } from 'vitest';
import { createAutomationEffectDispatcher } from '../../src/commands/automation-worker.js';
import type { OutboxRow } from '../../src/modules/automations/repository.js';
const item={id:'effect',organizationId:'tenant',executionId:'execution',channelId:'channel',conversationId:'conversation',nodeId:'h',ordinal:0,kind:'HANDOFF',payload:{handoffVersion:1},attempts:1,leaseToken:'lease'} as OutboxRow;
function setup(handoff?:{dispatch:ReturnType<typeof vi.fn>}){
  const messaging={setConversationMode:vi.fn(),enqueueOutgoing:vi.fn(async()=>({message:{id:'queued'}}))};
  const query=vi.fn(async()=>({rowCount:1,rows:[{transport:'BROKER_TRANSPORT'}]}));
  const dispatcher=createAutomationEffectDispatcher({transact:async(_org,work)=>work({query} as never),messaging:messaging as never,...(handoff?{handoff}:{})});
  return {dispatcher,messaging};
}
describe('automation worker native handoff dispatch',()=>{
  it('rechecks an absent local protocol mapping early, without accelerating remote failures',async()=>{
    const prepare=vi.fn().mockRejectedValueOnce(Error('ATTENDANCE_PROTOCOL_WAITING_MIRROR'))
      .mockRejectedValueOnce(Error('ATTENDANCE_PROTOCOL_WAITING_MIRROR')).mockRejectedValueOnce(Error('ATTENDANCE_PROTOCOL_UNAVAILABLE'));
    const dispatcher=createAutomationEffectDispatcher({transact:vi.fn(),messaging:{} as never,protocolGreeting:{prepare}});
    const effect={...item,kind:'SEND_TEXT' as const,payload:{text:'Welcome',jrcAttendanceProtocolVersion:1}};
    vi.useFakeTimers();vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE','tenant/channel/integration/3/13');
    try{
      for(const [attempts,delay] of [[1,2000],[6,30000],[1,30000]] as const){
        expect(await dispatcher.dispatch({...effect,attempts})).toMatchObject({kind:'NOT_SENT',retryAt:new Date(Date.now()+delay)});
      }
      vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE','other/channel/integration/3/13');
      prepare.mockRejectedValueOnce(Error('ATTENDANCE_PROTOCOL_WAITING_MIRROR'));
      expect(await dispatcher.dispatch(effect)).toMatchObject({kind:'NOT_SENT',retryAt:new Date(Date.now()+30000)});
    }finally{vi.useRealTimers();vi.unstubAllEnvs();}
  });
  it('delegates to durable remote handoff and never fabricates success from local HUMAN mode',async()=>{
    const dispatch=vi.fn(async()=>({kind:'SENT' as const,remoteReference:'chatwoot-handoff:confirmed'}));
    const h=setup({dispatch});await expect(h.dispatcher.dispatch(item)).resolves.toEqual({kind:'SENT',remoteReference:'chatwoot-handoff:confirmed'});
    expect(dispatch).toHaveBeenCalledWith(item);expect(h.messaging.setConversationMode).not.toHaveBeenCalled();
  });
  it('preserves remote uncertainty instead of converting a thrown handoff into a retry',async()=>{
    const dispatch=vi.fn(async()=>{throw new Error('HANDOFF_REMOTE_OUTCOME_UNKNOWN')});
    await expect(setup({dispatch}).dispatcher.dispatch(item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
  });
  it('pauses locally but fails actionably when the integration runtime is not configured',async()=>{
    const h=setup();await expect(h.dispatcher.dispatch(item)).resolves.toEqual({kind:'FAILED',error:'AUTOMATION_HANDOFF_UNAVAILABLE'});
    expect(h.messaging.setConversationMode).toHaveBeenCalledWith(expect.anything(),{organizationId:'tenant',conversationId:'conversation',mode:'HUMAN'});
  });
  it('preserves normal text queueing',async()=>{
    const h=setup();expect(await h.dispatcher.dispatch({...item,kind:'SEND_TEXT',payload:{text:'Oi'}})).toEqual({kind:'SENT',remoteReference:'queued'});
    expect(h.messaging.enqueueOutgoing).toHaveBeenCalledOnce();
  });
  it('does not send a protocol greeting when its canonical reader is unavailable',async()=>{
    const h=setup();
    expect(await h.dispatcher.dispatch({...item,kind:'SEND_TEXT',payload:{text:'Welcome',jrcAttendanceProtocolVersion:1}})).toMatchObject({kind:'NOT_SENT'});
    expect(h.messaging.enqueueOutgoing).not.toHaveBeenCalled();
  });
  it('queues the canonical protocol greeting only after authority is revalidated',async()=>{
    const enqueueOutgoing=vi.fn(async()=>({message:{id:'queued'}})),validate=vi.fn(async()=>{});
    const prepare=vi.fn(async()=>({text:'Protocol JRC-51-101\nWelcome',validate}));
    const query=vi.fn(async()=>({rowCount:1,rows:[{transport:'BROKER_TRANSPORT'}]}));
    const dispatcher=createAutomationEffectDispatcher({transact:async(_org,work)=>work({query} as never),
      messaging:{enqueueOutgoing} as never,protocolGreeting:{prepare}});
    const effect={...item,kind:'SEND_TEXT' as const,payload:{text:'Welcome',jrcAttendanceProtocolVersion:1}};
    expect(await dispatcher.dispatch(effect)).toEqual({kind:'SENT',remoteReference:'queued'});
    expect(prepare).toHaveBeenCalledWith(effect);expect(validate).toHaveBeenCalledOnce();
    expect(enqueueOutgoing.mock.calls[0]?.[1]).toMatchObject({content:{type:'TEXT',text:'Protocol JRC-51-101\nWelcome'},idempotencyKey:'automation:effect'});
    validate.mockRejectedValueOnce(Error('AUTHORITY_CHANGED'));
    expect(await dispatcher.dispatch(effect)).toMatchObject({kind:'NOT_SENT',error:'AUTHORITY_CHANGED'});
    expect(enqueueOutgoing).toHaveBeenCalledOnce();
  });
});
