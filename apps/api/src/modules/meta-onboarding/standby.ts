import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import {createPostgresMessagingRepository} from '../messaging/repository.js';

import {target as readTarget, observations, controlKey, parseControl, digest} from './observation.js';

export function readStandby(value:unknown){
 const result=z.object({messaging_product:z.literal('whatsapp'),metadata:z.object({phone_number_id:z.string().regex(/^[1-9]\d{4,63}$/)}),standby:z.unknown()}).safeParse(value);
 if(!result.success)return [];
 const copies=observations(result.data.standby,'preview').incoming;
 return [...new Map(copies.filter(m=>!m.from.startsWith('bsuid_')).map(m=>[m.id,m])).values()];
}

// Never update consent, settle attendance, reopen an existing conversation or copy a bot assignment.
async function passiveConversation(tx:TenantTransaction,org:string,channel:string,sender:string){
 await tx.query(`INSERT INTO messaging_contacts(organization_id,external_id) VALUES($1,$2)
   ON CONFLICT(organization_id,external_id) DO NOTHING`,[org,sender]);
 const contact=(await tx.query<{id:string}>(`SELECT id FROM messaging_contacts WHERE organization_id=$1 AND external_id=$2`,[org,sender])).rows[0];
 if(!contact)throw Error('META_STANDBY_CONTACT_MISSING');
 const args=[org,channel,contact.id];
 await tx.query(`INSERT INTO messaging_conversations(organization_id,channel_id,contact_id,mode)
   VALUES($1,$2,$3,'HUMAN') ON CONFLICT(organization_id,channel_id,contact_id)
   WHERE remote_conversation_key IS NULL DO NOTHING`,args);
 const thread=(await tx.query<{id:string}>(`SELECT id FROM messaging_conversations
   WHERE organization_id=$1 AND channel_id=$2 AND contact_id=$3 AND remote_conversation_key IS NULL
   AND recipient_kind='INDIVIDUAL'`,args)).rows[0];
 if(!thread)throw Error('META_STANDBY_CONVERSATION_MISSING');
 return thread.id;
}

