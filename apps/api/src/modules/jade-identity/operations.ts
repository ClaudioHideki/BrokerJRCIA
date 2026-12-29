import {createHmac,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {JadeIdentityBindingSchema,type JadeIdentityScope,type JadeIdentityResult} from './contracts.js';
import {createJadeErpHttp,type JadeErpHttpOptions,type JadeErpProfile} from './erp.js';
import type {JadeReceipts,JadeWriteClaim} from './receipts.js';

const ref=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/);
const subject=z.string().trim().min(1).max(180);
const operationSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('BTV_FIND_CLIENT')}),
  z.strictObject({kind:z.literal('BTV_GET_CLIENT_CONTEXT')}),
  z.strictObject({kind:z.literal('KSYS_FIND_CLIENT')}),
  z.strictObject({kind:z.literal('KSYS_CHECK_TICKET_DUPLICATE'),subject}),
  z.strictObject({kind:z.literal('KSYS_CREATE_TICKET'),subject,description:z.string().trim().min(1).max(2500),confirmationId:z.uuid()}),
  z.strictObject({kind:z.literal('BTV_SECOND_COPY'),chargeRef:ref,confirmationId:z.uuid()}),
]);
export type JadeOperation=z.infer<typeof operationSchema>;
export interface JadeOperationReply {
  organizationId:string;
  customerRef:string;
  billingAuthorized?:boolean;
  chargeRefs?:string[];
  chargeRef?:string;
  duplicate?:boolean;
  reference?:string;
  confirmed?:boolean;
}
export type JadeOperationResult=
  | {kind:'SUCCESS';customerRef:string;chargeRefs?:string[];duplicate?:boolean;reference?:string}
  | {kind:'CONFIRMED'|'REPLAY';reference:string}
  | {kind:'BLOCKED'|'UNKNOWN'|'PENDING'|'CONFLICT'};
type Verified=Extract<JadeIdentityResult,{verified:true}>;
type Write=Extract<JadeOperation,{confirmationId:string}>;
export interface JadeOperationOptions extends JadeErpHttpOptions {
  secret:Buffer;
  receipts:JadeReceipts;
  /** Check persisted identity, current ownership and, for writes, a distinct customer confirmation for this exact action. */
  authorize(scope:JadeIdentityScope,identity:Verified,operation:JadeOperation):Promise<boolean>;
  prepareDirect?:(scope:JadeIdentityScope,customerRef:string,operation:JadeOperation,idempotencyKey?:string)=>Promise<null|(()=>Promise<JadeOperationReply|null>)>;
  profile(org:string,kind:JadeOperation['kind']):Promise<JadeErpProfile<{customerRef:string;operation:JadeOperation},JadeOperationReply>|null>;
}
const blocked={kind:'BLOCKED'} as const;
const verifiedIdentity=z.strictObject({verified:z.literal(true),customerRef:ref});
const scopeSchema=JadeIdentityBindingSchema.extend({sender:z.string().regex(/^[1-9][0-9]{7,14}$/)});

function claimFor(secret:Buffer,scope:JadeIdentityScope,customerRef:string,write:Write):JadeWriteClaim{
  const hash=(...data:unknown[])=>createHmac('sha256',secret).update(JSON.stringify(['jade.operation.v1',...data])).digest('hex');
  const {organizationId,channelId,conversationId,cycleId}=scope;
  const {confirmationId,...payload}=write;
  const target=write.kind==='BTV_SECOND_COPY'?write.chargeRef:write.subject.trim().toLowerCase();
  const businessHash=hash('business',organizationId,channelId,conversationId,cycleId,customerRef,write.kind,target);
  return {organizationId,operation:write.kind,confirmationId,businessHash,attemptId:randomUUID(),
    requestHash:hash('request',businessHash,payload)};
}

