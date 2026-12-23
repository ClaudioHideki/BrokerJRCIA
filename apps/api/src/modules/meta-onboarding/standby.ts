import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import {createPostgresMessagingRepository} from '../messaging/repository.js';

const asset=z.string().regex(/^[1-9]\d{4,63}$/);
const scopeSchema=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.string().regex(/^[1-9]\d{0,14}$/),
 z.string().regex(/^[1-9]\d{0,8}$/),asset,asset]);
const change=z.object({
 messaging_product:z.literal('whatsapp'),metadata:z.object({phone_number_id:asset}),
 standby:z.object({messages:z.array(z.unknown()).max(100)})
});
const media={image:'Imagem',document:'Documento',audio:'Áudio',video:'Vídeo',sticker:'Figurinha'} as const;
const base=z.object({
 id:z.string().min(1).max(256).regex(/^[!-~]+$/),
 from:z.string().regex(/^[1-9]\d{7,14}$/),timestamp:z.string().regex(/^[1-9]\d{0,11}$/)
});
const text=z.string().min(1).max(4096).refine(v=>!!v.trim()&&!v.includes('\0')&&Buffer.from(v).toString()===v);
const title=z.object({title:text});
const selection=z.discriminatedUnion('type',[
 z.object({type:z.literal('button_reply'),button_reply:title}),
 z.object({type:z.literal('list_reply'),list_reply:title})
]);
const inbound=base.and(z.discriminatedUnion('type',[
 z.object({type:z.literal('text'),text:z.object({body:text})}),
 z.object({type:z.literal('button'),button:z.object({text})}),
 z.object({type:z.literal('interactive'),interactive:selection}),
 z.object({type:z.enum(mediaTypes())}).passthrough()
]));
function mediaTypes(){return Object.keys(media) as Array<keyof typeof media>}
function display(m:z.infer<typeof inbound>):string|undefined{
 switch(m.type){
  case 'text':return m.text.body;
  case 'button':return m.button.text;
  case 'interactive':return m.interactive.type==='button_reply'?m.interactive.button_reply.title:m.interactive.list_reply.title;
  default:{
   const file=z.object({caption:text.optional()}).safeParse(m[m.type]);
   if(file.success)return ('['+media[m.type]+'] '+(file.data.caption??'')).trimEnd();
  }
 }
}

interface Copy {id:string;from:string;text:string;occurredAt:Date}
// Explicit inbound allowlist. Never interpret an echo, status, BSUID, flow response or media ID as a customer message.
export function readStandby(value:unknown):Copy[]{
 const parsed=change.safeParse(value);
 if(!parsed.success)return [];
 const copies=new Map<string,Copy>();
 for(const raw of parsed.data.standby.messages){
  const m=inbound.safeParse(raw);
  if(!m.success||copies.has(m.data.id))continue;
  const {id,from,timestamp}=m.data;
  const occurredAt=new Date(Number(timestamp)*1000);
  const body=display(m.data);
  if(!body||body.length>4096||occurredAt.getTime()>Date.now()+300_000)continue;
  copies.set(id,{id,from,occurredAt,text:body});
 }
 return [...copies.values()];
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
 scope:string|undefined;
 transact<T>(organizationId:string,operation:OrganizationTransaction<T>):Promise<T>;
}){
 const target=options.scope?scopeSchema.safeParse(options.scope.split('/')):undefined;
 if(target&&!target.success)throw Error('INVALID_META_STANDBY_TARGET');
 const repository=createPostgresMessagingRepository();
 return async(waba:string,value:unknown)=>{
  if(!target)return;
  const [org,channel,integration,inbox,revision,allowedWaba,phone]=target.data;
  if(waba!==allowedWaba)return;
  const event=change.safeParse(value);
  if(!event.success||event.data.metadata.phone_number_id!==phone)return;
  const copies=readStandby(event.data);
  if(!copies.length)return;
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
   for(const m of copies){
    const key='meta:'+m.id;
    if((await tx.query('SELECT 1 FROM messaging_inbox_events WHERE organization_id=$1 AND channel_id=$2 AND event_key=$3',[org,channel,key])).rowCount)continue;
    const conversationId=await passiveConversation(tx,org,channel,m.from);
    const recorded=await repository.recordIncoming(tx,{
     id:randomUUID(),organizationId:org,channelId:channel,conversationId,webhookEventKey:key,
     upstreamMessageId:m.id,content:{type:'TEXT',text:m.text},occurredAt:m.occurredAt,historical:true,scheduleBot:false
    });
    if(recorded.kind==='duplicate')continue;
    const queued=await tx.query(`UPDATE integration_jobs SET payload=payload||jsonb_build_object('metaStandby',$4::jsonb)
     WHERE organization_id=$1 AND integration_id=$2 AND message_id=$3 AND kind='MIRROR_MESSAGE'
     AND status='HISTORY_PENDING' AND payload->>'historical'='true'`,[org,integration,recorded.message.id,
     JSON.stringify({channel,inbox,revision,account:destination.account})]);
    if(queued.rowCount!==1||recorded.botScheduled)throw Error('META_STANDBY_UNSAFE_QUEUE');
   }
  });
 };
}
