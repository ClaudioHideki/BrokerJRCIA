import {z} from 'zod';
import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {railsAttributes} from './direct-source-policy.js';

const invitation=z.object({message_type:z.union([z.literal('template'),z.literal(3)]),
 content_type:z.literal('input_csat'),private:z.literal(false),sender:z.null().optional(),
 content_attributes:railsAttributes.pipe(z.object({branef_csat_chat:z.literal(true),branef_protocol:z.string().regex(/^JRC-[1-9]\d*-[1-9]\d*$/u),
  branef_attendance_id:z.number().int().positive()}))});
export function chatCsatInvitation(raw:unknown){
 const parsed=invitation.safeParse(raw);
 if(parsed.success)return {protocol:parsed.data.content_attributes.branef_protocol,attendanceId:parsed.data.content_attributes.branef_attendance_id};
}
export function chatCsatRating(content:unknown):number|undefined{
 const parsed=z.object({type:z.literal('TEXT'),text:z.string()}).safeParse(content);
 if(parsed.success&&/^[1-5]$/u.test(parsed.data.text.trim()))return Number(parsed.data.text.trim());
}

/** The caller holds the channel lock. A signed invitation and a confirmed
 * physical send can retain a score in its old mapping; no cycle is reopened. */
export async function findChatCsatReplyConversation(tx:TenantTransaction,input:{organizationId:string;channelId:string;contactId:string;
 providerMessageId:string;content:unknown;occurredAt:Date}):Promise<string|undefined>{
 const integrations=process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS?.split(',').map(v=>v.trim()).filter(v=>z.uuid().safeParse(v).success)??[];
 if(!integrations.length||chatCsatRating(input.content)===undefined)return;
 const row=(await tx.query<{id:string;observation_id:string}>(`SELECT c.id,o.id AS observation_id
 FROM chatwoot_attendance_observations o
 JOIN chatwoot_conversations map ON map.organization_id=o.organization_id AND map.integration_id=o.integration_id
  AND map.remote_conversation_id=o.remote_conversation_id AND map.conversation_id=o.conversation_id
 JOIN messaging_conversations c ON c.organization_id=map.organization_id AND c.id=map.conversation_id
 JOIN chatwoot_attendance_controls control ON control.organization_id=c.organization_id AND control.conversation_id=c.id
 JOIN chatwoot_attendance_observations closed ON closed.organization_id=control.organization_id AND closed.id=control.last_observation_id
 JOIN chatwoot_connections connection ON connection.organization_id=o.organization_id AND connection.id=o.integration_id
  AND connection.channel_id=c.channel_id AND connection.status='READY' AND connection.inbox_id=o.inbox_id
 JOIN chatwoot_accounts account ON account.organization_id=o.organization_id AND account.account_id=o.account_id
  AND account.status='READY' AND account.credential_version=o.credential_revision
 JOIN chatwoot_destinations destination ON destination.organization_id=account.organization_id AND destination.base_url=account.base_url
  AND destination.approval_status='APPROVED' AND destination.revision=o.destination_revision
 JOIN chatwoot_messages sent_map ON sent_map.organization_id=o.organization_id AND sent_map.integration_id=o.integration_id
  AND sent_map.remote_message_id=(o.event->>'remoteMessageId')::bigint
 JOIN messaging_messages sent ON sent.organization_id=sent_map.organization_id AND sent.id=sent_map.message_id
  AND sent.conversation_id=c.id AND sent.direction='OUTGOING' AND sent.state IN ('SENT','DELIVERED','READ')
 WHERE o.organization_id=$1 AND c.channel_id=$2 AND c.contact_id=$3 AND o.integration_id=ANY($6::uuid[])
  AND o.disposition='APPLIED' AND o.event->>'kind'='NATIVE_CSAT' AND o.event ? 'nativeChatCsat'
  AND control.remote_conversation_id=map.remote_conversation_id AND control.state IN ('HUMAN','PAUSED') AND c.mode='HUMAN'
  AND closed.disposition='APPLIED' AND closed.event->>'kind'='CONVERSATION_CONTROL' AND closed.event->>'status'='resolved'
  AND (o.event->>'nativeChatCsatReplyProviderId'=$4 OR (NOT(o.event ? 'nativeChatCsatReplyProviderId')
   AND o.created_at>$5::timestamptz-interval '24 hours' AND o.created_at<=$5::timestamptz+interval '1 second'
   AND NOT EXISTS(SELECT 1 FROM messaging_conversations newer WHERE newer.organization_id=c.organization_id
    AND newer.channel_id=c.channel_id AND newer.contact_id=c.contact_id AND newer.created_at>c.created_at)))
 ORDER BY o.created_at DESC,o.id DESC LIMIT 1 FOR UPDATE OF o`,
 [input.organizationId,input.channelId,input.contactId,input.providerMessageId,input.occurredAt,integrations])).rows[0];
 if(!row)return;
 await tx.query(`UPDATE chatwoot_attendance_observations SET event=jsonb_set(event,'{nativeChatCsatReplyProviderId}',to_jsonb($3::text))
  WHERE organization_id=$1 AND id=$2`,[input.organizationId,row.observation_id,input.providerMessageId]);
 return row.id;
}
