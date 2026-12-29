import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {createCoreDirectory,redisCoreGrants} from '../../src/modules/jade-identity/core-directory.js';
import {signCoreGrant} from '../../src/modules/jade-identity/core-grants.js';

const organizationId=randomUUID(),secret=randomBytes(32),sender='55'+'0'.repeat(11);
const scope={organizationId,sender,purpose:'SUPPORT' as const,executionId:randomUUID(),conversationId:randomUUID(),
  channelId:randomUUID(),cycleId:randomUUID(),waitId:randomUUID()};
const document='11222333'+'000181';
const match={organizationId,sender,customerRef:'2',document,billingAuthorized:true};
const grant={organizationId,channelId:scope.channelId,conversationId:scope.conversationId,executionId:scope.executionId,
  btv:'2',ksys:'3',purpose:scope.purpose,billingAuthorized:false,verifiedAt:Date.now()};

it('identifica pelo CNPJ sem cadastrar telefone e sem transformar identificação em acesso',async()=>{
 const check=vi.fn(async()=>match);
 const d=createCoreDirectory({organizationId,secret,check});
 expect(d.documentType).toBe('CNPJ');
 expect(await d.identify(scope)).toBeNull();
 expect(check).not.toHaveBeenCalled();
 expect(await d.verify(scope,document)).toMatchObject({companyOnly:true,billingAuthorized:false});
 expect(await d.verify({...scope,purpose:'BILLING'},document)).toMatchObject({companyOnly:true});
 expect(await d.verify({...scope,organizationId:randomUUID()},document)).toBeNull();
 expect(await d.verify(scope,'123456789'+'09')).toBeNull();
 expect(check).toHaveBeenCalledTimes(2);
});
it('a permissão é da execução e empresa, independente de o telefone ser reconhecido',async()=>{
 const check=vi.fn(async(s:string)=>({...match,sender:s,recognizedContact:false}));
 let data=JSON.stringify([signCoreGrant(grant,secret)]);
 const d=createCoreDirectory({organizationId,secret,readGrants:async()=>data,check});
 expect(await d.verify(scope,document)).toMatchObject({customerRef:'3',document,recognizedContact:false});
 expect(await d.verify({...scope,sender:'44'+'1'.repeat(10)},document)).toMatchObject({customerRef:'3'});
 expect(await d.verify({...scope,purpose:'BILLING'},document)).toMatchObject({companyOnly:true});
 check.mockResolvedValueOnce({...match,customerRef:'9',recognizedContact:true});
 expect(await d.verify(scope,document)).toMatchObject({companyOnly:true,recognizedContact:true});
 data='';
 expect(await d.identify(scope)).toBeNull();
 expect(await d.verify(scope,document)).toMatchObject({companyOnly:true});
});
it('nunca usa reconhecimento de telefone como permissão financeira',async()=>{
 const signed=signCoreGrant({...grant,purpose:'BILLING',billingAuthorized:true},secret);
 const check=vi.fn(async()=>({...match,recognizedContact:true}));
 const d=createCoreDirectory({organizationId,secret,readGrants:async()=>JSON.stringify([signed]),check});
 const billing={...scope,purpose:'BILLING' as const};
 expect(await d.verify(billing,document)).toMatchObject({customerRef:'2',billingAuthorized:true});
 check.mockResolvedValueOnce({...match,recognizedContact:true,billingAuthorized:false});
 expect(await d.verify(billing,document)).toMatchObject({companyOnly:true,billingAuthorized:false});
 const unavailable=createCoreDirectory({organizationId,secret,readGrants:async()=>{throw Error('offline')},check});
 expect(await unavailable.verify(billing,document)).toMatchObject({companyOnly:true});
});

it('lê a autorização somente no escopo da conversa, com prazo, sem usar o número como chave',async()=>{
 const data=JSON.stringify([signCoreGrant(grant,secret)]);
 const invoke=vi.fn().mockResolvedValue(data);
 const read=redisCoreGrants({eval:invoke});
 expect(await read(scope)).toBe(data);
 expect(invoke.mock.calls[0]?.[1]).toEqual({keys:[['jrc','jade','grant','v1',organizationId,scope.channelId,scope.conversationId,scope.executionId,'SUPPORT'].join(':')],arguments:[]});
 expect(invoke.mock.calls[0]?.[0]).toContain('PTTL');
 invoke.mockRejectedValueOnce(Error('offline'));
 expect(await read(scope)).toBe('');
});
