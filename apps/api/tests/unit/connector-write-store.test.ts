import {it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import type {TenantTransaction} from '../../src/db/tenant-transaction.js';
import {createConnectorWriteStore} from '../../src/modules/automations/connector-write-store.js';

it('uses a committed insert followed by a separate scoped decision on conflicts',async()=>{
 const c={organizationId:randomUUID(),key:'jrc-v1-'+'f'.repeat(64),requestHash:'a'.repeat(64),attemptId:randomUUID(),operation:'glpi.ticket.create'};
 const receipt={status:'CONFIRMED' as const,operation:c.operation,key:c.key,requestHash:c.requestHash,reference:'r'};
 const query=vi.fn();
 const store=createConnectorWriteStore(async(org,work)=>{
  expect(org).toBe(c.organizationId);
  return work({query} as unknown as TenantTransaction);
 });
 query.mockResolvedValueOnce({rowCount:1});
 expect(await store.reserve(c)).toEqual({kind:'RESERVED'});
 expect(query.mock.calls[0]![0]).toMatch(/ON CONFLICT.*DO NOTHING/i);
 for(const [status,kind] of [['CONFIRMED','CONFIRMED'],['PENDING','PENDING'],['UNKNOWN','UNKNOWN'],['INVALID','UNKNOWN']] as const){
  query.mockResolvedValueOnce({rowCount:0}).mockResolvedValueOnce({rows:[{status,operation:c.operation,request_hash:c.requestHash,reference:'r'}]});
  const actual=await store.reserve(c);
  expect(actual.kind).toBe(kind);
  if(kind==='CONFIRMED')expect(actual).toEqual({kind,receipt});
 }
 query.mockResolvedValueOnce({rowCount:0}).mockResolvedValueOnce({rows:[]});
 expect(await store.reserve(c)).toEqual({kind:'UNKNOWN'});
 query.mockResolvedValueOnce({rowCount:0}).mockResolvedValueOnce({rows:[{status:'CONFIRMED',request_hash:'b',operation:c.operation,reference:'r'}]});
 expect(await store.reserve(c)).toEqual({kind:'CONFLICT'});
 expect(await store.confirm(c,{...receipt,key:'other'})).toBe(false);
 query.mockResolvedValueOnce({rowCount:0});
 expect(await store.confirm(c,receipt)).toBe(false);
 expect(query.mock.calls.at(-1)![1]).toContain(c.attemptId);
 await store.uncertain(c);
 expect(query.mock.calls.at(-1)![0]).toMatch(/status='PENDING'/);
 expect(query.mock.calls.at(-1)![1]).toContain(c.attemptId);
});
