import {createHash,randomUUID} from 'node:crypto';
import type {OrganizationTransaction,TenantTransaction} from '../../db/tenant-transaction.js';
import type {ChatwootControlAuth,ChatwootControlPrincipal} from '../integrations/chatwoot-control-auth.js';
import {IntegrationError} from '../integrations/integration-error.js';
import {createPostgresMessagingRepository,MessagingRepositoryError} from '../messaging/repository.js';
import {observerChannel,target} from './observation.js';
import {marketingHold,lineScope,deliveryKey,linePrefix,readLineGrants,type LineGrant,type LineRequest} from './line-policy.js';

type Options={auth:ChatwootControlAuth;env:NodeJS.ProcessEnv;transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>};
const closed=()=>new IntegrationError('META_LINE_UNAVAILABLE',409);
const denied=()=>new IntegrationError('META_LINE_FORBIDDEN',403);
const nativeSql=`SELECT ch.id, ch.waba_id, ch.phone_number_id,c.id AS integration_id,
  (mc.status='READY' AND mc.encrypted_token IS NOT NULL AND (mc.token_expires_at IS NULL OR mc.token_expires_at>now())) AS usable,
  (c.status='READY' AND c.encrypted_webhook_secret IS NOT NULL) AS bound,
  (ch.bot_public_id IS NOT NULL OR EXISTS(SELECT 1 FROM automation_bindings b
   WHERE b.organization_id=ch.organization_id AND b.channel_id=ch.id AND b.status='ACTIVE')) AS bot
  FROM chatwoot_connections c JOIN messaging_channels ch ON ch.organization_id=c.organization_id AND ch.id=c.channel_id
  JOIN meta_connections mc ON mc.organization_id=ch.organization_id AND mc.channel_id=ch.id AND mc.waba_id=ch.waba_id
   AND mc.phone_number_id=ch.phone_number_id AND ch.credential_reference='meta-db:'||mc.id::text
  WHERE c.organization_id=$1 AND c.inbox_id=$2 AND ch.provider='META' AND ch.transport='BROKER_TRANSPORT'
   AND ch.deleting_at IS NULL`;
