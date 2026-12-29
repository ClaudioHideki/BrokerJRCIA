import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import type {JadeIdentityScope} from '../../src/modules/jade-identity/contracts.js';
import {resolveCoreGrant,signCoreGrant} from '../../src/modules/jade-identity/core-grants.js';

const secret=randomBytes(32),verifiedAt=Date.now();
const ids={organizationId:randomUUID(),channelId:randomUUID(),conversationId:randomUUID(),executionId:randomUUID()};
const scope:JadeIdentityScope={...ids,cycleId:randomUUID(),waitId:randomUUID(),purpose:'SUPPORT',sender:''};
const support={...ids,purpose:'SUPPORT' as const,btv:'21',ksys:'43',verifiedAt,billingAuthorized:false};
const billing={...ids,purpose:'BILLING' as const,btv:'21',verifiedAt,billingAuthorized:true};
const signed=signCoreGrant(support,secret);
const run=(rows:unknown[],active=scope,age=0)=>resolveCoreGrant({raw:JSON.stringify(rows),secret,scope:active,now:()=>verifiedAt+age});

it('uses the authenticated scope and ERP codes, independently of the sender and wait',()=>{
  const rows=[signed,signCoreGrant(billing,secret)];
  const expected={btv:'21',customerRef:'43',billingAuthorized:false};
  expect(run(rows)).toEqual(expected);
  expect(run(rows,{...scope,sender:'not-an-identifier',waitId:randomUUID()})).toEqual(expected);
  expect(run(rows,{...scope,purpose:'BILLING'})).toEqual({btv:'21',customerRef:'21',billingAuthorized:true});
  expect(Object.keys(signed).sort()).toEqual([...Object.keys(support),'signature'].sort());
});
it('requires exact tenant, channel, conversation, execution and purpose',()=>{
  for(const field of Object.keys(ids))expect(run([signed],{...scope,[field]:randomUUID()})).toBeNull();
  expect(run([signed],{...scope,purpose:'BILLING'})).toBeNull();
  expect(run([signCoreGrant({...billing,billingAuthorized:false},secret)],{...scope,purpose:'BILLING'})).toBeNull();
});
it('rejects future, expired and ambiguous grants',()=>{
  expect(run([signed],scope,599999)).toBeTruthy();
  for(const age of [-1,600000,Number.NaN])expect(run([signed],scope,age)).toBeNull();
  expect(run([signed,signed])).toBeNull();
  expect(run([signed,signCoreGrant({...support,ksys:'44'},secret)])).toBeNull();
});
it('authenticates every submitted field and rejects a different key',()=>{
  for(const [key,value] of Object.entries({btv:'7',ksys:'5',billingAuthorized:true,verifiedAt:verifiedAt-1,
    signature:'x'.repeat(43),sender:'unexpected'}))expect(run([{...signed,[key]:value}])).toBeNull();
  for(const field of Object.keys(ids)){
    const replacement=randomUUID();
    expect(run([{...signed,[field]:replacement}],{...scope,[field]:replacement})).toBeNull();
  }
  expect(run([{...signCoreGrant({...billing,ksys:'43'},secret),purpose:'SUPPORT'}])).toBeNull();
  for(const key of [randomBytes(32),randomBytes(31)])expect(resolveCoreGrant({raw:JSON.stringify([signed]),secret:key,scope})).toBeNull();
});
it('refuses unsupported fields, personal identifiers, missing KSYS for support and weak keys',()=>{
  for(const patch of [{sender:'unexpected'},{document:'unexpected'},{ksys:undefined},{btv:'0'},{ksys:'name'},
    {btv:'55'+'2'.repeat(11)},{ksys:'1'.repeat(10)},{btv:'123456789'+'09'},{verifiedAt:0}]){
    expect(()=>signCoreGrant({...support,...patch},secret)).toThrow();
  }
  expect(()=>signCoreGrant(support,randomBytes(31))).toThrow();
});
it('bounds and validates the signed JSON list',()=>{
  for(const raw of ['','{','{}','[]',' '.repeat(65537)])expect(resolveCoreGrant({raw,secret,scope})).toBeNull();
  const other=signCoreGrant({...support,executionId:randomUUID()},secret);
  const rows=[signed,...Array.from({length:99},()=>signCoreGrant({...support,executionId:randomUUID()},secret))];
  expect(run(rows)).toBeTruthy();
  expect(run([...rows,other])).toBeNull();
  expect(run([signed,{...other,ksys:'77'}])).toBeNull();
});
