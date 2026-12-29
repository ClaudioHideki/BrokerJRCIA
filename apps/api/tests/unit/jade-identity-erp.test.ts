import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {createJadeErpHttp,createJadeErpIdentityAdapter} from '../../src/modules/jade-identity/erp.js';
import type {AutomationHttpRequest} from '../../src/modules/automation-integrations/safe-http.js';

const scope={organizationId:randomUUID(),channelId:randomUUID(),conversationId:randomUUID(),cycleId:randomUUID(),
  executionId:randomUUID(),waitId:randomUUID(),sender:'55'+'0'.repeat(11),purpose:'SUPPORT' as const};
it('Bem-te-vi | apenas contrato da empresa, credencial revisionada, HTTPS sem redirecionamento nem dados na URL',async()=>{
  const token=randomBytes(20).toString('hex'),credentialId=randomUUID(),customerRef=randomUUID();
  let calls=0;
  const requested:AutomationHttpRequest[]=[];
  const current={organizationId:scope.organizationId,credentialId,credentialRevision:2,url:'https://erp.example.test/read'};
  const adapter=createJadeErpIdentityAdapter({
    async profile(org,operation){
      if(org!==scope.organizationId)return null;
      return {...current,encode:({sender,document})=>({sender,document,operation}),decode:(result)=>{
        const body=result as {customer:string};
        return {customerRef:body.customer,sender:scope.sender,billingAuthorized:false,organizationId:org};
      }};
    },
    async resolveCredential(org,id){
      if(org!==scope.organizationId||id!==credentialId)throw new Error('no credential');
      return {type:'BEARER',secret:{token},revision:2,metadata:{allowedOrigins:['https://erp.example.test']}};
    },
    async request(input){
      calls++;requested.push(input);
      return {outcome:'success',status:200,headers:{},bytes:64,body:JSON.stringify({customer:customerRef})};
    },
  });
  expect(await adapter.identify(scope)).toMatchObject({customerRef});
  expect(requested[0]).toMatchObject({url:current.url,method:'POST',headers:{authorization:'Bearer '+token},retryAttempts:0,redirectLimit:0});
  expect(JSON.parse(requested[0]!.body!)).toEqual({sender:scope.sender,operation:'IDENTIFY'});
  const document='123456789'+'09';
  await adapter.verify(scope,document);
  expect(JSON.parse(requested[1]!.body!)).toEqual({sender:scope.sender,document,operation:'VERIFY'});
  for(const change of [{organizationId:randomUUID()},{credentialRevision:3},{url:'https://other.example.test/read'},
    {url:'http://erp.example.test/read'},{url:current.url+'?q=1'}]){
    const reset={...current};
    Object.assign(current,change);
    expect(await adapter.identify(scope)).toBeNull();
    Object.assign(current,reset);
  }
  expect(calls).toBe(2);
});

it('allows a bounded supplier GET only via typed query parameters',async()=>{
 const calls:AutomationHttpRequest[]=[];
 const prepare=createJadeErpHttp({resolveCredential:async()=>({type:'HTTP_HEADER',revision:1,secret:{name:'x-access',value:'synthetic'},metadata:{allowedOrigins:['https://erp.example.test']}}),
   async request(req){calls.push(req);return {status:200,outcome:'success',bytes:2,headers:{},body:'{}'};}});
 const cfg={organizationId:scope.organizationId,credentialId:randomUUID(),credentialRevision:1,url:'https://erp.example.test/cliente',
   method:'GET' as const,query:()=>({codcliente:'2&3'}),encode:()=>({ignored:true}),decode:()=>true};
 const get=await prepare(scope.organizationId,cfg,{});
 expect(await get!()).toBe(true);
 expect(calls[0]).toMatchObject({method:'GET',url:cfg.url+'?codcliente=2%263',retryAttempts:0,redirectLimit:0});
 expect(calls[0]?.body).toBeUndefined();
 expect(await prepare(scope.organizationId,{...cfg,query:()=>({unsafe:'x'.repeat(2200)})},{})).toBeNull();
 expect(await prepare(scope.organizationId,{...cfg,method:'POST'},{})).toBeNull();
});

it('restricts the paired credentials to the reviewed KSYS provider, tenant, method, origin and path',async()=>{
  const calls:AutomationHttpRequest[]=[];
  const ksys='https://api.ksys.net.br',other='https://erp.example.test';
  let allowedOrigin=ksys;
  const prepare=createJadeErpHttp({
    resolveCredential:async()=>({type:'BEARER',secret:{token:randomUUID()},revision:1,metadata:{allowedOrigins:[allowedOrigin]}}),
    async request(req){calls.push(req);return {status:200,outcome:'success',bytes:2,headers:{},body:'{}'};},
  });
  const base={organizationId:scope.organizationId,credentialId:randomUUID(),credentialRevision:1,
    url:ksys+'/php-helpdesk/clientes.php',method:'GET' as const,query:()=>({}),encode:()=>({}),decode:()=>true};
  const pair={...base,provider:'KSYS' as const,bemteviCredentialId:randomUUID(),bemteviCredentialRevision:1};
  const combined={...base,provider:'KSYS' as const,authMode:'CUSTOM_AUTH' as const};
  for(const profile of [base,{...base,provider:'KSYS' as const},{...pair,provider:'BTV' as const},
    {...combined,provider:'BTV' as const},{...combined,url:ksys+'/php-helpdesk/other.php'},
    {...combined,url:ksys+'/php-helpdesk/criar_solicitacao.php'},{...combined,url:other+'/php-helpdesk/clientes.php'},
    {...pair,authMode:'CUSTOM_AUTH' as const},
    {...pair,organizationId:randomUUID()},{...pair,url:ksys+'/php-helpdesk/other.php'},
    {...pair,url:ksys+'/php-helpdesk/criar_solicitacao.php'},{...pair,url:other+'/php-helpdesk/clientes.php'}]){
    allowedOrigin=new URL(profile.url).origin;
    const send=await prepare(scope.organizationId,profile,{});
    expect(send).toBeNull();
  }
  expect(calls).toHaveLength(0);
});
