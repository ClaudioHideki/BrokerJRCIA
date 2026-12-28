import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {hashIdempotencyRequest} from '../instances/idempotency.js';
import {runtimeJson} from './runtime-state.js';

/** Trusted server inputs. Authorization must be resolved independently of
 * the graph and provider response. Neither scope nor headers come from body. */
export interface ConnectorWriteInput {
 item:{organizationId:string;id:string;kind:string};
 authority:{organizationId:string;operation:string;authenticated:boolean};
 body:unknown;
 headers?:Readonly<Record<string,string>>;
 credentialHeaderName?:string;
}
export type ConnectorWriteClaim=Readonly<{
 organizationId:string;key:string;operation:string;requestHash:string;attemptId:string;
}>;
export type ConnectorWriteReceipt=Readonly<{
 status:'CONFIRMED';operation:string;key:string;requestHash:string;reference:string;
}>;
export type ConnectorWriteReservation=
 | {kind:'RESERVED'|'PENDING'|'UNKNOWN'|'CONFLICT'}
 | {kind:'CONFIRMED';receipt:ConnectorWriteReceipt};

/** The store must commit a unique (organizationId,key) reservation before
 * returning RESERVED. Compare operation + requestHash on every duplicate.
 * Only the matching PENDING attempt may transition. Never recycle a key after
 * timeout. No bodies, credentials or customer data are accepted by this API. */
export interface ConnectorWriteStore {
 reserve(claim:ConnectorWriteClaim):Promise<ConnectorWriteReservation>;
 confirm(claim:ConnectorWriteClaim,receipt:ConnectorWriteReceipt):Promise<boolean>;
 uncertain(claim:ConnectorWriteClaim):Promise<void>;
}
export interface ConnectorWriteRequest {
 body:Record<string,unknown>;
 headers:{'Idempotency-Key':string};
 operation:string;
 requestHash:string;
}
export type ConnectorWriteResult=
 | {kind:'CONFIRMED'|'REPLAY';receipt:ConnectorWriteReceipt}
 | {kind:'BLOCKED'|'PENDING'|'UNKNOWN'|'CONFLICT'};

type WriteSpec={operation:string;required:string[];optional:string[];oneOf:string[]};
function spec(operation:string,required:string,optional='',oneOf=''):WriteSpec{
 return {operation,required:required.split(' '),optional:optional.split(' ').filter(Boolean),oneOf:oneOf.split(' ').filter(Boolean)};
}
// Independent server allowlist. Never infer a side effect from a supplied mode.
const writes:Record<string,WriteSpec>={
 'JRC-003':spec('ai.intent.classify','question policy'),
 'JRC-009':spec('media.send','mediaType file','caption'),
 'JRC-015':spec('ai.generate','model prompt body','context'),
 'JRC-017':spec('ai.files.index','collection file','question'),
 'JRC-018':spec('ai.assistant.reply','assistant session body','context'),
 'JRC-019':spec('sms.send','from destination body'),
 'JRC-020':spec('email.send','destination subject body','cc file'),
 'JRC-023':spec('webview.open','title page action'),
 'JRC-030':spec('messaging.custom.send','channel','','template body'),
 'JRC-036':spec('vtex.cart.add','cart sku seller quantity'),
 'JRC-037':spec('vtex.cart.remove','cart item'),
 'JRC-039':spec('vtex.cart.update','cart item quantity','seller'),
 'JRC-042':spec('vtex.cart.checkout','cart customer address shipping'),
 'JRC-044':spec('zendesk.ticket.create','requester subject description','priority team'),
 'JRC-048':spec('zendesk.comment.create','ticket comment visibility'),
 'JRC-049':spec('zendesk.attachment.add','ticket file','comment'),
 'JRC-050':spec('zendesk.ticket.close','ticket resolution status'),
 'JRC-051':spec('jira.ticket.create','project issueType subject description','priority'),
 'JRC-059':spec('jira.comment.create','ticket comment visibility'),
 'JRC-060':spec('jira.attachment.add','ticket file'),
 'JRC-061':spec('jira.ticket.close','ticket transition resolution'),
 'JRC-063':spec('rdstation.lead.create','name event consent','','email lead'),
 'JRC-064':spec('glpi.ticket.create','entity requester subject description','category priority team'),
 'JRC-068':spec('glpi.comment.create','entity ticket comment visibility'),
 'JRC-069':spec('glpi.attachment.add','entity ticket file'),
 'JRC-071':spec('glpi.ticket.close','entity ticket resolution status'),
 'JRC-072':spec('topdesk.ticket.create','branch requester subject description category','team'),
 'JRC-077':spec('topdesk.request.add','ticket requester request'),
 'JRC-078':spec('topdesk.attachment.add','ticket file visibility'),
 'JRC-081':spec('topdesk.ticket.update_status','ticket status'),
};
const text=z.string().max(4096).refine(v=>!!v.trim()&&!/[{}]|\$\$|\/\/|[\u0000-\u0008\u000b\u000c\u000e-\u001f]|bearer\s+\S|(?:authorization|password|senha|token|secret|api.?key)["']?\s*[:=]|-----BEGIN [A-Z ]*PRIVATE KEY/i.test(v));
const scalar=z.union([text,z.int(),z.boolean()]);
const extraKey=z.string().regex(/^[A-Za-z][\w-]{0,63}$/).refine(k=>
 !Object.hasOwn(Object.prototype,k)&&!/token|secret|senha|password|privatekey|apikey|credential|credencial|authorization|cookie|header|url$|uri$|host$|endpoint$|webhook$|^(?:prototype|organizationid|organization|org|orgid|tenant|tenantid|account|accountid|scope|callback|redirect|variable|target|mode|auth|accesskey|operation|method|inputs|outputs|extra|options|schemaversion|blockid|mappings|variables|workspaceid|integrationid|nodeid|idempotencykey)$/i.test(k.replace(/[_-]/g,'')));
const envelope=z.strictObject({
 schemaVersion:z.literal(1),blockId:z.string().regex(/^JRC-\d{3}$/),operation:z.string().min(1).max(64),
 inputs:z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/),z.union([text,z.int()])),
 extra:z.record(extraKey,scalar).optional(),
 options:z.array(z.strictObject({key:z.string(),name:text,examples:text})).min(2).max(20).optional()
});
function checkedBody(body:unknown,operation:string){
 // Work with a bounded snapshot of already rendered input. The caller may
 // release or mutate its graph while the reservation is in progress.
 const copy=runtimeJson(body);
 if(Buffer.byteLength(JSON.stringify(copy),'utf8')>32768)return;
 const v=envelope.safeParse(copy).data;
 if(!v||v.operation!==operation||!Object.hasOwn(writes,v.blockId))return;
 const profile=writes[v.blockId]!;
 if(profile.operation!==operation||profile.required.some(k=>!Object.hasOwn(v.inputs,k))
  ||(profile.oneOf.length&&!profile.oneOf.some(k=>Object.hasOwn(v.inputs,k))))return;
 const allowed=[...profile.required,...profile.optional,...profile.oneOf];
 if(Object.keys(v.inputs).some(k=>!allowed.includes(k)))return;
 for(const field of ['quantity','item']){
  const value=v.inputs[field];
  if(value!==undefined&&(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)<(field==='item'?0:1)))return;
 }
 if(v.blockId==='JRC-003'){
  if(!v.options||v.extra||v.options.some((r,i)=>r.key!=='intent_'+(i+1)||r.name.length>120)
   ||new Set(v.options.map(r=>r.name.trim().normalize('NFC').toLowerCase())).size!==v.options.length)return;
 }else if(v.options)return;
 const names=new Set(allowed.map(k=>k.toLowerCase())),extra=Object.keys(v.extra??{});
 if(extra.length>20)return;
 for(const name of extra){
  if(names.has(name.toLowerCase()))return;
  names.add(name.toLowerCase());
 }
 return v;
}

