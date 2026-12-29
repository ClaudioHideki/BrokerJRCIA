import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';

export interface JadeWriteClaim {
  organizationId:string;
  confirmationId:string;
  operation:'KSYS_CREATE_TICKET'|'BTV_SECOND_COPY';
  requestHash:string;
  businessHash:string;
  attemptId:string;
}
type Existing={kind:'PENDING'|'UNKNOWN'|'CONFLICT'}|{kind:'REPLAY';reference:string};
export interface JadeReceipts{
  lookup(claim:JadeWriteClaim):Promise<Existing|null>;
  reserve(claim:JadeWriteClaim):Promise<Existing|{kind:'RESERVED'}>;
  confirm(claim:JadeWriteClaim,reference:string):Promise<boolean>;
  uncertain(claim:JadeWriteClaim):Promise<void>;
}
type Transact=<T>(org:string,operation:OrganizationTransaction<T>)=>Promise<T>;

async function existing(tx:TenantTransaction,claim:JadeWriteClaim):Promise<Existing|null>{
  const result=await tx.query<{operation:string;request_hash:string;business_hash:string;status:string;reference:string|null}>(
    `SELECT operation,request_hash,business_hash,status,reference FROM jade_operation_receipts
      WHERE organization_id=$1 AND (confirmation_id=$2 OR business_hash=$3)`,
    [claim.organizationId,claim.confirmationId,claim.businessHash]);
  const row=result.rows[0];
  if(!row)return null;
  if(result.rows.length!==1||row.operation!==claim.operation||row.request_hash!==claim.requestHash||row.business_hash!==claim.businessHash)
    return {kind:'CONFLICT'};
  if(row.status==='CONFIRMED'&&row.reference)return {kind:'REPLAY',reference:row.reference};
  return {kind:row.status==='PENDING'?'PENDING':'UNKNOWN'};
}
export function createJadeReceipts(transact:Transact):JadeReceipts{
  const settle=(c:JadeWriteClaim,reference:string|null)=>transact(c.organizationId,async tx=>{
    const result=await tx.query(`UPDATE jade_operation_receipts SET status=$7,reference=$8,settled_at=clock_timestamp()
      WHERE organization_id=$1 AND confirmation_id=$2 AND operation=$3 AND business_hash=$4
        AND request_hash=$5 AND attempt_id=$6 AND status='PENDING'`,
      [c.organizationId,c.confirmationId,c.operation,c.businessHash,c.requestHash,c.attemptId,reference?'CONFIRMED':'UNKNOWN',reference]);
    return result.rowCount===1;
  });
  return {
    lookup:claim=>transact(claim.organizationId,tx=>existing(tx,claim)),
    reserve:claim=>transact(claim.organizationId,async tx=>{
      const result=await tx.query(`INSERT INTO jade_operation_receipts
        (organization_id,confirmation_id,operation,business_hash,request_hash,attempt_id)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [claim.organizationId,claim.confirmationId,claim.operation,claim.businessHash,claim.requestHash,claim.attemptId]);
      if(result.rowCount===1)return {kind:'RESERVED'} as const;
      return await existing(tx,claim)??{kind:'UNKNOWN'} as const;
    }),
    confirm:settle,
    async uncertain(claim){await settle(claim,null)},
  };
}
