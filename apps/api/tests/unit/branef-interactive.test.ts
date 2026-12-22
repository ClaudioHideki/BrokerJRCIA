import {expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {createInteractiveTurns,singleTurn} from '../../src/commands/branef-interactive.js';
import {withQueueNotice} from '../../src/modules/automations/branef-queue-notice.js';

it('puts one queue notice before an individual intake handoff only for its exact destination',()=>{
 const organizationId=randomUUID(),channelId=randomUUID(),integrationId=randomUUID();
 const scope=[organizationId,channelId,integrationId,7,9].join('/');
 const payload={handoffVersion:1,destination:{integrationId,accountId:7,inboxId:9},target:{teamId:1,agentId:null},intakeRequest:{input:{email:'test@example.invalid'}}};
 const effects=[{nodeId:'handoff',ordinal:0,kind:'HANDOFF' as const,payload}];
 const add=(args:Record<string,unknown>={},env=scope)=>withQueueNotice(organizationId,channelId,[{...effects[0]!,payload:{...payload,...args}}],env);
 expect(add().map(e=>e.kind)).toEqual(['SEND_TEXT','HANDOFF']);
 expect(add()[0]!.payload.text).toMatch(/fila de atendimento/);
 expect(add()[0]!.payload.text).not.toContain('@');
 expect(add()[1]!.payload).toEqual(payload);
 expect(withQueueNotice(organizationId,channelId,add(),scope)).toEqual(add());
 for(const other of ['',scope+'0',scope.replace(channelId,randomUUID()),scope.replace(organizationId,randomUUID())])
   expect(add({},other)).toHaveLength(1);
 for(const args of [{intakeRequest:{input:{},capture_error:'invalid'}},{handoffVersion:3},{target:{teamId:null,agentId:4}},{intakeRequest:null}])
   expect(add(args)).toHaveLength(1);
});

it('shares an active claim between normal and fast polls and releases the slot after failure',async()=>{
 let release!:()=>void;
 const run=vi.fn(()=>new Promise<void>(resolve=>{release=resolve;}));
 const once=singleTurn(run);
 const a=once('a'),b=once('a');
 expect(run).toHaveBeenCalledOnce();release();await Promise.all([a,b]);
 run.mockRejectedValueOnce(Error('test'));await expect(once('a')).rejects.toThrow('test');
 const c=once('a');release();await c;expect(run).toHaveBeenCalledTimes(3);
});

it('starts only after the scoped tenant was visited, serializes live turns and drains on shutdown',async()=>{
 const org=randomUUID(),channel=randomUUID(),integration=randomUUID(),controller=new AbortController();
 const ready=vi.fn(async()=>true);
 let release!:()=>void;
 const run=vi.fn(async()=>new Promise<void>(resolve=>{release=resolve;}));
 vi.useFakeTimers();
 try{
   const turns=createInteractiveTurns({scope:[org,channel,integration,7,9].join('/'),signal:controller.signal,ready,run});
   turns.observe(randomUUID());await vi.advanceTimersByTimeAsync(4000);expect(ready).not.toHaveBeenCalled();
   turns.observe(org);turns.observe(org);await vi.advanceTimersByTimeAsync(2000);
   expect(ready).toHaveBeenCalledWith(org,channel,integration,'7','9');
   expect(run).toHaveBeenCalledWith(org,channel);
   await vi.advanceTimersByTimeAsync(5000);expect(run).toHaveBeenCalledOnce();
   controller.abort();release();await turns.finish();
   await vi.advanceTimersByTimeAsync(5000);expect(run).toHaveBeenCalledOnce();
 }finally{vi.useRealTimers();}
});

it('stays idle on a bad scope or when no interactive message is due',async()=>{
 const org=randomUUID(),ready=vi.fn(async()=>false),run=vi.fn(),controller=new AbortController();
 vi.useFakeTimers();
 try{
   for(const scope of [undefined,org+'/bad',[org,randomUUID(),randomUUID(),3,13].join('/')]){
     const turns=createInteractiveTurns({scope,signal:controller.signal,ready,run});
     turns.observe(org);await vi.advanceTimersByTimeAsync(1500);
     await turns.finish();
   }
   expect(ready).toHaveBeenCalledOnce();expect(run).not.toHaveBeenCalled();
 }finally{vi.useRealTimers();}
});

it('coalesces bursts, retains a wake during delivery and ignores notifications before admission and after shutdown',async()=>{
 vi.useFakeTimers();
 try {
  const org=randomUUID(),ctl=new AbortController();
  let release!:()=>void;
  const run=vi.fn(async()=>{}).mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const turns=createInteractiveTurns({scope:[org,randomUUID(),randomUUID(),7,13].join('/'),signal:ctl.signal,ready:async()=>true,run,intervalMs:3000});
  turns.wake();await vi.advanceTimersByTimeAsync(100);expect(run).not.toHaveBeenCalled();
  turns.observe(org);for(let n=0;n<10;n++)turns.wake();
  await vi.advanceTimersByTimeAsync(100);expect(run).toHaveBeenCalledOnce();
  turns.wake();turns.wake();await vi.advanceTimersByTimeAsync(500);expect(run).toHaveBeenCalledOnce();
  release();await vi.advanceTimersByTimeAsync(100);expect(run).toHaveBeenCalledTimes(2);
  ctl.abort();await turns.finish();turns.wake();await vi.advanceTimersByTimeAsync(4000);expect(run).toHaveBeenCalledTimes(2);
 }finally{vi.useRealTimers();}
});
