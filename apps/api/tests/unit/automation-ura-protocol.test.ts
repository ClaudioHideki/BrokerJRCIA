import {afterEach, describe, expect, it, vi} from 'vitest';
import {executeAutomation} from '../../src/modules/automations/engine.js';
import {uraMirrorProof,uraProtocolTarget} from '../../src/modules/automations/ura-protocol.js';
import {automationMessageInput} from '../../src/modules/attendance/event-router.js';
import type {TenantTransaction} from '../../src/db/tenant-transaction.js';
import type {PublishedAutomation, RuntimeInput, RuntimeState} from '../../src/modules/automations/types.js';

const episode = '77ad0fef-0000-4000-8000-000000000011';
const startTime = Date.UTC(2026, 10, 30, 12);
const node = (id:string, type:string, data:Record<string,unknown> = {}) => ({id, type, label:id, position:{x:0,y:0}, data});
const edge = (source:string, port:string, target:string) => ({id:source+port, source, port, target});
const root:PublishedAutomation = {automationId:episode, version:1, runtimeStateVersion:2, graph:{
  nodes:[node('start','start'),node('hi','message',{text:'Olá.'}),node('menu','menu',{menuConfigVersion:2,
    text:'Escolha',variable:'choice',maxAttempts:3,errorMessage:'Tente de novo',
    options:[{value:'1',label:'Concluir'},{value:'2',label:'Humano'}]}),node('end','end'),
    node('agent','handoff'),node('expired','end')],
  edges:[edge('start','next','hi'),edge('hi','next','menu'),edge('menu','option-1','end'),
    edge('menu','option-2','agent'),edge('menu','exhausted','end'),edge('menu','timeout','expired')]
}};
function turn(text:string, ms:number, state?:RuntimeState, eventType:RuntimeInput['eventType']='MESSAGE', override?:string) {
  return executeAutomation(root,{text,eventType,now:new Date(startTime+ms+1500),uraEpisode:{id:episode,startedAt:startTime,
    channelId:episode,configurationId:16,configurationRevision:4},
    ...(state?.waiting?.waitId?{inputWait:{waitId:override??state.waiting.waitId,admittedAt:startTime+ms}}:{})},async()=>root,state);
}
describe('scoped URA protocol and inactivity',()=>{
  it('gives the immutable execution protocol in the greeting and starts the clock at admission',async()=>{
    const first=await turn('Oi',0);
    expect(first.effects[0]?.payload.text).toBe('Olá.\nProtocolo: '+episode);
    expect(first.wait?.deadlineAt?.getTime()).toBe(startTime+600_000);
  });
  it('renews for an invalid reply admitted exactly at the deadline, never for an obsolete event',async()=>{
    const first=await turn('Oi',0);
    const renewed=await turn('x',600_000,first.state);
    expect(renewed.wait?.deadlineAt?.getTime()).toBe(startTime+1_200_000);
    expect(renewed.effects[0]?.payload.text).not.toContain(episode);
    const stale=await turn('x',600_010,renewed.state,'MESSAGE',first.wait?.waitId);
    expect(stale.wait).toEqual(renewed.wait);
    const timeout=await turn('',1_200_000,renewed.state,'TIMER');
    expect(timeout.effects).toMatchObject([{kind:'IO_CONVERSATION',payload:{command:'service_desk_ura_inactivity',configurationId:16}}]);
    expect(timeout.wait?.kind).toBe('IO');
  });
  it.each([['1','COMPLETED'],['2','HANDOFF']])('clears the timer on choice %s',async(text,status)=>{
    const done=await turn(text,5_000,(await turn('Oi',0)).state);
    expect(done.status).toBe(status);
    expect(done.wait).toBeUndefined();
    expect(done.state.waiting).toBeUndefined();
  });
  it('preserves old flows outside the selected scope',async()=>{
    const first=await executeAutomation(root,{text:'Oi',eventType:'MESSAGE',now:new Date(startTime)},async()=>root);
    expect(first.effects[0]?.payload.text).toBe('Olá.');
    expect(first.state.uraEpisode).toBeUndefined();
  });
  it('renews on a verified attachment without consuming a menu choice',async()=>{
    const first=await turn('Oi',0);
    const at=startTime+599_999;
    const reply=await executeAutomation(root,{text:'',eventType:'MESSAGE',now:new Date(at),payload:{uraActivityOnly:true},
      uraEpisode:{id:episode,startedAt:startTime,channelId:episode,configurationId:16,configurationRevision:4},
      inputWait:{waitId:first.wait!.waitId!,admittedAt:at}},async()=>root,first.state);
    expect(reply.wait?.deadlineAt?.getTime()).toBe(at+600_000);
    expect(reply.effects).toEqual([]);
    expect(reply.state.waiting?.invalidAttempts).toBe(0);
    expect(automationMessageInput({uraActivityOnly:true,text:'1'})).not.toHaveProperty('uraActivityOnly');
  });
  it('waits for the matched admission receipt and emits no second operation on uncertainty',async()=>{
    const first=await turn('Oi',0);
    const timed=await turn('',600_000,first.state,'TIMER');
    const args:RuntimeInput={text:'',eventType:'RESUME',now:new Date(startTime+700_000),
      uraEpisode:{id:episode,startedAt:startTime,channelId:episode,configurationId:16,configurationRevision:4}};
    for(const receipt of [{waitId:'old',outcome:'success'},{waitId:timed.wait!.waitId,outcome:'unknown'}]){
      const pending=await executeAutomation(root,{...args,payload:receipt},async()=>root,timed.state);
      expect(pending.status).toBe('WAITING');
      expect(pending.effects).toEqual([]);
    }
    for(const outcome of ['error','timeout']){
      await expect(executeAutomation(root,{...args,payload:{waitId:timed.wait!.waitId,outcome}},async()=>root,timed.state))
        .rejects.toThrow('AUTOMATION_URA_ADMISSION_UNCONFIRMED');
    }
    const done=await executeAutomation(root,{...args,payload:{waitId:timed.wait!.waitId,outcome:'success'}},async()=>root,timed.state);
    expect(done.status).toBe('COMPLETED');
    expect(done.effects).toEqual([]);
  });
  it('ignores a late message from the old wait until the scheduler settles the timeout',async()=>{
    const first=await turn('Oi',0);
    const late=await turn('2',600_001,first.state);
    expect(late.status).toBe('WAITING');
    expect(late.wait).toEqual(first.wait);
    expect(late.effects).toEqual([]);
  });
});

