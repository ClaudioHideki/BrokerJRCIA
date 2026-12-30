import { z } from 'zod';
import type { MetaWebhookRouteOptions } from '../../http/routes/meta-webhooks.js';
import { createMetaIngestor, type MetaIngestOptions } from '../messaging/ingest.js';
import { createPostgresMessagingRepository } from '../messaging/repository.js';
import { target } from './observation.js';

type Env = Record<string, string | undefined>;
const invalid = (): never => { throw new Error('INVALID_META_PARTNER_CONFIGURATION'); };

/** A second app must never confer WABA-wide management or inherit the default app's credentials. */
export function createPartnerWebhook(env: Env, transact: MetaIngestOptions['transact']):
  (NonNullable<MetaWebhookRouteOptions['partner']> & {channelId:string}) | undefined {
  const mode = env.META_PARTNER_MODE;
  if (!mode && !env.META_PARTNER_SCOPE && !env.META_PARTNER_VERIFY_TOKEN) return undefined;
  const appSecret = env.META_PARTNER_APP_SECRET;
  const verifyToken = env.META_PARTNER_VERIFY_TOKEN;
  const parts = env.META_PARTNER_SCOPE?.split('/') ?? [];
  const account = parts.pop();
  if (!appSecret || !verifyToken || !/^[!-~]{16,256}$/.test(appSecret) || !/^[!-~]{16,256}$/.test(verifyToken) ||
      !env.META_APP_SECRET || !env.META_WEBHOOK_VERIFY_TOKEN ||
      new Set([appSecret, verifyToken, env.META_APP_SECRET, env.META_WEBHOOK_VERIFY_TOKEN]).size !== 4 ||
      (mode !== 'VERIFY' && mode !== 'LIVE') || !account || !/^[1-9]\d{0,14}$/.test(account)) return invalid();
  let pin;
  try { pin = target(parts.join('/')); } catch { return invalid(); }
  if (!pin) return invalid();
  const [organizationId, channelId, integration, inbox, revision, waba, phone] = pin;
  if (mode === 'LIVE') {
    for (const value of [env.META_OBSERVER_GUARD, env.META_STANDBY_TARGET, env.META_HANDOVER_TARGET]) {
      const guard = target(value);
      if (guard && ((guard[0] === organizationId && guard[1] === channelId) || guard[6] === phone)) return invalid();
    }
  }
  const batch = z.object({
    object: z.literal('whatsapp_business_account'),
    entry: z.array(z.object({
      id: z.literal(waba),
      changes: z.array(z.object({
        field: z.literal('messages'),
        value: z.object({
          messaging_product: z.literal('whatsapp'),
          metadata: z.object({phone_number_id: z.literal(phone)}),
          messages: z.array(z.unknown()).max(100).optional(),
          statuses: z.array(z.unknown()).max(100).optional(),
        }).refine(v => !!(v.messages?.length || v.statuses?.length)),
      })).min(1).max(100),
    })).min(1).max(100),
  });
  const permits = (payload: unknown) => batch.safeParse(payload).success;
  const ingestMessages = createMetaIngestor({
    partnerChannel: channelId,
    bindings: { [phone]: { organizationId, channelId } },
    repository: createPostgresMessagingRepository(),
    transact: (org, operation) => transact(org, async tx => {
      // Validate and lock the real channel and destination in the same tenant transaction as the journal.
      const rows = await tx.query(`SELECT ch.id FROM messaging_channels ch
        JOIN organizations o ON o.id=ch.organization_id AND o.status='ACTIVE'
        JOIN meta_connections m ON m.organization_id=ch.organization_id AND m.channel_id=ch.id
        JOIN chatwoot_connections c ON c.organization_id=ch.organization_id AND c.channel_id=ch.id
        JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
        JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
        WHERE ch.organization_id=$1 AND ch.id=$2 AND ch.provider='META' AND ch.transport='BROKER_TRANSPORT'
        AND ch.waba_id=$3 AND ch.phone_number_id=$4 AND m.waba_id=$3 AND m.phone_number_id=$4
        AND ch.credential_reference='meta-db:'||m.id::text AND m.status='READY'
        AND (m.token_expires_at IS NULL OR m.token_expires_at>clock_timestamp())
        AND c.id=$5 AND c.inbox_id=$6 AND c.status='READY' AND c.encrypted_webhook_secret IS NOT NULL
        AND d.approval_status='APPROVED' AND d.revision=$7 AND a.status='READY' AND a.account_id=$8
        FOR SHARE OF m,ch,c,a,d`, [organizationId,channelId,waba,phone,integration,inbox,revision,account]);
      if (rows.rowCount !== 1) throw new Error('PARTNER_DESTINATION_UNAVAILABLE');
      return operation(tx);
    }),
  });
  return { appSecret, verifyToken, channelId, permits, async ingest(payload) {
    if (mode !== 'LIVE' || !permits(payload)) throw new Error('PARTNER_NOT_ACTIVE');
    await ingestMessages(payload);
  }};
}
