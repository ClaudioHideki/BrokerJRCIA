import type {OrganizationTransaction} from '../../db/tenant-transaction.js';
import type {AccountRow} from '../integrations/chatwoot-context.js';
import {readChatwootAccount} from '../integrations/chatwoot-context.js';
import type {ChatwootClient} from '../integrations/chatwoot-client.js';
import {lockAttendanceChannel} from './repository.js';
import {readResolvedCycleCandidates,settleResolvedPhysicalCycles} from './resolved-cycle.js';

type ProofScope={accountId:number;inboxId:number;remoteId:number;contactId:number;remoteUpdatedAt:number};
export function resolvedHandoffProof(expected:ProofScope,value:{id:number;account_id:number;inbox_id:number;status:string;updated_at?:number|undefined;meta:{sender:{id:number}}}):boolean{
 return value.id===expected.remoteId&&value.account_id===expected.accountId&&value.inbox_id===expected.inboxId&&
  value.meta.sender.id===expected.contactId&&value.status==='resolved'&&value.updated_at===expected.remoteUpdatedAt;
}

// A terminal, read-only reconciliation of an interrupted OPEN, never a claim
// that its unknown HTTP request succeeded. Retain its phase and original error.
export function createResolvedHandoffReconciler(options:{transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;client(account:AccountRow):ChatwootClient}){
 return {async runOnce(org:string,selection?:{conversationId:string;recoveryVersion:number}){
  if(selection&&(!selection.conversationId||!Number.isSafeInteger(selection.recoveryVersion)||selection.recoveryVersion<1))throw Error('RESOLVED_RECOVERY_SELECTION_INVALID');
  const candidates=await options.transact(org,tx=>readResolvedCycleCandidates(tx,org,selection?.conversationId,true,false,selection?.recoveryVersion));
  let closed=0;
  for(const candidate of candidates){
   const account=await options.transact(org,tx=>readChatwootAccount(tx,org));
   if(!account||account.status!=='READY'||account.base_url!==candidate.origin||account.credential_version!==candidate.credential_revision)continue;
   try{
    const canonical=await options.client(account).attendanceConversation(Number(candidate.account_id),Number(candidate.remote_conversation_id));
    if(!resolvedHandoffProof({accountId:Number(candidate.account_id),inboxId:Number(candidate.inbox_id),remoteId:Number(candidate.remote_conversation_id),
     contactId:Number(candidate.contact_id),remoteUpdatedAt:candidate.remote_updated_at},canonical))continue;
    closed+=await options.transact(org,async tx=>{
     await lockAttendanceChannel(tx,org,candidate.channel_id);
     const current=(await readResolvedCycleCandidates(tx,org,candidate.id,true,true,selection?.recoveryVersion))[0];
     const currentAccount=await readChatwootAccount(tx,org);
     if(!current||current.observation_id!==candidate.observation_id||current.credential_revision!==candidate.credential_revision||
      !currentAccount||currentAccount.base_url!==account.base_url||currentAccount.credential_version!==account.credential_version) return 0;
     await tx.query(`update attendance_handoff_operations h set state='ACTION_REQUIRED',
      snapshot=jsonb_set(snapshot,'{resolvedCycle}',jsonb_build_object('observationId',$3::text,'remoteUpdatedAt',$4::double precision,
       'originalError',last_error,'unknownOutcomePreserved',true)),last_error='HANDOFF_CYCLE_ENDED',updated_at=now()
      where organization_id=$1 and conversation_id=$2 and state='UNKNOWN' and phase='OPEN_DISPATCHED'`,[org,candidate.id,current.observation_id,current.remote_updated_at]);
     const settled=await settleResolvedPhysicalCycles(tx,org,candidate.id,selection?.recoveryVersion);
     if(settled!==1)throw Error('RESOLVED_CYCLE_EVIDENCE_CHANGED');
     return settled;
    });
   }catch{/* Unavailable or changed canonical evidence keeps the original fence. */}
  }
  return closed;
 }};
}