describe('test phone selection',()=>{
  afterEach(()=>vi.unstubAllEnvs());
  it('uses a physical message only when it belongs to the admitted event in the same conversation',async()=>{
    const query=vi.fn().mockResolvedValueOnce({rows:[{event_key:'message:'+episode,message_id:episode}]})
      .mockResolvedValueOnce({rows:[{event_key:'central:event',message_id:null}]})
      .mockResolvedValueOnce({rows:[{event_key:'message:'+episode,message_id:null}]});
    const tx={query} as unknown as TenantTransaction;
    const args=[tx,'org','channel','conversation','execution',startTime] as const;
    expect(await uraMirrorProof(...args)).toEqual({id:episode,admitted_at_ms:startTime});
    expect(query).toHaveBeenCalledWith(expect.stringContaining("m.direction='INCOMING'"),['org','execution','channel','conversation',startTime]);
    expect(await uraMirrorProof(...args)).toBeUndefined();
    await expect(uraMirrorProof(...args)).rejects.toThrow('AUTOMATION_URA_INGRESS_MISSING');
  });
  it('requires the configured organisation, channel, flow, version and verified conversation contact',async()=>{
    vi.stubEnv('JRC_URA_PROTOCOL_TEST_SCOPE','org/channel/flow/2');
    vi.stubEnv('JRC_URA_PROTOCOL_TEST_CONTACT_ID','contact');
    vi.stubEnv('JRC_URA_PROTOCOL_TEST_CONFIGURATION_ID','16');
    vi.stubEnv('JRC_URA_PROTOCOL_TEST_CONFIGURATION_REVISION','4');
    const query=vi.fn().mockResolvedValueOnce({rowCount:0}).mockResolvedValueOnce({rowCount:1});
    const tx={query} as unknown as TenantTransaction;
    expect(await uraProtocolTarget(tx,'org','channel','flow',1,'conversation')).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
    expect(await uraProtocolTarget(tx,'org','channel','flow',2,'other')).toBeUndefined();
    expect(await uraProtocolTarget(tx,'org','channel','flow',2,'selected')).toEqual({channelId:'channel',configurationId:16,configurationRevision:4});
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("recipient_kind='INDIVIDUAL'"),['org','selected','channel','contact']);
  });
});
