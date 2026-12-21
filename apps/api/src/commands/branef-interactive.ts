import {z} from 'zod';
import type {TenantTransaction} from '../db/tenant-transaction.js';

const scopeSchema=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.string().regex(/^[1-9]\d*$/),z.string().regex(/^[1-9]\d*$/)]);
type Scope=z.infer<typeof scopeSchema>;

// Advisory only. The standard claims recheck ownership, channel, leases,
// suppression, ordering, previous attempts and human takeover before dispatch.
export async function interactiveReady(tx:TenantTransaction,...scope:Scope):Promise<boolean>{
 const result=await tx.query(`SELECT 1 FROM chatwoot_connections link
  JOIN chatwoot_accounts account ON account.organization_id=link.organization_id AND account.status='READY'
  JOIN messaging_channels ch ON ch.organization_id=link.organization_id AND ch.id=link.channel_id
  JOIN attendance_owners own ON own.organization_id=ch.organization_id AND own.channel_id=ch.id
   AND own.integration_id=link.id AND own.executor='BROKER' AND own.automation_id::text=ch.bot_public_id
  WHERE link.organization_id=$1 AND link.channel_id=$2 AND link.id=$3 AND link.status='READY'
   AND account.account_id::text=$4 AND link.inbox_id::text=$5 AND tenant_is_active($1)
   AND ch.bot_origin_reference='jrc-automation-v2' AND ch.deleting_at IS NULL AND ch.transport='BROKER_TRANSPORT'
   AND (EXISTS(SELECT 1 FROM messaging_bot_jobs j JOIN messaging_conversations c
      ON c.organization_id=j.organization_id AND c.id=j.conversation_id
      WHERE j.organization_id=$1 AND j.status='PENDING' AND c.channel_id=$2 AND c.recipient_kind='INDIVIDUAL' AND c.mode='BOT')
    OR EXISTS(SELECT 1 FROM messaging_outbox o JOIN messaging_messages m
      ON m.organization_id=o.organization_id AND m.id=o.message_id
      WHERE o.organization_id=$1 AND o.available_at<=now() AND o.lease_token IS NULL AND m.channel_id=$2
       AND m.state='ACCEPTED' AND m.source='AUTOMATION' AND m.content->>'type'='TEXT'))`,scope);
 return Boolean(result.rowCount);
}

// Only the normal messaging worker that actually visited this tenant on its
// shard may poll. Schedule the next check after completion, never in parallel.
export function createInteractiveTurns(options:{
 scope:string|undefined;signal:AbortSignal;ready:(...scope:Scope)=>Promise<boolean>;
 run:(organizationId:string,channelId:string)=>Promise<void>;
}){
 const parsed=scopeSchema.safeParse(options.scope?.split('/'));
 let pending:Promise<void>|undefined,timer:ReturnType<typeof setTimeout>|undefined,stopped=false;
 const schedule=(scope:Scope)=>{
   if(stopped||options.signal.aborted)return;
   timer=setTimeout(()=>{
     timer=undefined;
     pending=(async()=>{
       if(await options.ready(...scope)&&!stopped&&!options.signal.aborted)await options.run(scope[0],scope[1]);
     })().catch(()=>{process.stderr.write('BRANEF_INTERACTIVE_TURN_FAILED\n');})
       .finally(()=>{pending=undefined;schedule(scope);});
   },1500);
 };
 return {
   observe(org:string){if(parsed.success&&org===parsed.data[0]&&!timer&&!pending)schedule(parsed.data);},
   async finish(){stopped=true;clearTimeout(timer);await pending;},
 };
}