type Info={id:string;waba_id:string;phone_number_id:string;integration_id:string;usable:boolean;bound:boolean;bot:boolean};
async function channel(tx:TenantTransaction,g:LineGrant){
 const result=await tx.query(`SELECT ch.id FROM messaging_channels ch
 JOIN organizations o ON o.id=ch.organization_id AND o.status='ACTIVE'
 JOIN meta_connections mc ON mc.organization_id=ch.organization_id AND mc.channel_id=ch.id AND mc.waba_id=ch.waba_id
  AND mc.phone_number_id=ch.phone_number_id AND ch.credential_reference='meta-db:'||mc.id::text
 JOIN meta_waba_ownership own ON own.organization_id=ch.organization_id AND own.waba_id=ch.waba_id
 WHERE ch.organization_id=$1 AND ch.id=$2 AND ch.provider='META' AND ch.transport='BROKER_TRANSPORT'
 AND ch.waba_id=$3 AND ch.phone_number_id=$4 AND ch.deleting_at IS NULL AND mc.status='READY'
 AND mc.encrypted_token IS NOT NULL AND (mc.token_expires_at IS NULL OR mc.token_expires_at>now())
 AND ch.bot_public_id IS NULL AND NOT EXISTS(SELECT 1 FROM automation_bindings b
 WHERE b.organization_id=ch.organization_id AND b.channel_id=ch.id AND b.status='ACTIVE')
 AND CASE WHEN $5='RELAY' THEN NOT EXISTS(SELECT 1 FROM chatwoot_connections c
   WHERE c.organization_id=ch.organization_id AND c.channel_id=ch.id)
 ELSE EXISTS(SELECT 1 FROM chatwoot_connections c WHERE c.organization_id=ch.organization_id AND c.channel_id=ch.id
   AND c.inbox_id=$6 AND c.status='READY' AND c.encrypted_webhook_secret IS NOT NULL) END
 FOR SHARE OF ch,mc`,[g.owner,g.channel,g.waba,g.phone,g.mode,g.inbox]);
 if(result.rowCount!==1)throw closed();
}
export function createMetaLineService(opts:Options){
 const grants=readLineGrants(opts.env.JRC_META_LINE_GRANTS);
 const repo=createPostgresMessagingRepository();
 return async(p:ChatwootControlPrincipal,inbox:number,input:LineRequest)=>{
  if(p.restriction||p.authentication.kind!=='API_KEY'||p.authentication.organizationId!==p.organizationId)throw denied();
  const caller={host:p.organizationId,account:p.accountId,inbox,origin:p.chatwootOrigin,key:p.authentication.apiKeyId,revision:p.destinationRevision};
  const g=lineScope(grants,caller,new Date());
  const write=input.action==='reply'||input.action==='template';
  const base={protocol:'jrc-meta-line/1',account:p.accountId,inbox,revision:p.destinationRevision};
  const local=await opts.transact(p.organizationId,async tx=>{
   await opts.auth.revalidate(tx,p,write?'chatwoot:manage':'chatwoot:read');
   return (await tx.query<Info>(nativeSql,[p.organizationId,inbox])).rows[0];
  });
  if(input.action==='status'&&local&&!g){
   const guarded=observerChannel(p.organizationId,local.id,opts.env);
   const expected=[p.organizationId,local.id,local.integration_id,String(inbox),String(p.destinationRevision),local.waba_id,local.phone_number_id];
   const receiving=target(opts.env.META_STANDBY_TARGET)?.join('/')===expected.join('/');
   return {...base,mode:'NATIVE',integration:local.integration_id,connected:local.usable&&local.bound,guarded,
    receiving,bot:local.bot,enabled:false,templates:[]};
  }
  if(!g||(g.mode==='RELAY'&&local)||(g.mode==='NATIVE'&&local?.id!==g.channel))throw denied();
  if(g.business!==g.host)await opts.transact(g.business,async tx=>{
   const approved=await tx.query(`SELECT 1 FROM organizations o JOIN chatwoot_destinations d ON o.id=d.organization_id
    WHERE o.id=$1 AND o.status='ACTIVE' AND d.approval_status='APPROVED' AND d.base_url=$2`,[g.business,g.origin]);
   if(!approved.rowCount)throw denied();
  });
  return opts.transact(g.owner,async tx=>{
   await channel(tx,g);
   const guarded=observerChannel(g.owner,g.channel,opts.env);
   if(input.action==='status')return {...base,mode:g.mode,connected:true,guarded,enabled:!guarded,bot:false,
    integration:local?.integration_id??g.channel,receiving:false,templates:guarded?[]:g.templates};
   if(guarded||Date.now()>=Date.parse(g.until))throw closed();
   if(input.action==='incoming'){
    if(g.mode!=='RELAY')throw denied();
    const rows=await tx.query(`SELECT m.sequence_number::text AS cursor,m.id,m.conversation_id AS conversation,
     c.id AS contact,c.external_id AS phone,m.content->>'text' AS text,extract(epoch from m.created_at)::bigint::text AS stamp
     FROM messaging_messages m JOIN messaging_conversations v ON v.id=m.conversation_id AND v.organization_id=m.organization_id AND v.channel_id=m.channel_id
     JOIN messaging_contacts c ON c.id=v.contact_id AND c.organization_id=v.organization_id
     WHERE m.organization_id=$1 AND m.channel_id=$2 AND m.direction='INCOMING' AND NOT m.is_historical
     AND m.content->>'type'='TEXT' AND v.recipient_kind='INDIVIDUAL' AND m.created_at>=$3 AND m.created_at<=now()
     AND m.sequence_number>$4::bigint AND c.external_id ~ '^[1-9][0-9]{7,14}$'
     ORDER BY m.sequence_number LIMIT 50`,[g.owner,g.channel,g.since,input.after]);
    return {...base,items:rows.rows};
   }
   if(input.action==='receipt'){
    const row=(await tx.query(`SELECT id,state FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND id=$3
     AND direction='OUTGOING' AND starts_with(idempotency_key,$4) AND created_at>=$5`,[g.owner,g.channel,input.id,linePrefix(g),g.since])).rows[0];
    if(!row)throw denied();
    return {...base,id:row.id,state:row.state};
   }
   if(!p.externalActorId||!/^\d{1,16}$/.test(p.externalActorId))throw denied();
   if(input.action==='reply'&&g.mode!=='RELAY')throw denied();
   if(input.action==='template'&&!g.templates.includes(input.name+':'+input.language))throw denied();
   // A native central knows its display ID. It cannot select an arbitrary Broker conversation.
   const native=input.action==='template'&&input.remoteConversation!==undefined;
   if(native!==(g.mode==='NATIVE'))throw denied();
   const mapping=await tx.query<{id:string}>(`SELECT v.id FROM messaging_conversations v
     WHERE v.organization_id=$1 AND v.channel_id=$2 AND v.recipient_kind='INDIVIDUAL'
     AND (($3::uuid IS NOT NULL AND v.id=$3) OR ($5::bigint IS NOT NULL AND EXISTS(
       SELECT 1 FROM chatwoot_conversations cm WHERE cm.organization_id=v.organization_id AND cm.conversation_id=v.id
       AND cm.remote_conversation_id=$5 AND cm.integration_id=$6)))
     AND EXISTS(SELECT 1 FROM messaging_messages m WHERE m.organization_id=v.organization_id AND m.conversation_id=v.id
       AND m.channel_id=v.channel_id AND m.direction='INCOMING' AND NOT m.is_historical AND m.created_at>=$4)
     FOR UPDATE OF v`,[g.owner,g.channel,input.conversation??null,g.since,native?input.remoteConversation:null,local?.integration_id??null]);
   if(mapping.rowCount!==1)throw denied();
   const conversation=mapping.rows[0]!.id;
   const content=input.action==='reply'?{type:'TEXT' as const,text:input.text}:
     {type:'TEMPLATE' as const,name:input.name,language:input.language,variables:input.variables};
   if(input.action==='template'&&await marketingHold(tx,g.owner,g.channel,conversation))
    throw new IntegrationError('META_MARKETING_HOLD',409);
   const idempotencyKey=deliveryKey(g,input);
   const bodyHash=createHash('sha256').update(JSON.stringify([conversation,content])).digest('hex');
   try{
    const {message}=await repo.enqueueOutgoing(tx,{organizationId:g.owner,channelId:g.channel,
     conversationId:conversation,id:randomUUID(),source:'OPERATOR',idempotencyKey,bodyHash,content,
     policy:{requireOptIn:input.action==='template'}});
    return {...base,id:message.id,state:message.state};
   }catch(e){if(e instanceof MessagingRepositoryError)throw new IntegrationError(e.code,409);throw e;}
  });
 };
}