export function createStandbyIngestor(options:{
 scope:string|undefined; controlScope?:string|undefined; only?:string|undefined;
 transact<T>(organizationId:string,operation:OrganizationTransaction<T>):Promise<T>;
}){
 const target=readTarget(options.scope),handover=readTarget(options.controlScope)??target;
 if(options.only&&!/^[1-9]\d{7,14}$/.test(options.only))throw Error('INVALID_META_TEST_SENDER');
 const repository=createPostgresMessagingRepository();
 return async(waba:string,value:unknown,field='standby')=>{
  const scope=field==='messaging_handovers'?handover:target;
  if(!scope)return;
  const [org,channel,integration,inbox,revision,allowedWaba,phone]=scope;
  if(waba!==allowedWaba)return;
  const identity=[org,allowedWaba].join('/');
  const control=field==='messaging_handovers'?parseControl(value,phone,identity):undefined;
  const event=z.object({messaging_product:z.literal('whatsapp'),metadata:z.object({phone_number_id:z.literal(phone)}),standby:z.unknown()}).safeParse(value);
  if(field==='messaging_handovers'?(!control||(options.only&&control.from!==options.only)):!event.success)return;
  const {incoming,echoes,receipts}=observations(control?undefined:event.data?.standby,identity,options.only);
  if(!control&&!incoming.length&&!echoes.length&&!receipts.length)return;
  await options.transact(org,async tx=>{
   // No static asset fallback. Pin the exact destination for this observer before taking any PII.
   const active=await tx.query<{account:string}>(`SELECT a.account_id::text AS account
    FROM messaging_channels ch JOIN organizations o ON o.id=ch.organization_id AND o.status='ACTIVE'
    JOIN meta_connections mc ON mc.organization_id=ch.organization_id AND mc.channel_id=ch.id
    JOIN chatwoot_connections c ON c.organization_id=ch.organization_id AND c.channel_id=ch.id
    JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
    JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
    WHERE ch.organization_id=$1 AND ch.id=$2 AND ch.provider='META' AND ch.transport='BROKER_TRANSPORT'
    AND ch.waba_id=$3 AND ch.phone_number_id=$4 AND mc.waba_id=$3 AND mc.phone_number_id=$4
    AND mc.status='READY' AND (mc.token_expires_at IS NULL OR mc.token_expires_at>now())
    AND ch.bot_public_id IS NULL AND NOT EXISTS (SELECT 1 FROM automation_bindings b
     WHERE b.organization_id=ch.organization_id AND b.channel_id=ch.id AND b.status='ACTIVE')
    AND c.id=$5 AND c.inbox_id=$6 AND c.status='READY' AND c.encrypted_webhook_secret IS NOT NULL
    AND a.status='READY' AND a.account_id IS NOT NULL AND d.approval_status='APPROVED' AND d.revision=$7
    FOR SHARE OF mc,ch,c,a,d`,[org,channel,waba,phone,integration,inbox,revision]);
   const destination=active.rows[0];
   if(!destination)return;
   const route=JSON.stringify({channel,inbox,revision,account:destination.account});
   const stamp=async(message:string,state:string)=>{
    const queued=await tx.query(`UPDATE integration_jobs SET payload=payload||jsonb_build_object('metaStandby',$4::jsonb)
     WHERE organization_id=$1 AND integration_id=$2 AND message_id=$3::uuid AND kind='MIRROR_MESSAGE'
     AND status='HISTORY_PENDING' AND payload->>'historical'='true' AND dedupe_key='message:'||$3::uuid::text||':'||$5`,
     [org,integration,message,route,state]);
    if(queued.rowCount!==1)throw Error('META_STANDBY_UNSAFE_QUEUE');
   };
   if(control){
    const key=controlKey(control.from)+String(control.at.getTime()).padStart(15,'0')+':'+control.kind+':'+control.previous+':'+control.role;
    await tx.query(`INSERT INTO messaging_inbox_events(organization_id,channel_id,event_key)
      VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[org,channel,key]);
    return;
   }
   const keys=new Set([...incoming,...echoes,...receipts].map(m=>m.id));
   for(const id of [...keys].sort()){
    const args=[org,channel,id];
    // Status can precede its echo. Serialize only siblings of this WhatsApp ID.
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[args.join(':')]);
    const prefix='meta:receipt:'+digest(id)+':';
    for(const r of receipts.filter(x=>x.id===id)){
     await tx.query(`INSERT INTO messaging_inbox_events(organization_id,channel_id,event_key)
       VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[org,channel,prefix+r.state]);
    }
    const m=incoming.find(x=>x.id===id);
    if(m){
     const key='meta:'+id;
     if((await tx.query('SELECT 1 FROM messaging_inbox_events WHERE organization_id=$1 AND channel_id=$2 AND event_key=$3',[org,channel,key])).rowCount)continue;
     const conversationId=await passiveConversation(tx,org,channel,m.from);
     const saved=await repository.recordIncoming(tx,{id:randomUUID(),organizationId:org,channelId:channel,conversationId,
      webhookEventKey:key,upstreamMessageId:id,content:{type:'TEXT',text:m.text},occurredAt:m.occurredAt,historical:true,scheduleBot:false});
     if(saved.kind!=='duplicate'){
      if(saved.botScheduled)throw Error('META_STANDBY_UNSAFE_QUEUE');
      await stamp(saved.message.id,'DELIVERED');
     }
     continue;
    }
    const echo=echoes.find(x=>x.id===id);
    const states=await tx.query<{event_key:string}>(`SELECT event_key FROM messaging_inbox_events
     WHERE organization_id=$1 AND channel_id=$2 AND event_key IN ($3,$4)`,[org,channel,prefix+'READ',prefix+'DELIVERED']);
    const state=states.rows.some(r=>r.event_key===prefix+'READ')?'READ':states.rowCount?'DELIVERED':'SENT';
    if(echo){
     const conversation=await passiveConversation(tx,org,channel,echo.from);
     const added=await tx.query<{id:string}>(`INSERT INTO messaging_messages
      (organization_id,channel_id,upstream_message_id,conversation_id,direction,source,state,content,created_at,is_historical)
      VALUES ($1,$2,$3,$4,'OUTGOING','EXTERNAL_OBSERVED',$5,$6::jsonb,$7,true)
      ON CONFLICT (organization_id,channel_id,provider_scope,upstream_message_id) WHERE upstream_message_id IS NOT NULL
      DO NOTHING RETURNING id`,[...args,conversation,state,JSON.stringify({type:'TEXT',text:echo.text}),echo.occurredAt]);
     if(added.rows[0]){
      await tx.query(`INSERT INTO messaging_inbox_events(organization_id,channel_id,event_key,message_id)
       VALUES($1,$2,$3,$4)`,[org,channel,'meta:'+id,added.rows[0].id]);
      await stamp(added.rows[0].id,state);continue;
     }
    }
    if(state==='SENT')continue;
    const changed=await tx.query<{id:string}>(`UPDATE messaging_messages m SET state=$4::messaging_message_state,updated_at=now()
     WHERE organization_id=$1 AND channel_id=$2 AND upstream_message_id=$3 AND provider_scope=''
       AND direction='OUTGOING' AND is_historical AND source='EXTERNAL_OBSERVED'
       AND (state='SENT' OR (state='DELIVERED' AND $4::text='READ'))
       AND EXISTS (SELECT 1 FROM integration_jobs j WHERE j.organization_id=m.organization_id AND j.message_id=m.id
         AND j.integration_id=$5 AND j.payload->'metaStandby'=$6::jsonb)
       RETURNING m.id`,[...args,state,integration,route]);
    if(changed.rows[0])await stamp(changed.rows[0].id,state);
   }
  });
 };
}