export function createJadeOperations(options:JadeOperationOptions){
  if(options.secret.length<32)throw new Error('JADE_OPERATIONS_CONFIGURATION_INVALID');
  const prepare=createJadeErpHttp(options);
  const {receipts}=options;

  async function run(scope:JadeIdentityScope,identity:Verified,op:JadeOperation):Promise<JadeOperationResult>{
    const {organizationId,purpose}=scope;
    const {customerRef}=identity;
    if((op.kind.startsWith('KSYS_')&&purpose!=='SUPPORT')
      ||(['BTV_SECOND_COPY','BTV_GET_CLIENT_CONTEXT'].includes(op.kind)&&purpose!=='BILLING')
      ||customerRef===scope.sender||!await options.authorize(scope,identity,op))return blocked;
    const isCurrent=(reply:JadeOperationReply|null):reply is JadeOperationReply=>!!reply
      &&reply.organizationId===organizationId&&reply.customerRef===customerRef;
    if(!('confirmationId' in op)){
      const dispatch=options.prepareDirect?await options.prepareDirect(scope,customerRef,op):
        await prepare(organizationId,await options.profile(organizationId,op.kind),{customerRef,operation:op});
      if(!dispatch)return blocked;
      const reply=await dispatch();
      if(!isCurrent(reply))return blocked;
      if(op.kind==='KSYS_CHECK_TICKET_DUPLICATE'){
        if(typeof reply.duplicate!=='boolean')return blocked;
        return {kind:'SUCCESS',customerRef,duplicate:reply.duplicate,
          ...(reply.duplicate&&ref.safeParse(reply.reference).success?{reference:reply.reference!}:{})};
      }
      if(op.kind==='BTV_GET_CLIENT_CONTEXT'){
        const charges=z.array(ref).max(100).safeParse(reply.chargeRefs);
        if(reply.billingAuthorized!==true||!charges.success||new Set(charges.data).size!==charges.data.length)return blocked;
        return {kind:'SUCCESS',customerRef,chargeRefs:charges.data};
      }
      return {kind:'SUCCESS',customerRef};
    }

    const claim=claimFor(options.secret,scope,customerRef,op);
    const previous=await receipts.lookup(claim);
    if(previous)return previous;
    // Direct drivers already take a fresh snapshot and check ownership immediately before their POST.
    if(!options.prepareDirect&&op.kind==='KSYS_CREATE_TICKET'){
      if((await run(scope,identity,{kind:'KSYS_FIND_CLIENT'})).kind!=='SUCCESS')return blocked;
      const check=await run(scope,identity,{kind:'KSYS_CHECK_TICKET_DUPLICATE',subject:op.subject});
      if(check.kind!=='SUCCESS'||check.duplicate!==false)return blocked;
    }else if(!options.prepareDirect&&op.kind==='BTV_SECOND_COPY'){
      // The direct BTV adapter performs both owner and open-charge preflight.
      const context=await run(scope,identity,{kind:'BTV_GET_CLIENT_CONTEXT'});
      if(context.kind!=='SUCCESS'||!context.chargeRefs?.includes(op.chargeRef))return blocked;
    }
    const dispatch=options.prepareDirect?await options.prepareDirect(scope,customerRef,op,claim.businessHash):
      await prepare(organizationId,await options.profile(organizationId,op.kind),{customerRef,operation:op},claim.businessHash);
    if(!dispatch||!await options.authorize(scope,identity,op))return blocked;
    const reservation=await receipts.reserve(claim);
    if(reservation.kind!=='RESERVED')return reservation;
    try{
      const response=await dispatch();
      if(isCurrent(response)&&response.confirmed===true&&ref.safeParse(response.reference).success
        &&response.reference!==scope.sender&&(op.kind!=='BTV_SECOND_COPY'||response.chargeRef===op.chargeRef)
        &&await receipts.confirm(claim,response.reference!)){
        return {kind:'CONFIRMED',reference:response.reference!};
      }
    }catch{ /* No second submission, including when the remote receipt was lost. */ }
    await receipts.uncertain(claim).catch(()=>undefined);
    return {kind:'UNKNOWN'};
  }
  return {
    async execute(rawScope:JadeIdentityScope,rawIdentity:JadeIdentityResult,rawOperation:JadeOperation):Promise<JadeOperationResult>{
      const scope=scopeSchema.safeParse(rawScope),identity=verifiedIdentity.safeParse(rawIdentity),operation=operationSchema.safeParse(rawOperation);
      if(!scope.success||!identity.success||!operation.success)return blocked;
      return run(scope.data,identity.data,operation.data).catch(()=>blocked);
    },
  };
}