const receiptSchema=z.strictObject({
 status:z.literal('CONFIRMED'),operation:z.string(),key:z.string(),requestHash:z.string(),
 reference:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/)
});
function verifyReceipt(claim:ConnectorWriteClaim,raw:unknown):ConnectorWriteReceipt|undefined{
 const receipt=receiptSchema.safeParse(runtimeJson(raw)).data;
 if(receipt&&receipt.operation===claim.operation&&receipt.key===claim.key&&receipt.requestHash===claim.requestHash)
  return Object.freeze(receipt);
}
function prepare({item,authority,body,headers={},credentialHeaderName}:ConnectorWriteInput){
 if(item.kind!=='IO_HTTP'||authority.authenticated!==true||authority.organizationId!==item.organizationId||
   !z.uuid().safeParse(item.organizationId).success||!z.uuid().safeParse(item.id).success)return;
 if(![Object.prototype,null].includes(Object.getPrototypeOf(headers))||Object.getOwnPropertySymbols(headers).length)return;
 const controls=[...Object.getOwnPropertyNames(headers),...(credentialHeaderName===undefined?[]:[credentialHeaderName])];
 if(controls.some(k=>!/^[-a-zA-Z0-9]+$/.test(k)||k.toLowerCase()==='idempotency-key'))return;
 const payload=checkedBody(body,authority.operation);
 if(!payload)return;
 const organizationId=item.organizationId.toLowerCase(),operation=payload.operation;
 const key='jrc-v1-'+hashIdempotencyRequest({organizationId,outboxId:item.id.toLowerCase()});
 const requestHash=hashIdempotencyRequest(payload);
 const claim:ConnectorWriteClaim=Object.freeze({organizationId,key,operation,requestHash,attemptId:randomUUID()});
 const request:ConnectorWriteRequest={operation,requestHash,body:payload,headers:{'Idempotency-Key':key}};
 return {request,claim};
}

/** Adapter boundary only. The trusted invoker must forward the reserved key
 * and return a verified provider receipt. HTTP status alone is insufficient. */
export async function dispatchConnectorWrite(
 store:ConnectorWriteStore,input:ConnectorWriteInput,invoke:(request:ConnectorWriteRequest)=>Promise<unknown>
):Promise<ConnectorWriteResult>{
 let job:ReturnType<typeof prepare>;
 try{job=prepare(input)}catch{return {kind:'BLOCKED'}}
 if(!job)return {kind:'BLOCKED'};
 const {claim,request}=job;
 try{
  const reservation=await store.reserve(claim);
  switch(reservation.kind){
   case 'CONFIRMED':{
    const receipt=verifyReceipt(claim,reservation.receipt);
    return receipt?{kind:'REPLAY',receipt}:{kind:'UNKNOWN'};
   }
   case 'CONFLICT':case 'PENDING':case 'UNKNOWN':return {kind:reservation.kind};
   case 'RESERVED':break;
   default:return {kind:'UNKNOWN'};
  }
 }catch{return {kind:'UNKNOWN'}}
 try{
  const receipt=verifyReceipt(claim,await invoke(request));
  if(receipt&&await store.confirm(claim,receipt)===true)return {kind:'CONFIRMED',receipt};
 }catch{/* A timeout or failed commit cannot authorize another attempt. */}
 try{await store.uncertain(claim)}catch{/* A durable PENDING reservation also blocks dispatch. */}
 return {kind:'UNKNOWN'};
}
