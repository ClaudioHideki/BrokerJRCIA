import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createJadeBridge } from '../../src/modules/automations/jade-native-bridge.js';
import { signCoreGrant } from '../../src/modules/jade-identity/core-grants.js';
import { jadeSteps } from '../../src/modules/automations/jade-native-runtime.js';

// Only the attendance and database context are synthetic. Exercise the actual
// bridge, grant verification, CORE adapters and dispatcher with in-memory GETs.
vi.mock('../../src/modules/attendance/repository.js',async original=>({
  ...await original<typeof import('../../src/modules/attendance/repository.js')>(),
  lockAttendanceChannelRead:async()=>{},
  resolveAttendanceScope:async(tx:{destination:unknown})=>tx.destination,
}));
vi.mock('../../src/modules/attendance/runtime-authority.js',()=>({runtimeAuthorityAllows:async()=>true}));

function fixture(purpose:'SUPPORT'|'BILLING',mode:'read'|'write'|'default'|'incomplete'){
  const organizationId=randomUUID(),channelId=randomUUID(),conversationId=randomUUID(),executionId=randomUUID();
  const destination={integrationId:randomUUID(),accountId:1,inboxId:62,destinationRevision:2};
  const credential={organizationId,credentialId:randomUUID(),credentialRevision:1};
  const origin='https://erp.example.test',documentOrigin='https://documents.example.test';
  // Give the other sector write access to detect an accidental cross-sector check.
  const billing=purpose==='BILLING',active=mode==='write'||mode==='incomplete';
  const profiles={driver:'CORE_V1',
    btv:{...credential,origin,documentOrigin,documentField:'cadastro',billingField:'permitido',
      mode:!billing||active?'EXECUTE':mode==='read'?'READ_ONLY':undefined},
    ksys:{...credential,credentialId:randomUUID(),baseUrl:origin+'/php-helpdesk',requesterId:1,typeId:2,itemId:3,
      serviceId:!billing&&mode==='incomplete'?undefined:4,writeEnabled:billing||active?true:mode==='read'?false:undefined},
  };
  const grantKey=randomBytes(32);
  const grant=signCoreGrant({organizationId,channelId,conversationId,executionId,purpose,btv:'28',ksys:'17',
    billingAuthorized:true,verifiedAt:Date.now()},grantKey);
  const calls:string[]=[],mutations:string[]=[];
  const state={conversationId,purpose,node:'',sender:'5511'+'9'.repeat(9),waitId:randomUUID(),customerRef:billing?'28':'17',
    chargeRef:null as string|null,subject:'Falha de áudio',messageId:randomUUID(),confirmationId:null as string|null};
  const tx={destination,async query(sql:string,params:unknown[]){
    if(sql.includes('FROM automation_executions e'))return {rows:[{...state}],rowCount:1};
    if(sql.includes('SELECT 1 FROM automation_outbox'))return {rows:[{}],rowCount:1};
    if(sql.includes('SET selected_charge_ref=')){mutations.push('charge');state.chargeRef=String(params[3]);return {rowCount:1};}
    if(sql.includes('SET confirmation_message_id=')){mutations.push('confirmation');state.confirmationId=state.messageId;return {rowCount:1};}
    throw Error('Unexpected storage operation');
  }};
  const bridge=createJadeBridge({
    JADE_IDENTITY_KEY:randomBytes(32).toString('base64'),JADE_CORE_GRANT_KEY:grantKey.toString('base64'),
    JADE_NATIVE_CONFIG_JSON:JSON.stringify({...destination,organizationId,channelId,automationId:randomUUID(),version:1,
      profiles,publicOrigin:'https://broker.example.test',documentOrigin}),
  },{
    transact:async(org,work)=>{expect(org).toBe(organizationId);return work(tx as never);},
    readGrants:async()=>JSON.stringify([grant]),
    resolveCredential:async()=>({type:'BEARER',revision:1,secret:{token:randomUUID()},metadata:{allowedOrigins:[origin]}}),
    ...(!billing||mode!=='incomplete'?{saveDocument:async()=>null}:{}),
    async request(req){
      const path=new URL(req.url).pathname;
      calls.push(req.method+' '+path);
      if(req.method!=='GET')throw Error('Unexpected write');
      const body=JSON.stringify(path==='/cliente'?[{codcliente:28,permitido:true}]:
        path==='/cobrancas'?[{codcliente:28,codcobranca:92,aberta:true}]:
        path==='/php-helpdesk/clientes.php'?{status:1,data:{page:1,clientes:[{COD_EMPRESA:17}]}}:
        {status:1,data:{page:1,totalPages:1,tickets:[]}});
      return {status:200,headers:{},body,bytes:Buffer.byteLength(body),outcome:'success'};
    },
  })!;
  async function dispatch(write=false){
    const nodeId=write?(billing?'billing_write':'support_write'):(billing?'billing_lookup':'support_lookup');
    state.node=nodeId;
    if(billing&&write)state.chargeRef='92'; // A pending confirmation can outlive an earlier writable profile.
    const result=await bridge.dispatch({id:randomUUID(),organizationId,channelId,conversationId,executionId,nodeId,
      kind:'IO_HTTP',ordinal:0,attempts:1,leaseToken:randomUUID(),payload:{jadeConfigVersion:1,operation:jadeSteps[nodeId]}});
    if(result.kind!=='SENT')throw Error('Dispatch failed');
    await result.commit?.(tx as never);
    return result.resumePayload;
  }
  return {calls,mutations,dispatch};
}

describe.each(['SUPPORT','BILLING'] as const)('Jade CORE_V1 · %s',purpose=>{
  const reads=purpose==='SUPPORT'?['GET /php-helpdesk/clientes.php','GET /php-helpdesk/tickets.php']:['GET /cliente','GET /cobrancas'];
  it.each(['read','default','incomplete'] as const)('reads but never offers or authorizes a write in %s mode',async mode=>{
    const f=fixture(purpose,mode);
    expect(await f.dispatch()).toEqual({outcome:'success',output:'REVIEW'});
    expect(await f.dispatch(true)).toEqual({outcome:'client_error',output:'REVIEW'});
    expect(f.calls).toEqual(reads);
    expect(f.mutations).toEqual([]);
  });
  it('still offers written confirmation when the matching operation is available',async()=>{
    const f=fixture(purpose,'write');
    expect(await f.dispatch()).toEqual({outcome:'success',output:'CLEAR'});
    expect(f.calls).toEqual(reads);
    expect(f.mutations).toEqual(purpose==='BILLING'?['charge']:[]);
  });
});
