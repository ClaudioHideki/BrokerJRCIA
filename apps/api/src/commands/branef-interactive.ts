import {z} from 'zod';
import type {TenantTransaction} from '../db/tenant-transaction.js';
import {lockAttendanceChannelRead} from '../modules/attendance/repository.js';
import {promoteAttendanceInput} from '../modules/attendance/event-router.js';

const scopeSchema=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.string().regex(/^[1-9]\d*$/),z.string().regex(/^[1-9]\d*$/)]);
type Scope=z.infer<typeof scopeSchema>;

// Advisory only. The standard claims recheck ownership, channel, leases,
// suppression, ordering, previous attempts and human takeover before dispatch.
const authority=`SELECT 1 FROM chatwoot_connections link
  JOIN chatwoot_accounts account ON account.organization_id=link.organization_id AND account.status='READY'
  JOIN messaging_channels ch ON ch.organization_id=link.organization_id AND ch.id=link.channel_id
  JOIN attendance_owners own ON own.organization_id=ch.organization_id AND own.channel_id=ch.id
   AND own.integration_id=link.id AND own.executor='BROKER' AND own.automation_id::text=ch.bot_public_id
  WHERE link.organization_id=$1 AND link.channel_id=$2 AND link.id=$3 AND link.status='READY'
   AND account.account_id::text=$4 AND link.inbox_id::text=$5 AND tenant_is_active($1)
   AND ch.bot_origin_reference='jrc-automation-v2' AND ch.deleting_at IS NULL AND ch.transport='BROKER_TRANSPORT'`;

export async function interactiveReady(tx:TenantTransaction,...scope:Scope):Promise<boolean>{
 const result=await tx.query(`${authority}
   AND (EXISTS(SELECT 1 FROM messaging_bot_jobs j JOIN messaging_conversations c
      ON c.organization_id=j.organization_id AND c.id=j.conversation_id
      WHERE j.organization_id=$1 AND j.status='PENDING' AND c.channel_id=$2 AND c.recipient_kind='INDIVIDUAL' AND c.mode='BOT')
    OR EXISTS(SELECT 1 FROM messaging_outbox o JOIN messaging_messages m
      ON m.organization_id=o.organization_id AND m.id=o.message_id
      WHERE o.organization_id=$1 AND o.available_at<=now() AND o.lease_token IS NULL AND m.channel_id=$2
       AND m.state='ACCEPTED' AND m.source='AUTOMATION' AND m.content->>'type'='TEXT'))`,scope);
 return Boolean(result.rowCount);
}

// A message can be admitted while a mirror is DISPATCHED. The admission
// correctly leaves it pending, but an untimed prompt has no scheduler wakeup.
// Recheck only the oldest answer to the still-open prompt. Never re-admit it.
export async function resumeInteractiveInput(tx:TenantTransaction,...scope:Scope):Promise<boolean>{
 const [org,channel]=scope;
 const candidate=`SELECT e.id,w.id AS wait_id FROM automation_executions e
   JOIN automation_waits w ON w.organization_id=e.organization_id AND w.execution_id=e.id
    AND w.kind='EVENT' AND w.status='WAITING' AND w.deadline_at IS NULL
    AND w.id::text=e.state#>>'{waiting,waitId}'
   JOIN messaging_conversations c ON c.organization_id=e.organization_id AND c.id=e.conversation_id
    AND c.channel_id=e.channel_id AND c.mode='BOT' AND c.recipient_kind='INDIVIDUAL' AND c.remote_conversation_key IS NULL
   JOIN chatwoot_attendance_controls ctl ON ctl.organization_id=e.organization_id AND ctl.conversation_id=c.id
    AND ctl.channel_id=e.channel_id AND ctl.integration_id=$3 AND ctl.state='READY'
    AND ctl.account_id::text=$4 AND ctl.inbox_id::text=$5
   JOIN LATERAL (SELECT ev.admitted_at,ev.payload FROM automation_events ev
    WHERE ev.organization_id=e.organization_id AND ev.execution_id=e.id AND ev.status='PENDING' AND ev.type='MESSAGE'
    ORDER BY ev.queue_sequence LIMIT 1) answer ON true
   WHERE e.organization_id=$1 AND e.channel_id=$2 AND e.status='WAITING'
    AND answer.admitted_at>=w.created_at AND answer.admitted_at>now()-interval '10 minutes'
    AND NOT (answer.payload ? 'inputMedia') AND jsonb_typeof(answer.payload->'text')='string'
    AND EXISTS(SELECT 1 FROM automation_events due WHERE due.organization_id=$1 AND due.status='PENDING'
      AND due.type='MESSAGE' AND due.admitted_at>now()-interval '10 minutes')
    AND NOT EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=e.organization_id
      AND a.integration_id=ctl.integration_id AND a.conversation_id=e.conversation_id AND a.cycle=ctl.cycle
      AND a.state IN ('DISPATCHED','UNKNOWN'))
    AND EXISTS(${authority} AND own.automation_id=e.automation_id AND own.version=e.version)`;
 const pending=(await tx.query<{id:string;wait_id:string}>(candidate+' ORDER BY answer.admitted_at,e.id LIMIT 1',scope)).rows[0];
 if(!pending)return false;
 await lockAttendanceChannelRead(tx,org,channel);
 const locked=await tx.query(candidate+' AND e.id=$6 AND w.id=$7 FOR UPDATE OF e SKIP LOCKED',
   [...scope,pending.id,pending.wait_id]);
 if(!locked.rowCount)return false;
 // The canonical promotion locks the wait and event and checks all ownership,
 // mirror, human and takeover gates again before consuming exactly one answer.
 return promoteAttendanceInput(tx,org,pending.id);
}

