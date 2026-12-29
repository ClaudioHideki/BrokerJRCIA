import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import type {JadeChallenge,JadeIdentityBinding,JadeIdentityResult,JadeIdentityStore} from './contracts.js';

export interface JadeIdentityStoreOptions {
  transact<T>(org:string,operation:OrganizationTransaction<T>):Promise<T>;
  /** Lock and recheck the live tenant/channel, cycle, purpose and wait. Obtain the sender from trusted state. */
  resolveSender(tx:TenantTransaction,binding:JadeIdentityBinding):Promise<string|null>;
  /** Commit a single event for the matching wait in this transaction. Never perform remote I/O here. */
  resume(tx:TenantTransaction,binding:JadeIdentityBinding,result:JadeIdentityResult):Promise<boolean>;
}
type Claim=Omit<JadeChallenge,'binding'> & JadeIdentityBinding;
const active=`expires_at>clock_timestamp() AND created_at+interval '10 minutes'>clock_timestamp()`;

export function createJadeIdentityStore({transact,resolveSender,resume}:JadeIdentityStoreOptions):JadeIdentityStore{
  return {
    resolveSender(binding){
      return transact(binding.organizationId,tx=>resolveSender(tx,binding));
    },
    save(row,sender){
      const b=row.binding;
      return transact(b.organizationId,async tx=>{
        if(await resolveSender(tx,b)!==sender)return false;
        const inserted=await tx.query(`INSERT INTO jade_identity_challenges
          (organization_id,channel_id,conversation_id,cycle_id,execution_id,wait_id,purpose,
           token_hash,sender_hash,customer_hash,expires_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
          [b.organizationId,b.channelId,b.conversationId,b.cycleId,b.executionId,b.waitId,b.purpose,
            row.tokenHash,row.senderHash,row.customerHash,row.expiresAt]);
        return inserted.rowCount===1;
      });
    },
    claim(org,token){
      return transact(org,async tx=>{
        const row=(await tx.query<Claim>(`UPDATE jade_identity_challenges SET claimed_at=clock_timestamp()
          WHERE organization_id=$1 AND token_hash=$2 AND claimed_at IS NULL AND ${active}
          RETURNING organization_id AS "organizationId", channel_id AS "channelId",
           conversation_id AS "conversationId", cycle_id AS "cycleId", execution_id AS "executionId",
           wait_id AS "waitId", purpose, token_hash AS "tokenHash", sender_hash AS "senderHash",
           customer_hash AS "customerHash", expires_at AS "expiresAt"`,[org,token])).rows[0];
        if(!row)return null;
        const {tokenHash,senderHash,customerHash,expiresAt,...binding}=row;
        return {binding,tokenHash,senderHash,customerHash,expiresAt};
      });
    },
    complete(row,result,sender){
      const b=row.binding;
      return transact(b.organizationId,async tx=>{
        if(await resolveSender(tx,b)!==sender)return false;
        const completed=await tx.query(`UPDATE jade_identity_challenges SET completed_at=clock_timestamp()
          WHERE organization_id=$1 AND token_hash=$2 AND sender_hash=$3 AND customer_hash=$4
            AND channel_id=$5 AND conversation_id=$6 AND cycle_id=$7 AND execution_id=$8 AND wait_id=$9
            AND purpose=$10 AND claimed_at IS NOT NULL AND completed_at IS NULL AND ${active}`,
          [b.organizationId,row.tokenHash,row.senderHash,row.customerHash,b.channelId,b.conversationId,b.cycleId,
            b.executionId,b.waitId,b.purpose]);
        if(completed.rowCount!==1)return false;
        if(result.verified){
          await tx.query(`INSERT INTO jade_identity_results
            (organization_id,channel_id,conversation_id,cycle_id,execution_id,wait_id,purpose,customer_ref,expires_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [b.organizationId,b.channelId,b.conversationId,b.cycleId,b.executionId,b.waitId,b.purpose,result.customerRef,row.expiresAt]);
        }
        if(!await resume(tx,b,result))throw new Error('JADE_WAIT_CHANGED');
        return true;
      });
    },
  };
}
