import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {createConfiguredJadeErp} from '../../src/modules/jade-identity/configured.js';

const scope={organizationId:randomUUID(),channelId:randomUUID(),conversationId:randomUUID(),cycleId:randomUUID(),
  executionId:randomUUID(),waitId:randomUUID(),sender:'55'+'0'.repeat(11),purpose:'SUPPORT' as const};
const credentialId=randomUUID(),customerRef=randomUUID(),document='123456789'+'09';
const profiles=Object.fromEntries(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
  'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET'].map(key=>[key,
  {credentialId,credentialRevision:1,url:'https://erp.example.test/'+key}]));
const identity={verified:true as const,customerRef};
function fixture(config:unknown=profiles){
  const state={calls:0,replace:{} as Record<string,unknown>};
  const {erp,operations}=createConfiguredJadeErp({
    organizationId:scope.organizationId,profiles:config,secret:randomBytes(32),authorize:async()=>true,
    transact:async()=>{throw Error('no writes in read-only test')},
    resolveCredential:async()=>({revision:1,type:'BEARER',secret:{token:randomBytes(12).toString('hex')},metadata:{allowedOrigins:['https://erp.example.test']}}),
    async request({body}){
      state.calls++;
      const {version,organizationId,requestId,operation}=JSON.parse(body!);
      const response={version,organizationId,requestId,operation,customerRef,
        ...(['IDENTIFY','VERIFY'].includes(operation)?{unique:true,authorized:true,registeredSender:scope.sender,billingAuthorized:true}:
          operation==='KSYS_CHECK_TICKET_DUPLICATE'?{duplicate:false}:{found:true}),
        ...(operation==='VERIFY'?{registeredDocument:document,documentVerified:true}:{}),...state.replace};
      return {status:200,bytes:240,body:JSON.stringify(response),headers:{},outcome:'success'};
    },
  });
  return {erp,operations,state};
}
it('contrato da Jade | ignora perfis parciais ou de outra organização antes de resolver credenciais',async()=>{
  const other={...scope,organizationId:randomUUID()};
  const disabled=fixture({...profiles,VERIFY:undefined});
  expect(await disabled.erp.identify(scope)).toBeNull();
  expect(disabled.state.calls).toBe(0);
  const {erp,operations,state}=fixture();
  expect(await erp.identify(other)).toBeNull();
  expect(await operations.execute(other,identity,{kind:'BTV_FIND_CLIENT'})).toEqual({kind:'BLOCKED'});
  expect(state.calls).toBe(0);
});
it('contrato da Jade | identifica por telefone e exige resposta inequívoca e vinculada à consulta',async()=>{
  const {erp,state}=fixture();
  expect(await erp.identify(scope)).toEqual({organizationId:scope.organizationId,sender:scope.sender,customerRef,billingAuthorized:true});
  expect(await erp.verify(scope,document)).toMatchObject({customerRef,document});
  for(const bad of [{version:2},{operation:'IDENTIFY'},{organizationId:randomUUID()},{requestId:randomUUID()},
    {customerRef:undefined},{authorized:false},{unique:false},{registeredSender:undefined},{documentVerified:false},
    {registeredDocument:undefined},{billingAuthorized:undefined},{ignored:'extra'}]){
    state.replace=bad;
    expect(await erp.verify(scope,document)).toBeNull();
  }
});
it('contrato da Jade | só aceita resposta explícita de consulta KSYS vinculada ao cadastro',async()=>{
  const {operations,state}=fixture();
  const check={kind:'KSYS_CHECK_TICKET_DUPLICATE' as const,subject:'teste'};
  expect(await operations.execute(scope,identity,check)).toEqual({kind:'SUCCESS',customerRef,duplicate:false});
  for(const bad of [{duplicate:undefined},{duplicate:'false'},{customerRef:randomUUID()},{requestId:randomUUID()}]){
    state.replace=bad;
    expect(await operations.execute(scope,identity,check)).toEqual({kind:'BLOCKED'});
  }
});
