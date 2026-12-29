import {randomBytes,randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {createJadeOperations,type JadeOperation,type JadeOperationReply} from '../../src/modules/jade-identity/operations.js';
import type {JadeReceipts} from '../../src/modules/jade-identity/receipts.js';

function fixture(){
  const secret=randomBytes(32),credentialId=randomUUID();
  const scope={organizationId:randomUUID(),channelId:randomUUID(),conversationId:randomUUID(),cycleId:randomUUID(),
    executionId:randomUUID(),waitId:randomUUID(),sender:'55'+'0'.repeat(11),purpose:'SUPPORT' as const};
  const identity={verified:true as const,customerRef:randomUUID()};
  const config={granted:true,duplicate:false as boolean|undefined,chargeRef:randomUUID(),mismatch:false,offline:false,
    reference:randomUUID(),asks:[] as string[],receipt:null as null|{state:string;hash:string;reference?:string}};
  const receipts:JadeReceipts={
    async lookup(claim){
      if(!config.receipt)return null;
      if(config.receipt.hash!==claim.requestHash)return {kind:'CONFLICT'};
      if(config.receipt.reference)return {kind:'REPLAY',reference:config.receipt.reference};
      return {kind:config.receipt.state==='UNKNOWN'?'UNKNOWN':'PENDING'};
    },
    async reserve(claim){
      if(config.receipt?.hash&&config.receipt.hash!==claim.requestHash)return {kind:'CONFLICT'};
      if(config.receipt?.reference)return {kind:'REPLAY',reference:config.receipt.reference};
      if(config.receipt)return {kind:config.receipt.state==='UNKNOWN'?'UNKNOWN':'PENDING'};
      config.receipt={state:'PENDING',hash:claim.requestHash};
      return {kind:'RESERVED'};
    },
    async confirm(claim,reference){
      config.receipt={state:'CONFIRMED',hash:claim.requestHash,reference};return true;
    },
    async uncertain(claim){config.receipt={state:'UNKNOWN',hash:claim.requestHash}},
  };
  const ops=createJadeOperations({secret,receipts,
    authorize:async()=>config.granted,
    async profile(org,kind){
      return {url:'https://erp.example.test/read',organizationId:org,credentialId,credentialRevision:1,
        encode:({operation})=>({kind:operation.kind}),decode:body=>body as JadeOperationReply};
    },
    async resolveCredential(){
      return {type:'BEARER',secret:{token:secret.toString('hex')},revision:1,metadata:{allowedOrigins:['https://erp.example.test']}};
    },
    async request({body,headers}){
      const {kind}=JSON.parse(body!);
      config.asks.push(kind);
      const write=kind==='KSYS_CREATE_TICKET'||kind==='BTV_SECOND_COPY';
      if(write&&(config.offline||!headers?.['idempotency-key']))throw Error('unknown');
      const reply={organizationId:scope.organizationId,customerRef:config.mismatch?randomUUID():identity.customerRef,
        billingAuthorized:true,chargeRef:config.chargeRef,
        ...(write?{confirmed:true,reference:config.reference}:kind==='BTV_GET_CLIENT_CONTEXT'?{chargeRefs:[config.chargeRef]}:
          kind==='KSYS_CHECK_TICKET_DUPLICATE'?{duplicate:config.duplicate}:{})};
      return {status:200,outcome:'success',headers:{},body:JSON.stringify(reply),bytes:120};
    },
  });
  const ticket:JadeOperation={kind:'KSYS_CREATE_TICKET',subject:'teste',description:'sintético',confirmationId:randomUUID()};
  return {scope,identity,config,ops,ticket};
}
it('KSYS | sem autorização, confirmação, vínculo ou negativa explícita de duplicidade não abre chamado',async()=>{
  for(const reason of ['not granted','duplicate','missing','customer','identity','no confirmation']){
    const {scope,identity,config,ops,ticket}=fixture();
    if(reason==='not granted')config.granted=false;
    if(reason==='duplicate')config.duplicate=true;
    if(reason==='missing')config.duplicate=undefined;
    if(reason==='customer')config.mismatch=true;
    if(reason==='no confirmation')Object.assign(ticket,{confirmationId:''});
    expect(await ops.execute(scope,reason==='identity'?{verified:false}:identity,ticket)).toEqual({kind:'BLOCKED'});
    expect(config.asks).not.toContain('KSYS_CREATE_TICKET');
  }
});
it('KSYS | confirma uma vez, retorna recibo em repetição e rejeita outra ação com a mesma confirmação',async()=>{
  const {scope,identity,config,ops,ticket}=fixture();
  expect(await ops.execute(scope,identity,ticket)).toEqual({kind:'CONFIRMED',reference:config.reference});
  expect(await ops.execute(scope,identity,ticket)).toEqual({kind:'REPLAY',reference:config.reference});
  const conflict=Object.assign({...ticket},{subject:'alterado'});
  expect(await ops.execute(scope,identity,conflict)).toEqual({kind:'CONFLICT'});
  expect(config.asks.filter(k=>k==='KSYS_CREATE_TICKET')).toHaveLength(1);
});
it('Bem-te-vi | só emite para a cobrança do cadastro e não repete tentativa após perda de recibo',async()=>{
  const {scope,identity,config,ops}=fixture();
  const finance={...scope,purpose:'BILLING' as const};
  const operation:JadeOperation={kind:'BTV_SECOND_COPY',chargeRef:config.chargeRef,confirmationId:randomUUID()};
  expect(await ops.execute(scope,identity,operation)).toEqual({kind:'BLOCKED'});
  expect(await ops.execute(finance,identity,{...operation,chargeRef:randomUUID()})).toEqual({kind:'BLOCKED'});
  config.offline=true;
  expect(await ops.execute(finance,identity,operation)).toEqual({kind:'UNKNOWN'});
  config.offline=false;
  expect(await ops.execute(finance,identity,operation)).toEqual({kind:'UNKNOWN'});
  expect(config.asks.filter(k=>k==='BTV_SECOND_COPY')).toHaveLength(1);
});
