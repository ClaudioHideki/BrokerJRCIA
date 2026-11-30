import type {TenantTransaction} from '../../db/tenant-transaction.js';
import {z} from 'zod';

export function humanGroupIngressOrganizations(value: string | undefined): ReadonlySet<string> {
  return new Set(value?.trim() ? value.split(',').map(id => z.uuid().parse(id.trim()).toLowerCase()) : []);
}

// Called under the channel lock after the same number was observed before and after the provider read.
// A successful onboarding can bind exactly once. Changing a number or destination never repins an old operation.
export async function bindHumanGroupIngress(tx:TenantTransaction,org:string,channel:string,phoneFingerprint:string){
 await tx.query(`INSERT INTO whatsapp_group_ingress_policies
   (organization_id,onboarding_id,channel_id,integration_id,instance_id,account_id,inbox_id,destination_revision,credential_revision,
    identity_revision,identity_fingerprint,health_revision,approved_fingerprint)
   SELECT o.organization_id,o.id,c.id,x.id,c.instance_id,a.account_id,x.inbox_id,d.revision,a.credential_version,
    k.identity_revision,k.identity_fingerprint,h.identity_revision,h.approved_fingerprint
   FROM messaging_channels c JOIN whatsapp_group_catalogs k ON k.organization_id=c.organization_id AND k.channel_id=c.id
   JOIN chatwoot_connections x ON x.organization_id=c.organization_id AND x.channel_id=c.id
   JOIN chatwoot_connection_health h ON h.organization_id=c.organization_id AND h.integration_id=x.id AND h.channel_id=c.id
   JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
   JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
   JOIN chatwoot_onboarding_operations o ON o.organization_id=c.organization_id AND o.channel_id=c.id AND o.integration_id=x.id
    AND o.instance_id=c.instance_id AND o.inbox_id=x.inbox_id AND o.account_id=a.account_id AND o.destination_revision=d.revision AND o.chatwoot_origin=a.base_url
   WHERE c.organization_id=$1 AND c.id=$2 AND c.transport='BROKER_TRANSPORT' AND c.provider='BAILEYS'
    AND o.state='SUCCEEDED' AND o.stage='DONE' AND o.input->'humanAttendance'='true'::jsonb
    AND x.status='READY' AND a.status='READY' AND d.approval_status='APPROVED'
    AND h.identity_enforced AND h.observed_connected AND h.identity_error IS NULL AND h.approved_fingerprint=$3 AND h.observed_fingerprint=$3
    AND NOT EXISTS(SELECT 1 FROM whatsapp_group_ingress_policies existing WHERE existing.organization_id=o.organization_id AND existing.onboarding_id=o.id)
   ON CONFLICT(organization_id,onboarding_id) DO NOTHING`,[org,channel,phoneFingerprint]);
}

export async function updateGroupIngressExclusions(tx:TenantTransaction,org:string,channel:string,revision:string,fingerprint:string,selection:{groupJid:string;enabled:boolean}|{allCurrent:true}){
 const scope=[org,channel,revision,fingerprint];
 if ('allCurrent' in selection) {
  await tx.query(`DELETE FROM whatsapp_group_ingress_exclusions e USING whatsapp_group_catalog_items i
   WHERE e.organization_id=$1 AND e.channel_id=$2 AND e.identity_revision=$3 AND e.identity_fingerprint=$4
    AND (i.organization_id,i.channel_id,i.group_jid)=(e.organization_id,e.channel_id,e.group_jid)`,scope);
 } else if (selection.enabled) {
  await tx.query('DELETE FROM whatsapp_group_ingress_exclusions WHERE organization_id=$1 AND channel_id=$2 AND identity_revision=$3 AND identity_fingerprint=$4 AND group_jid=$5',[...scope,selection.groupJid]);
 } else {
  await tx.query(`INSERT INTO whatsapp_group_ingress_exclusions(organization_id,channel_id,identity_revision,identity_fingerprint,group_jid)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[...scope,selection.groupJid]);
 }
}

// The input must be a currently processed canonical inbound. All authoritative catalog,
// physical membership and webhook checks still run in the calling snapshot query.
export function humanGroupIngressProof(messageParameter:'$5'|'$6') {
 return `EXISTS(
 SELECT 1 FROM whatsapp_group_ingress_policies policy
 JOIN chatwoot_onboarding_operations op ON op.organization_id=policy.organization_id AND op.id=policy.onboarding_id
 JOIN chatwoot_connection_health h ON h.organization_id=policy.organization_id AND h.channel_id=policy.channel_id AND h.integration_id=policy.integration_id
 JOIN messaging_messages incoming ON incoming.organization_id=policy.organization_id AND incoming.channel_id=policy.channel_id
 JOIN whatsapp_group_transport_facts fact ON fact.organization_id=incoming.organization_id AND fact.channel_id=incoming.channel_id
  AND fact.message_id=incoming.id AND fact.conversation_id=incoming.conversation_id AND fact.provider_message_id=incoming.upstream_message_id
 WHERE policy.organization_id=c.organization_id AND policy.channel_id=c.id AND policy.integration_id=x.id AND policy.instance_id=c.instance_id
 AND policy.account_id=a.account_id AND policy.inbox_id=x.inbox_id AND policy.destination_revision=d.revision
 AND op.state='SUCCEEDED' AND op.stage='DONE' AND op.chatwoot_origin=a.base_url
 AND (policy.credential_revision=a.credential_version OR
  (a.credential_version>policy.credential_revision AND h.callback_verified_at IS NOT NULL
   AND h.callback_destination_revision=d.revision AND h.callback_credential_version=a.credential_version))
 AND policy.identity_revision=k.identity_revision AND policy.identity_fingerprint=k.identity_fingerprint
 AND h.identity_enforced AND h.observed_connected AND h.identity_error IS NULL AND h.identity_revision=policy.health_revision
 AND h.approved_fingerprint=policy.approved_fingerprint AND h.observed_fingerprint=policy.approved_fingerprint
 AND incoming.id=${messageParameter}::uuid AND incoming.conversation_id=m.id AND incoming.direction='INCOMING' AND incoming.source='CONTACT'
 AND NOT incoming.is_historical AND incoming.provider_scope='g3:'||m.group_jid||':'||k.identity_revision::text
 AND NOT fact.from_me AND fact.group_jid=m.group_jid AND fact.identity_revision=k.identity_revision AND fact.identity_fingerprint=k.identity_fingerprint
 AND fact.received_at>=op.updated_at AND fact.occurred_at>=date_trunc('second',op.updated_at)
 AND NOT EXISTS (SELECT 1 FROM whatsapp_group_ingress_exclusions e WHERE e.organization_id=c.organization_id AND e.channel_id=c.id
   AND e.identity_revision=k.identity_revision AND e.identity_fingerprint=k.identity_fingerprint AND e.group_jid=m.group_jid))`;
}
