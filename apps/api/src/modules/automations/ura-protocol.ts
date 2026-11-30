import type {TenantTransaction} from '../../db/tenant-transaction.js';

export async function uraProtocolTarget(tx:TenantTransaction, org:string, channelId:string, automationId:string, version:number, conversationId:string|null) {
  if (!conversationId || process.env.JRC_URA_PROTOCOL_TEST_SCOPE!==[org,channelId,automationId,version].join('/') ||
      !process.env.JRC_URA_PROTOCOL_TEST_CONTACT_ID) return;
  const selected=await tx.query(`select 1 from messaging_conversations where organization_id=$1 and id=$2 and channel_id=$3
    and contact_id::text=$4 and recipient_kind='INDIVIDUAL'`,[org,conversationId,channelId,process.env.JRC_URA_PROTOCOL_TEST_CONTACT_ID]);
  if (!selected.rowCount) return;
  const configurationId=Number(process.env.JRC_URA_PROTOCOL_TEST_CONFIGURATION_ID);
  const configurationRevision=Number(process.env.JRC_URA_PROTOCOL_TEST_CONFIGURATION_REVISION);
  if (![configurationId,configurationRevision].every(number=>Number.isSafeInteger(number) && number>0)) throw Error('AUTOMATION_URA_CONFIGURATION_INVALID');
  return {channelId,configurationId,configurationRevision};
}

/** A physical mirror can appear in the JRC after its canonical Broker admission. */
export async function uraMirrorProof(tx:TenantTransaction, org:string, channel:string, conversation:string|null,
  execution:string, admittedAt:number) {
  const event=(await tx.query<{event_key:string;message_id:string|null}>(`select e.event_key, m.id as message_id
    from automation_events e left join messaging_messages m on m.organization_id=e.organization_id and m.channel_id=$3
      and m.conversation_id=$4 and m.direction='INCOMING' and e.event_key='message:' || m.id::text
    where e.organization_id=$1 and e.execution_id=$2 and e.type='MESSAGE' and e.status='CONSUMED'
      and e.admitted_at >= to_timestamp($5::double precision/1000) and e.admitted_at < to_timestamp(($5::double precision+1)/1000)
    order by e.queue_sequence desc limit 1`,[org,execution,channel,conversation,admittedAt])).rows[0];
  if(!event || event.event_key.startsWith('message:') && !event.message_id)throw Error('AUTOMATION_URA_INGRESS_MISSING');
  return event.message_id ? {id:event.message_id,admitted_at_ms:admittedAt} : undefined;
}
