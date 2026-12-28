import {z} from 'zod';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {createHash} from 'node:crypto';

const positive=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const asset=z.string().regex(/^[1-9][0-9]{4,63}$/);
const language=z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/);
const grant=z.strictObject({
 owner:z.uuid(),business:z.uuid(),host:z.uuid(),channel:z.uuid(),key:z.uuid(),
 origin:z.url().refine(v=>v.startsWith('https://')&&new URL(v).origin===v),
 account:positive,inbox:positive,revision:positive,waba:asset,phone:asset,
 since:z.iso.datetime(),until:z.iso.datetime(),mode:z.enum(['RELAY','NATIVE']),
 templates:z.array(z.string().regex(/^[a-z0-9_]{1,512}:[a-z]{2,3}(?:_[A-Z]{2})?$/)).max(100),
}).refine(g=>Date.parse(g.until)>Date.parse(g.since) &&
 (g.mode!=='NATIVE'||(g.owner===g.host&&g.owner===g.business)));
export type LineGrant=z.infer<typeof grant>;
type Host=Pick<LineGrant,'host'|'key'|'account'|'inbox'|'origin'|'revision'>;
export function readLineGrants(raw?:string):LineGrant[]{
 if(!raw)return [];
 try{
  const grants=z.array(grant).max(100).parse(JSON.parse(raw));
  for(const ids of [grants.map(g=>g.channel),grants.map(g=>g.phone),grants.map(g=>[g.origin,g.account,g.inbox].join('/'))]){
   if(new Set(ids).size!==ids.length)throw Error();
  }
  return grants;
 }catch{throw Error('INVALID_META_LINE_GRANTS');}
}
export function lineScope(grants:LineGrant[],p:Host,now:Date){
 return grants.find(g=>g.host===p.host&&g.key===p.key&&g.account===p.account&&g.inbox===p.inbox&&
  g.revision===p.revision&&g.origin===p.origin&&Date.parse(g.since)<=now.getTime()&&now.getTime()<Date.parse(g.until));
}
export const LineCommand=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('status')}),
 z.strictObject({action:z.literal('incoming'),after:z.string().regex(/^(0|[1-9][0-9]{0,17})$/)}),
 z.strictObject({action:z.literal('reply'),conversation:z.uuid(),message:positive,text:z.string().trim().min(1).max(4096)}),
 z.strictObject({action:z.literal('template'),conversation:z.uuid().optional(),remoteConversation:positive.optional(),campaign:positive,delivery:positive,
  name:z.string().regex(/^[a-z0-9_]{1,512}$/),language,variables:z.array(z.string().max(1024)).max(100)})
  .refine(q=>Boolean(q.conversation)!==Boolean(q.remoteConversation)),
 z.strictObject({action:z.literal('receipt'),id:z.uuid()}),
]);
export type LineRequest=z.infer<typeof LineCommand>;
export function linePrefix(g:LineGrant){
 return 'meta-line:'+createHash('sha256').update(JSON.stringify([g.owner,g.business,g.host,g.channel,g.origin,g.account,g.inbox,g.phone])).digest('hex').slice(0,32)+':';
}
export function deliveryKey(g:LineGrant,command:Extract<LineRequest,{action:'reply'|'template'}>){
 return linePrefix(g)+(command.action==='reply'?'reply:'+command.message:'template:'+command.campaign+':'+command.delivery);
}
export async function marketingHold(tx:TenantTransaction,owner:string,channel:string,conversation:string){
 const result=await tx.query(`SELECT 1 FROM messaging_conversations v
 JOIN messaging_contacts c ON c.id=v.contact_id AND c.organization_id=v.organization_id
 JOIN messaging_inbox_events e ON e.organization_id=v.organization_id AND e.channel_id=v.channel_id
 JOIN messaging_messages m ON m.organization_id=e.organization_id AND m.channel_id=e.channel_id AND m.upstream_message_id=substr(e.event_key,14)
 JOIN messaging_conversations old ON old.organization_id=m.organization_id AND old.id=m.conversation_id AND old.contact_id=c.id
 WHERE v.organization_id=$1 AND v.channel_id=$2 AND v.id=$3 AND m.direction='OUTGOING'
 AND ((starts_with(e.event_key,'block:131050:') AND (c.consent_updated_at IS NULL OR c.consent_updated_at<=e.received_at))
 OR (starts_with(e.event_key,'block:131049:') AND e.received_at>now()-interval '24 hours')) LIMIT 1`,[owner,channel,conversation]);
 return Boolean(result.rowCount);
}
export async function lineDispatchAllowed(tx:TenantTransaction,owner:string,channel:string,conversation:string,
 key:string|null|undefined,content:{type:string;name?:string;language?:string},env:NodeJS.ProcessEnv=process.env){
 if(!key?.startsWith('meta-line:'))return true;
 const g=readLineGrants(env.JRC_META_LINE_GRANTS).find(v=>v.owner===owner&&v.channel===channel&&key.startsWith(linePrefix(v)));
 if(!g||Date.now()<Date.parse(g.since)||Date.now()>=Date.parse(g.until))return false;
 if(content.type==='TEMPLATE'){
  if(!g.templates.includes(content.name+':'+content.language)||await marketingHold(tx,owner,channel,conversation))return false;
 }else if(g.mode!=='RELAY'||content.type!=='TEXT')return false;
 const row=await tx.query(`SELECT 1 FROM messaging_channels ch WHERE ch.organization_id=$1 AND ch.id=$2 AND ch.provider='META'
 AND ch.waba_id=$3 AND ch.phone_number_id=$4 AND ch.deleting_at IS NULL AND ch.transport='BROKER_TRANSPORT'
 AND ch.bot_public_id IS NULL AND NOT EXISTS(SELECT 1 FROM automation_bindings b WHERE b.organization_id=$1 AND b.channel_id=$2 AND b.status='ACTIVE')
 AND CASE WHEN $5='RELAY' THEN NOT EXISTS(SELECT 1 FROM chatwoot_connections c WHERE c.organization_id=$1 AND c.channel_id=$2)
 ELSE EXISTS(SELECT 1 FROM chatwoot_connections c JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
 JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
 WHERE c.organization_id=$1 AND c.channel_id=$2 AND c.status='READY' AND a.status='READY' AND c.inbox_id=$6
 AND a.account_id=$7 AND d.revision=$8 AND d.approval_status='APPROVED' AND d.base_url=$9) END`,
 [owner,channel,g.waba,g.phone,g.mode,g.inbox,g.account,g.revision,g.origin]);
 return row.rowCount===1;
}
