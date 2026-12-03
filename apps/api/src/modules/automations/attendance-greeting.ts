import type { TenantTransaction } from '../../db/tenant-transaction.js';
import { resolveAttendanceScope } from '../attendance/repository.js';
import { readChatwootAccount, type AccountRow } from '../integrations/chatwoot-context.js';
import type { ChatwootClient } from '../integrations/chatwoot-client.js';
import type { OutboxRow } from './repository.js';

type IDs = { accountId: number; inboxId: number; conversationId: number; contactId: number; messageId: number };
type GreetingConversation = Awaited<ReturnType<ChatwootClient['attendanceForGreeting']>>;

export function confirmedGreetingProtocol(ids: IDs, conversation: GreetingConversation) {
  const attendance = conversation.branef_resolution;
  if (conversation.id !== ids.conversationId || conversation.account_id !== ids.accountId ||
      conversation.inbox_id !== ids.inboxId || conversation.meta.sender.id !== ids.contactId ||
      !attendance?.enabled || attendance.state !== 'open' ||
      attendance.protocol !== `JRC-${ids.conversationId}-${ids.messageId}`) {
    throw new Error('ATTENDANCE_GREETING_UNCONFIRMED');
  }
  return attendance.protocol;
}

export async function greetingProtocol(tx: TenantTransaction, item: OutboxRow, client: (account: AccountRow) => ChatwootClient) {
  const org = item.organizationId;
  const scope = await resolveAttendanceScope(tx, org, item.channelId);
  const account = await readChatwootAccount(tx, org);
  if (!scope || !account) throw new Error('ATTENDANCE_GREETING_SCOPE_UNAVAILABLE');
  // The mirror belongs to the message that started this execution. A contact's latest
  // conversation or message can already belong to another attendance.
  const result = await tx.query<{ conversation_id: string; contact_id: string; message_id: string }>(
    `SELECT c.remote_conversation_id AS conversation_id, c.contact_id, link.remote_message_id AS message_id
       FROM automation_executions e
       JOIN messaging_messages m ON m.organization_id=e.organization_id AND m.channel_id=e.channel_id
            AND m.conversation_id=e.conversation_id AND m.direction='INCOMING' AND e.trigger_event_key='message:' || m.id::text
       JOIN chatwoot_conversations c ON c.organization_id=e.organization_id AND c.conversation_id=e.conversation_id AND c.integration_id=$5
       JOIN chatwoot_messages link ON link.organization_id=m.organization_id AND link.message_id=m.id AND link.integration_id=c.integration_id
      WHERE e.organization_id=$1 AND e.channel_id=$2 AND e.conversation_id=$3 AND e.id=$4`,
    [org, item.channelId, item.conversationId, item.executionId, scope.integrationId]);
  const mirror = result.rows[0];
  if (!mirror) throw new Error('ATTENDANCE_GREETING_WAITING_FOR_MIRROR');
  const ids = { accountId: scope.accountId, inboxId: scope.inboxId, conversationId: Number(mirror.conversation_id),
    contactId: Number(mirror.contact_id), messageId: Number(mirror.message_id) };
  if (!Object.values(ids).every(id => Number.isSafeInteger(id) && id > 0)) throw new Error('ATTENDANCE_GREETING_INVALID_MIRROR');
  const conversation = await client(account).withRequestTimeout(4000).attendanceForGreeting(ids.accountId, ids.conversationId);
  return confirmedGreetingProtocol(ids, conversation);
}