export async function automationReady(tx:TenantTransaction,...scope:Scope):Promise<boolean>{
 const result=await tx.query(`${authority} AND EXISTS(
   SELECT 1 FROM automation_executions e JOIN messaging_conversations c
    ON c.organization_id=e.organization_id AND c.channel_id=e.channel_id AND c.id=e.conversation_id
   WHERE e.organization_id=$1 AND e.channel_id=$2 AND e.automation_id=own.automation_id AND c.recipient_kind='INDIVIDUAL'
    AND ((e.status='QUEUED' AND e.updated_at>now()-interval '30 minutes') OR EXISTS(
     SELECT 1 FROM automation_outbox o WHERE o.organization_id=$1 AND o.execution_id=e.id
      AND o.kind IN ('SEND_TEXT','HANDOFF') AND o.status='PENDING' AND o.available_at<=now()
      AND o.created_at>now()-interval '30 minutes'
      AND NOT EXISTS(SELECT 1 FROM automation_outbox p WHERE p.organization_id=$1 AND p.execution_id=e.id
       AND p.ordinal<o.ordinal AND p.status NOT IN ('SENT','FAILED','CANCELED')))))`,scope);
 return Boolean(result.rowCount);
}

export async function mirrorReady(tx:TenantTransaction,...scope:Scope):Promise<boolean>{
 const result=await tx.query(`${authority} AND EXISTS(
   SELECT 1 FROM integration_jobs j WHERE j.organization_id=$1 AND j.integration_id=$3
    AND j.status='PENDING' AND j.available_at<=now() AND j.created_at>now()-interval '30 minutes'
    AND j.kind IN ('MIRROR_MESSAGE','CHATWOOT_REPLY') AND j.payload->>'historySyncVersion' IS DISTINCT FROM '2'
    AND j.payload->>'historical' IS DISTINCT FROM 'true')
   AND NOT EXISTS(SELECT 1 FROM integration_jobs b WHERE b.organization_id=$1 AND b.integration_id=$3
    AND b.status='RUNNING' AND b.lease_expires_at>now())`,scope);
 return Boolean(result.rowCount);
}

// The ordinary scan and the interactive timer must never start two engines
// or two mirror polls for the same tenant in this process.
export function singleTurn(run:(org:string,scope?:string)=>Promise<void>){
 const active=new Map<string,Promise<void>>();
 return (org:string,scope?:string)=>{
   const current=active.get(org);
   if(current)return current;
   const turn=(scope?run(org,scope):run(org)).finally(()=>{active.delete(org);});
   active.set(org,turn);
   return turn;
 };
}

// Only the normal worker that actually visited this tenant on its
// shard may poll. Schedule the next check after completion, never in parallel.
export function createInteractiveTurns(options:{
 scope:string|undefined;signal:AbortSignal;ready:(...scope:Scope)=>Promise<boolean>;
 run:(organizationId:string,channelId:string)=>Promise<void>;intervalMs?:number;
}){
 const parsed=scopeSchema.safeParse(options.scope?.split('/'));
 let pending:Promise<void>|undefined,timer:ReturnType<typeof setTimeout>|undefined,stopped=false;
 let admitted=false,dirty=false;
 const schedule=(scope:Scope)=>{
   if(stopped||options.signal.aborted)return;
   timer=setTimeout(()=>{
     timer=undefined; dirty=false;
     pending=(async()=>{
       if(await options.ready(...scope)&&!stopped&&!options.signal.aborted)await options.run(scope[0],scope[1]);
     })().catch(()=>{process.stderr.write('BRANEF_INTERACTIVE_TURN_FAILED\n');})
       .finally(()=>{pending=undefined;schedule(scope);});
   },dirty?30:(options.intervalMs??1500));
 };
 return {
   observe(org:string){
     if(!parsed.success||org!==parsed.data[0])return;
     admitted=true;
     if(!timer&&!pending)schedule(parsed.data);
   },
   wake(){
     if(!parsed.success||!admitted||stopped||options.signal.aborted||dirty)return;
     dirty=true;
     if(!pending){clearTimeout(timer);schedule(parsed.data);}
   },
   async finish(){stopped=true;clearTimeout(timer);await pending;},
 };
}
