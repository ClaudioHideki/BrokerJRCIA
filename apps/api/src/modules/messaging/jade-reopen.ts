import { createHash } from 'node:crypto';
import type { MetaMessageTemplate } from '@jrc/providers';
import type { TenantTransaction } from '../../db/tenant-transaction.js';
import type { Message } from './types.js';

const prefix = 'jade-reopen:v1:';
export const jadeReopenKey = (sessionId: string) => prefix + sessionId;

// Pin what was approved at acceptance. Meta can return object keys in a different order.
export function jadeReopenDigest(conversationId: string, template: MetaMessageTemplate) {
  const { id, name, language, category, components } = template;
  const data = JSON.stringify([conversationId, id, name, language, category, components], (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
      : value);
  return createHash('sha256').update(data).digest('hex');
}

// A customer can reply or a handoff can end between acceptance and dispatch.
// Run only for the broker's own resumption template, under the claim's conversation lock.
export async function jadeReopenStillValid(tx: TenantTransaction, message: Message, key?: string | null) {
  if (message.source !== 'OPERATOR' || message.content.type !== 'TEMPLATE' || !key?.startsWith(prefix)) return true;
  const session = key.slice(prefix.length);
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(session)) return false;
  const result = await tx.query(`
    SELECT 1 FROM messaging_messages q
    JOIN messaging_conversations m ON m.organization_id=q.organization_id AND m.id=q.conversation_id
      AND m.channel_id=q.channel_id AND m.mode='HUMAN' AND m.recipient_kind='INDIVIDUAL'
    JOIN attendance_sessions s ON s.organization_id=q.organization_id AND s.id=$3
      AND s.channel_id=q.channel_id AND s.conversation_id=q.conversation_id AND s.state='HUMAN_ACTIVE'
    JOIN attendance_owners ow ON ow.organization_id=s.organization_id AND ow.channel_id=s.channel_id
      AND ow.integration_id=s.integration_id AND ow.executor='BROKER' AND ow.revision=s.owner_revision
      AND ow.automation_id=s.automation_id AND ow.version=s.version
    JOIN chatwoot_attendance_controls c ON c.organization_id=s.organization_id AND c.channel_id=s.channel_id
      AND c.conversation_id=s.conversation_id AND c.integration_id=s.integration_id AND c.cycle=s.cycle
      AND c.remote_conversation_id=s.remote_conversation_id AND c.destination_revision=s.destination_revision
      AND c.account_id=s.account_id AND c.inbox_id=s.inbox_id AND c.state='HUMAN'
    JOIN chatwoot_attendance_observations o ON o.organization_id=c.organization_id AND o.id=c.last_observation_id
      AND o.channel_id=c.channel_id AND o.integration_id=c.integration_id AND o.conversation_id=c.conversation_id
      AND o.cycle=c.cycle AND o.disposition='APPLIED' AND o.remote_conversation_id=c.remote_conversation_id
      AND o.account_id=c.account_id AND o.inbox_id=c.inbox_id AND o.destination_revision=c.destination_revision
      AND o.event->>'kind'='CONVERSATION_CONTROL' AND o.event->>'status'='open'
      AND o.event#>>'{assignee,kind}'='HUMAN' AND o.event#>>'{assignee,id}' IS NOT NULL
    JOIN chatwoot_connections co ON co.organization_id=s.organization_id AND co.id=s.integration_id
      AND co.channel_id=s.channel_id AND co.inbox_id=s.inbox_id AND co.status='READY'
    JOIN chatwoot_accounts a ON a.organization_id=s.organization_id AND a.account_id=s.account_id
      AND a.credential_version=o.credential_revision AND a.status='READY'
    JOIN chatwoot_destinations d ON d.organization_id=s.organization_id AND d.base_url=a.base_url
      AND d.revision=s.destination_revision AND d.approval_status='APPROVED'
    JOIN attendance_handoff_operations h ON h.organization_id=s.organization_id AND h.execution_id=s.execution_id
      AND h.integration_id=s.integration_id AND h.conversation_id=s.conversation_id AND h.state='APPLIED'
      AND h.snapshot->>'sessionId'=s.id::text AND h.snapshot#>>'{target,teamId}'=o.event->>'teamId'
    WHERE q.organization_id=$1 AND q.id=$2 AND q.requires_opt_in
      AND (SELECT i.created_at FROM messaging_messages i
           WHERE i.organization_id=q.organization_id AND i.channel_id=q.channel_id
             AND i.conversation_id=q.conversation_id AND i.direction='INCOMING' AND NOT i.is_historical
           ORDER BY i.created_at DESC,i.id DESC LIMIT 1) <= q.created_at - interval '24 hours'
    LIMIT 1`, [message.organizationId, message.id, session]);
  return result.rows.length === 1;
}
