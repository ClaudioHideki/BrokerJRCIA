import {expect,it,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {createInteractiveTurns} from '../../src/commands/branef-interactive.js';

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
