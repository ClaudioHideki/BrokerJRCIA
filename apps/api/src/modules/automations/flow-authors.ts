import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import {lockOwnershipMutations} from '../attendance/transition.js';
import {AutomationError,createAutomationService,type AutomationServiceOptions} from './service.js';

const permission=z.enum(['READ','EDIT','PUBLISH']);
type Permission=z.infer<typeof permission>;
const policy=z.strictObject({permission,revision:z.number().int().min(1).max(999999999)});
export const FlowAuthorChangeSchema=z.strictObject({
  userId:z.uuid(),permission,expectedRevision:z.number().int().min(0).max(999999998),
});
const deny=():never=>{throw new AutomationError('FORBIDDEN',403)};
async function member(tx:TenantTransaction,id:string,roles:string[]){
  const row=(await tx.query<{role:string}>('SELECT role FROM lock_local_attendance_member($1)',[id])).rows[0];
  if(!row||!roles.includes(row.role)) return deny();
  return row.role;
}
async function read(tx:TenantTransaction,org:string,user:string,includeManagers=false):Promise<Permission>{
  const role=await member(tx,user,includeManagers?['OWNER','ADMIN','OPERATOR']:['OPERATOR']);
  if(role==='OWNER'||role==='ADMIN')return 'PUBLISH';
  const row=(await tx.query<{policy:unknown}>('SELECT policy FROM flow_author_grants WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[org,user])).rows[0];
  return row?policy.parse(row.policy).permission:'READ';
}
export function createFlowAuthors(options:AutomationServiceOptions){
  return {
    get:(org:string,user:string)=>options.transact(org,tx=>read(tx,org,user)),
    list:(org:string,owner:string)=>options.transact(org,async tx=>{
      await member(tx,owner,['OWNER','ADMIN']);
      const {rows}=await tx.query<{userId:string;email:string;policy:unknown}>(`SELECT m.user_id AS "userId",m.email,g.policy
        FROM current_local_attendance_members() m LEFT JOIN flow_author_grants g
        ON g.organization_id=$1 AND g.user_id=m.user_id WHERE m.role='OPERATOR' ORDER BY m.email,m.user_id`,[org]);
      return {data:rows.map(({userId,email,policy:value})=>({userId,email,...(value===null?{permission:'READ' as const,revision:0}:policy.parse(value))}))};
    }),
    set:(org:string,owner:string,raw:unknown)=>options.transact(org,async tx=>{
      const change=FlowAuthorChangeSchema.parse(raw);
      await member(tx,owner,['OWNER','ADMIN']);
      await member(tx,change.userId,['OPERATOR']);
      const next={revision:change.expectedRevision+1,permission:change.permission};
      const result=change.expectedRevision===0
        ?await tx.query('INSERT INTO flow_author_grants(organization_id,user_id,policy) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[org,change.userId,next])
        :await tx.query(`UPDATE flow_author_grants SET policy=$3 WHERE organization_id=$1 AND user_id=$2
           AND (policy->>'revision')::integer=$4`,[org,change.userId,next,change.expectedRevision]);
      if(result.rowCount!==1)throw new AutomationError('FLOW_AUTHOR_CHANGED',409);
      await tx.query(`INSERT INTO audit_logs(organization_id,actor_id,event_type,resource_type,resource_id,request_id,outcome,metadata)
        VALUES($1,$2,'FLOW_AUTHOR_CHANGED','FLOW_AUTHOR',$3,$4,'SUCCESS',$5)`,[org,owner,change.userId,randomUUID(),next]);
      return next;
    }),
    // Recheck in every transaction, including the final commit after remote readiness checks.
    scoped(org:string,user:string,required:'EDIT'|'PUBLISH'){
      return createAutomationService({...options,transact:<T>(target:string,work:OrganizationTransaction<T>)=>{
        if(target!==org)return Promise.reject(new AutomationError('FORBIDDEN',403));
        return options.transact(org,async tx=>{
          if(required==='PUBLISH')await lockOwnershipMutations(tx,org);
          const current=await read(tx,org,user,true);
          if(current==='READ'||(required==='PUBLISH'&&current!=='PUBLISH'))deny();
          return work(tx);
        });
      }});
    },
  };
}
export type FlowAuthors=ReturnType<typeof createFlowAuthors>;
