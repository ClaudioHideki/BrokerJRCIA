import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {createCoreDirectory,signCoreBinding} from '../../src/modules/jade-identity/core-directory.js';

const organizationId=randomUUID(),secret=randomBytes(32),sender='55'+'0'.repeat(11);
const scope={organizationId,sender,purpose:'SUPPORT' as const,executionId:randomUUID(),conversationId:randomUUID(),
  channelId:randomUUID(),cycleId:randomUUID(),waitId:randomUUID()};
const binding={organizationId,sender,btv:'2',ksys:'3',billingAuthorized:true,verifiedAt:Date.now()};
const document='123456789'+'09';
const match={organizationId,sender,customerRef:'2',document,billingAuthorized:true};

it('resolves one signed current phone mapping, then requires an independent ERP verification for either purpose',async()=>{
 const signed=signCoreBinding(binding,secret);
 const check=vi.fn(async()=>match);
 const data=JSON.stringify([signed]);
 expect(data).not.toContain(sender);
 const d=createCoreDirectory({organizationId,secret,raw:data,check});
 expect(await d.identify(scope)).toMatchObject({customerRef:'3'});
 expect(check).not.toHaveBeenCalled();
 expect(await d.verify(scope,document)).toMatchObject({customerRef:'3',document});
 expect(await d.verify({...scope,purpose:'BILLING'},document)).toMatchObject({customerRef:'2'});
 expect(await d.identify({...scope,sender:'55'+'1'.repeat(11)})).toBeNull();
 expect(await d.verify({...scope,organizationId:randomUUID()},document)).toBeNull();
 check.mockResolvedValueOnce({...match,customerRef:'9'});
 expect(await d.verify(scope,document)).toBeNull();
 check.mockResolvedValueOnce({...match,billingAuthorized:false});
 expect(await d.verify({...scope,purpose:'BILLING'},document)).toBeNull();
});
it('rejects duplicate, stale, modified and missing directory bindings and never grants billing by inference',async()=>{
 const signed=signCoreBinding(binding,secret);
 const check=vi.fn(async()=>match);
 for(const rows of [[],[signed,signed],[{...signed,ksys:'4'}],[{...signed,organizationId:randomUUID()}]]){
   expect(await createCoreDirectory({organizationId,secret,raw:JSON.stringify(rows),check}).identify(scope)).toBeNull();
 }
 const current=createCoreDirectory({organizationId,secret,raw:JSON.stringify([signed]),check,now:()=>binding.verifiedAt+3600001});
 expect(await current.identify(scope)).toBeNull();
 const limited=signCoreBinding({...binding,billingAuthorized:false},secret);
 expect(await createCoreDirectory({organizationId,secret,raw:JSON.stringify([limited]),check}).identify({...scope,purpose:'BILLING'})).toBeNull();
 expect(check).not.toHaveBeenCalled();
});
