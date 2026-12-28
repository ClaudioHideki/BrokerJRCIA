import type {TenantTransaction} from '../../db/tenant-transaction.js';
import type {ConnectorWriteClaim,ConnectorWriteStore,ConnectorWriteReservation} from './connector-write-receipt.js';

type Transact=<T>(organizationId:string,work:(tx:TenantTransaction)=>Promise<T>)=>Promise<T>;
type Stored={request_hash:string;operation:string;status:string;reference:string|null};
const params=(c:ConnectorWriteClaim)=>[c.organizationId,c.key,c.operation,c.requestHash,c.attemptId];
const owned=`organization_id=$1 AND request_key=$2 AND operation=$3 AND request_hash=$4
 AND attempt_id=$5 AND status='PENDING'`;

/** Isolated adapter lab. Each transaction must be committed before returning.
 * A duplicate never takes ownership, even if a process stopped after reserving.
 * The external call belongs outside these short database transactions. */
export function createConnectorWriteStore(transact:Transact):ConnectorWriteStore{
 return {
  reserve(c){
   return transact<ConnectorWriteReservation>(c.organizationId,async tx=>{
    const inserted=await tx.query(
     `INSERT INTO flow_lab.connector_receipts(organization_id,request_key,operation,request_hash,attempt_id)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (organization_id,request_key) DO NOTHING`,params(c));
    if(inserted.rowCount===1)return {kind:'RESERVED'};
    // Use a fresh READ COMMITTED snapshot once a concurrent insert has committed.
    const {rows:[row]}=await tx.query<Stored>(
     `SELECT operation,request_hash,status,reference FROM flow_lab.connector_receipts
      WHERE organization_id=$1 AND request_key=$2`,[c.organizationId,c.key]);
    if(!row)return {kind:'UNKNOWN'};
    if(row.operation!==c.operation||row.request_hash!==c.requestHash)return {kind:'CONFLICT'};
    if(row.status==='CONFIRMED'&&row.reference)return {kind:'CONFIRMED',receipt:{
     status:'CONFIRMED',operation:c.operation,key:c.key,requestHash:c.requestHash,reference:row.reference
    }};
    return {kind:row.status==='PENDING'?'PENDING':'UNKNOWN'};
   });
  },
  async confirm(c,receipt){
   if(receipt.status!=='CONFIRMED'||receipt.operation!==c.operation||receipt.requestHash!==c.requestHash||receipt.key!==c.key)return false;
   return transact(c.organizationId,async tx=>(await tx.query(
    `UPDATE flow_lab.connector_receipts SET status='CONFIRMED',reference=$6,updated_at=now() WHERE ${owned}`,
    [...params(c),receipt.reference])).rowCount===1);
  },
  uncertain(c){
   return transact(c.organizationId,async tx=>{
    await tx.query(`UPDATE flow_lab.connector_receipts SET status='UNKNOWN',updated_at=now() WHERE ${owned}`,params(c));
   });
  }
 };
}
