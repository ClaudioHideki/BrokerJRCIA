import { z } from 'zod';
import type { TenantTransaction } from '../../db/tenant-transaction.js';
import type { EnqueueOutgoingInput } from '../messaging/repository.js';

const identifier = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const notice = z.strictObject({
  ticket_id: identifier,
  solution_id: identifier,
  protocol: z.string().regex(/^JRC-[1-9]\d*-[1-9]\d*$/),
  contact_id: identifier,
});
export type BranefN3Notice = z.infer<typeof notice>;

type Scope = { organizationId: string; channelId?: string; integrationId: string; accountId: number; inboxId: number };
export function branefN3Scope(scope:Scope): boolean {
  return Boolean(scope.channelId) &&
    process.env.BRANEF_PERMANENT_REENTRY_SCOPE === [scope.organizationId,scope.channelId,scope.integrationId,scope.accountId,scope.inboxId].join('/');
}

export function readBranefN3Notice(attributes:Record<string,unknown>):BranefN3Notice|undefined {
  const parsed=notice.safeParse(attributes.jrc_branef_n3_notice);
  return parsed.success?parsed.data:undefined;
}

export function branefN3Text(value:BranefN3Notice):string {
  return `BRANEF | Retorno do chamado #${value.ticket_id}\nProtocolo ${value.protocol}\n` +
    'O Suporte N3 solucionou o chamado. Se ainda precisar de ajuda, envie uma nova mensagem por aqui.';
}

// Same provider destination as the signed reply. A notification may use the
// historical cycle, but cannot claim the current cycle or cancel its bot.
export async function mayForwardSupersededN3(tx:TenantTransaction,input:EnqueueOutgoingInput):Promise<boolean> {
  if(input.source!=='OPERATOR'||input.content.type!=='TEXT'||!input.chatwootReplyProof||!process.env.BRANEF_PERMANENT_REENTRY_SCOPE)return false;
  return Boolean((await tx.query(`SELECT 1 FROM integration_jobs j
    JOIN chatwoot_attendance_observations o ON o.organization_id=j.organization_id AND o.integration_id=j.integration_id
      AND o.id::text=j.payload->>'attendanceObservationId'
    JOIN chatwoot_conversations m ON m.organization_id=o.organization_id AND m.integration_id=o.integration_id
      AND m.conversation_id=o.conversation_id AND m.remote_conversation_id=o.remote_conversation_id
    JOIN chatwoot_connections c ON c.organization_id=m.organization_id AND c.id=m.integration_id
      AND c.channel_id=o.channel_id AND c.inbox_id=o.inbox_id AND c.status='READY'
    JOIN chatwoot_accounts a ON a.organization_id=c.organization_id AND a.status='READY'
      AND a.account_id=o.account_id AND a.credential_version=o.credential_revision
    JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
      AND d.revision=o.destination_revision AND d.approval_status='APPROVED'
    WHERE j.organization_id=$1 AND j.id=$2 AND j.lease_token=$3 AND j.status='RUNNING' AND j.lease_expires_at>now()
      AND m.conversation_id=$4 AND c.channel_id=$5 AND j.kind='CHATWOOT_REPLY' AND j.payload->'content'=$6::jsonb
      AND concat_ws('/',c.organization_id,c.channel_id,c.id,a.account_id,c.inbox_id)=$7
      AND j.payload->>'attendanceKind'='AUTOMATED_REPLY' AND j.payload->>'n3Return'='true' AND o.disposition='APPLIED'
      AND o.event @> '{"kind":"AUTOMATED_REPLY","mayForwardReply":true,"interruptsBot":false}'::jsonb
      AND o.event->>'remoteMessageId'=j.payload->>'messageId' AND m.remote_conversation_id::text=j.payload->>'conversationId'
      AND o.event->'n3Notice'->>'contact_id'=m.contact_id::text AND o.destination_revision::text=j.payload->>'destinationRevision'`,
  [input.organizationId,input.chatwootReplyProof.jobId,input.chatwootReplyProof.leaseToken,input.conversationId,input.channelId,
    JSON.stringify(input.content),process.env.BRANEF_PERMANENT_REENTRY_SCOPE])).rowCount);
}
