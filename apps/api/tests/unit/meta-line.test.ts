import {it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {readLineGrants,lineScope,LineCommand,deliveryKey} from '../../src/modules/meta-onboarding/line-policy.js';
const record={owner:randomUUID(),business:randomUUID(),host:randomUUID(),channel:randomUUID(),key:randomUUID(),origin:'https://center.example.com',account:4,inbox:9,revision:1,waba:'12345',phone:'23456',since:'2026-01-01T00:00:00Z',until:'2026-01-03T00:00:00Z',mode:'RELAY',templates:['notice:pt_BR']};
const at=new Date('2026-01-02T00:00:00Z');
const policy=readLineGrants(JSON.stringify([record]));
const caller={host:record.host,key:record.key,account:4,inbox:9,origin:record.origin,revision:1};
it('defaults to no delegation, restricts by key, tenant, origin, inbox and revision',()=>{
 expect(readLineGrants(undefined)).toEqual([]);
 expect(lineScope(policy,caller,at)).toEqual(record);
 for(const patch of [{host:record.business},{key:randomUUID()},{account:5},{inbox:10},{origin:'https://wrong.example.com'},{revision:2}])
  expect(lineScope(policy,{...caller,...patch},at)).toBeUndefined();
 expect(lineScope(policy,caller,new Date(record.until))).toBeUndefined();
});
it('rejects overlapping boxes, channels, asset grants, invalid dates and insecure origins',()=>{
 for(const patch of [{},{origin:'http://local'},{since:record.until},{since:record.until,until:record.since},{phone:'1'},{mode:'ALL'}])
  expect(()=>readLineGrants(JSON.stringify([record,{...record,...patch}]))).toThrow();
 expect(()=>readLineGrants(JSON.stringify([{...record,origin:'http://local'}]))).toThrow();
 expect(()=>readLineGrants(JSON.stringify([{...record,since:record.until}]))).toThrow();
});
it('does not accept arbitrary recipients, identities, idempotency headers or template escapes',()=>{
 const cmd={action:'template',conversation:randomUUID(),campaign:3,delivery:8,name:'notice',language:'pt_BR',variables:['x']};
 expect(LineCommand.parse(cmd)).toEqual(cmd);
 for(const p of [{owner:record.owner},{to:'+15550000000'},{name:'not valid'},{variables:[{}]},{campaign:0},{delivery:-1}])
  expect(LineCommand.safeParse({...cmd,...p}).success).toBe(false);
 const parsed=LineCommand.parse(cmd);
 if(parsed.action!=='template')throw Error();
 expect(deliveryKey(policy[0]!,parsed)).toBe(deliveryKey(policy[0]!,{...parsed,variables:['changed']}));
 expect(deliveryKey(policy[0]!,parsed)).not.toBe(deliveryKey(policy[0]!,{...parsed,delivery:10}));
});
