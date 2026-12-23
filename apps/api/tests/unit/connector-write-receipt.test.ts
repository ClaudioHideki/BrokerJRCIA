import {expect,it,vi} from 'vitest';
import {
 dispatchConnectorWrite,type ConnectorWriteClaim,type ConnectorWriteInput,type ConnectorWriteReceipt,
 type ConnectorWriteRequest,type ConnectorWriteReservation,type ConnectorWriteStore
} from '../../src/modules/automations/connector-write-receipt.js';

const org='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const id='00000000-0000-4000-8000-000000000003';
const op='glpi.ticket.create';
function input(organizationId=org):ConnectorWriteInput {
 return {
  item:{id,organizationId,kind:'IO_HTTP'},authority:{organizationId,authenticated:true,operation:op},
  body:{schemaVersion:1,blockId:'JRC-064',operation:op,
   inputs:{entity:'LAB',requester:'LAB',subject:'TEST',description:'Example text'}}
 };
}
function receipt(request:ConnectorWriteRequest):ConnectorWriteReceipt{
 return {status:'CONFIRMED',key:request.headers['Idempotency-Key'],operation:request.operation,
   requestHash:request.requestHash,reference:'demo-reference'};
}

// Test double only. Its synchronous map update represents one committed
// compare-and-insert, without an await between the check and the mutation.
class MemoryStore implements ConnectorWriteStore {
 entries=new Map<string,{claim:ConnectorWriteClaim;state:ConnectorWriteReservation}>();
 calls=0;
 index(c:ConnectorWriteClaim){return c.organizationId+'|'+c.key}
 async reserve(c:ConnectorWriteClaim):Promise<ConnectorWriteReservation>{
  this.calls++;
  const k=this.index(c),found=this.entries.get(k);
  if(!found){this.entries.set(k,{claim:c,state:{kind:'PENDING'}});return {kind:'RESERVED'}}
  if(c.operation!==found.claim.operation||c.requestHash!==found.claim.requestHash)return {kind:'CONFLICT'};
  return found.state;
 }
 async confirm(c:ConnectorWriteClaim,stored:ConnectorWriteReceipt) {
  const found=this.entries.get(this.index(c));
  if(!found||found.claim.attemptId!==c.attemptId||found.state.kind!=='PENDING')return false;
  found.state={kind:'CONFIRMED',receipt:stored};
  return true;
 }
 async uncertain(c:ConnectorWriteClaim) {
  const found=this.entries.get(this.index(c));
  if(found&&found.claim.attemptId===c.attemptId&&found.state.kind==='PENDING')found.state={kind:'UNKNOWN'};
 }
}
const success=async (r:ConnectorWriteRequest)=>receipt(r);
it('binds the server key to the tenant and original outbox entry and replays a canonical receipt without payload storage',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success);
 const first=await dispatchConnectorWrite(db,input(),invoke);
 expect(first).toMatchObject({kind:'CONFIRMED',receipt:{status:'CONFIRMED',key:expect.stringMatching(/^jrc-v1-[a-f0-9]{64}$/)}});
 const next=input();
 next.body={operation:op,inputs:{description:'Example text',entity:'LAB',subject:'TEST',requester:'LAB'},blockId:'JRC-064',schemaVersion:1};
 expect(await dispatchConnectorWrite(db,next,invoke)).toEqual({...first,kind:'REPLAY'});
 expect(invoke).toHaveBeenCalledOnce();
 expect(JSON.stringify([...db.entries])).not.toContain('Example text');
 const second=await dispatchConnectorWrite(db,input(other),invoke);
 expect(second.kind).toBe('CONFIRMED');
 expect(invoke.mock.calls[1]![0].headers).not.toEqual(invoke.mock.calls[0]![0].headers);
 const fresh=input();
 fresh.item={...fresh.item,id:other};
 expect((await dispatchConnectorWrite(db,fresh,invoke)).kind).toBe('CONFIRMED');
 expect(invoke.mock.calls[2]![0].headers).not.toEqual(invoke.mock.calls[0]![0].headers);
});
it('rejects scope, payload, template, operation, header and credential conflicts before reservation',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success);
 const current=input(),{authority,item}=current;
 const body={schemaVersion:1,blockId:'JRC-064',operation:op,inputs:{entity:'LAB',requester:'LAB',subject:'TEST',description:'Test'}};
 for(const delta of [
  {authority:{...authority,organizationId:other}},{authority:{...authority,authenticated:false}},
  {authority:{...authority,operation:'glpi.ticket.close'}},{item:{...item,id:'bad'}},{item:{...item,kind:'SEND_TEXT'}},
  {headers:{'iDemPotency-Key':'client'}},{credentialHeaderName:'IDEMPOTENCY-KEY'},
  {headers:Object.create({'idempotency-key':'client'})},
  {credentialHeaderName:' Idempotency-Key '},{headers:{'Idempotency_Key':'override'}},
  {body:{...body,blockId:'JRC-046'}},{body:{...body,organizationId:org}},
  {body:{...body,inputs:{subject:'only'}}},{body:{...body,inputs:{...body.inputs,subject:'{{subject}}'}}},
  {body:{...body,extra:{tenant_id:other}}},{body:{...body,extra:{secret:'demo'}}},
  {body:{...body,extra:{portal:'{"authorization":"demo"}'}}},
  {body:{...body,inputs:{...body.inputs,subject:false}}},
  {body:{...body,extra:{callbackUrl:'redirection'}}},{body:{...body,inputs:{...body.inputs,subject:{value:'not scalar'}}}},
  {body:{...body,inputs:{...body.inputs,description:'x'.repeat(32769)}}},
  ...['vtex.product.search','handoff.external','flow.survey','unknown'].map(operation=>({
   body:{...body,operation},authority:{...authority,operation}
  }))
 ]){
  expect(await dispatchConnectorWrite(db,{...current,...delta},invoke)).toEqual({kind:'BLOCKED'});
 }
 expect(invoke).not.toHaveBeenCalled();expect(db.calls).toBe(0);
});
it('blocks an operation swap on the same outbox and distinguishes a separate file indexing write',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success),data=input();
 expect((await dispatchConnectorWrite(db,data,invoke)).kind).toBe('CONFIRMED');
 const operation='ai.files.index';
 data.authority={...data.authority,operation};
 data.body={schemaVersion:1,blockId:'JRC-017',operation,inputs:{collection:'LAB',file:'LAB'}};
 expect(await dispatchConnectorWrite(db,data,invoke)).toEqual({kind:'CONFLICT'});
 data.item={...data.item,id:other};
 expect((await dispatchConnectorWrite(db,data,invoke)).kind).toBe('CONFIRMED');
 expect(invoke).toHaveBeenCalledTimes(2);
});
it('permits only a single invocation across concurrent calls, returns pending and then detects a divergent body',async()=>{
 const db=new MemoryStore();
 let release!:(value:unknown)=>void,entered!:()=>void;
 const ready=new Promise<void>(resolve=>{entered=resolve});
 const invoke=vi.fn(async(r:ConnectorWriteRequest)=>{
  entered();
  return new Promise<unknown>(resolve=>{release=()=>resolve(receipt(r))});
 });
 const data=input(),original=structuredClone(data.body);
 const task=dispatchConnectorWrite(db,data,invoke);
 data.body={};
 await ready;
 expect(invoke.mock.calls[0]![0].body).toEqual(original);
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'PENDING'});
 const changed={...input(),body:{...original as object,extra:{note:'different'}}};
 expect(await dispatchConnectorWrite(db,changed,invoke)).toEqual({kind:'CONFLICT'});
 release(undefined);
 expect((await task).kind).toBe('CONFIRMED');
 expect(await dispatchConnectorWrite(db,changed,invoke)).toEqual({kind:'CONFLICT'});
 expect(invoke).toHaveBeenCalledOnce();
});
it('holds uncertain calls and invalid receipts across restarts',async()=>{
 for(const call of [
  async()=>{throw Error('untrusted error')},async()=>({status:200}),async()=>null,
  async(r:ConnectorWriteRequest)=>({...receipt(r),key:'wrong'}),
  async(r:ConnectorWriteRequest)=>({...receipt(r),status:'PENDING'}),
  async(r:ConnectorWriteRequest)=>({...receipt(r),operation:'glpi.ticket.close'}),
  async(r:ConnectorWriteRequest)=>({...receipt(r),requestHash:'other'}),
  async(r:ConnectorWriteRequest)=>({...receipt(r),privateData:'unexpected'}),
  async(r:ConnectorWriteRequest)=>({...receipt(r),reference:''})
 ]){
  const db=new MemoryStore(),never=vi.fn(success);
  expect(await dispatchConnectorWrite(db,input(),call)).toEqual({kind:'UNKNOWN'});
  expect(await dispatchConnectorWrite(db,input(),never)).toEqual({kind:'UNKNOWN'});
  expect(never).not.toHaveBeenCalled();
 }
});
it('does not dispatch with a failed reservation or replay with an invalid receipt',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success);
 db.reserve=async()=>{throw Error('store unavailable')};
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'UNKNOWN'});
 db.reserve=async()=>({kind:'CONFIRMED',receipt:{} as ConnectorWriteReceipt});
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'UNKNOWN'});
 expect(invoke).not.toHaveBeenCalled();
});
it('treats a lost commit as uncertain and never overwrites an already confirmed receipt',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success);
 const commit=db.confirm.bind(db);
 db.confirm=async(c,r)=>{await commit(c,r);throw Error('lost commit acknowledgement')};
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'UNKNOWN'});
 expect((await dispatchConnectorWrite(db,input(),invoke)).kind).toBe('REPLAY');
 expect(invoke).toHaveBeenCalledOnce();
});
it('leaves a pending barrier intact when both confirmation and uncertainty recording fail',async()=>{
 const db=new MemoryStore(),invoke=vi.fn(success);
 db.confirm=async()=>false;
 db.uncertain=async()=>{throw Error('store unavailable')};
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'UNKNOWN'});
 expect(await dispatchConnectorWrite(db,input(),invoke)).toEqual({kind:'PENDING'});
 expect(invoke).toHaveBeenCalledOnce();
});
