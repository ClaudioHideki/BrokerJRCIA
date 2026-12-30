import { z } from 'zod';
import { target } from '../meta-onboarding/observation.js';
import type { MessagingChannel } from './types.js';

export class PartnerCheckUnavailable extends Error {
  readonly status = 503;
  constructor() { super('META_PARTNER_CHECK_UNAVAILABLE'); }
}

export function destination(raw?: string) {
  const parts = raw?.split('/') ?? [];
  const accountId = parts.pop();
  if (!accountId || !/^[1-9]\d{0,14}$/u.test(accountId)) return;
  try {
    const pin = target(parts.join('/'));
    if (!pin) return;
    const [organizationId, channelId, integrationId, inboxId, destinationRevision, wabaId, phoneNumberId] = pin;
    return { organizationId, channelId, integrationId, inboxId, destinationRevision, wabaId, phoneNumberId, accountId };
  } catch { return; }
}

type Destination = NonNullable<ReturnType<typeof destination>>;
export type MetaPartnerTransportInput = Readonly<Destination & {
  appId: string;
  graphVersion: string;
  accessToken: string;
}>;
export type MetaPartnerTransportProof = Readonly<{
  appId: string;
  wabaId: string;
  phoneNumberId: string;
  messaging: boolean;
  responsible: boolean;
  expiresAtMs: number;
}>;
export type MetaPartnerTransportVerifier =
  (input: MetaPartnerTransportInput) => Promise<MetaPartnerTransportProof>;

type Credential = { accessToken: string; graphVersion: string };
const denied = (): never => { throw new Error('META_CHANNEL_NOT_CONFIGURED'); };

/** Reserve both local and physical IDs. A changed binding must never select a default credential. */
export function createMetaPartnerTransport(
  env: NodeJS.ProcessEnv,
  resolveDynamic?: (channel: MessagingChannel) => Promise<Credential>,
  verify?: MetaPartnerTransportVerifier,
) {
  const { META_PARTNER_MODE: mode, META_PARTNER_SCOPE: ingress,
    META_PARTNER_TRANSPORT_SCOPE: scope, META_PARTNER_TRANSPORT_TOKEN: accessToken,
    META_PARTNER_TRANSPORT_APP_ID: appId } = env;
  if (!scope && !accessToken && !appId && mode !== 'LIVE') return;
  const pin = destination(scope);
  const inbound = destination(ingress);
  if (!pin && !inbound) throw new Error('INVALID_META_PARTNER_TRANSPORT_CONFIGURATION');

  // API and worker must both see the same active receiver, even with no webhook secrets on the worker.
  const matchesIngress = mode === 'LIVE' && ingress === scope;
  const secrets = [env.META_APP_SECRET, env.META_WEBHOOK_VERIFY_TOKEN,
    env.META_PARTNER_APP_SECRET, env.META_PARTNER_VERIFY_TOKEN];
  const allowed = pin && matchesIngress && appId && /^[1-9]\d{4,63}$/u.test(appId) &&
    appId !== env.META_APP_ID && accessToken && /^[!-~]{16,4096}$/u.test(accessToken) &&
    !secrets.includes(accessToken) && ![env.META_OBSERVER_GUARD, env.META_STANDBY_TARGET, env.META_HANDOVER_TARGET]
      .some(raw => {
        try {
          const other = target(raw);
          return other && (other[1] === pin.channelId || other[6] === pin.phoneNumberId);
        } catch { return true; }
      });

  // This resolver owns exactly one immutable scope, app and service token. Coalesce only
  // its external proof. The database grant is checked independently on every resolution.
  let cache: { reference: string; version: string; proof: Promise<number>; validUntil?: number } | undefined;
  async function authorize(input: MetaPartnerTransportInput) {
    if (!verify) return denied();
    const proof = await verify(input);
    const now = Date.now();
    if (proof.appId !== input.appId || proof.wabaId !== input.wabaId || proof.phoneNumberId !== input.phoneNumberId ||
        proof.messaging !== true || proof.responsible !== true || !Number.isSafeInteger(proof.expiresAtMs) ||
        proof.expiresAtMs <= now) return denied();
    return Math.min(now + 60_000, proof.expiresAtMs);
  }
  async function check(input: MetaPartnerTransportInput, reference: string) {
    const version = input.graphVersion;
    if (cache?.reference !== reference || cache.version !== version ||
        (cache.validUntil !== undefined && cache.validUntil <= Date.now())) {
      cache = { reference, version, proof: authorize(Object.freeze(input)) };
    }
    const current = cache;
    try {
      current.validUntil = await current.proof;
      if (current.validUntil <= Date.now()) denied();
    } catch (error) {
      if (cache === current) cache = undefined;
      if (error instanceof PartnerCheckUnavailable) throw new PartnerCheckUnavailable();
      denied();
    }
  }

  return {
    configured: !!allowed,
    reserves(channel: MessagingChannel) {
      return [pin, inbound].some(p => p && (channel.id === p.channelId || channel.phoneNumberId === p.phoneNumberId));
    },
    async resolve(channel: MessagingChannel) {
      if (!allowed || !pin || !appId || !accessToken || !resolveDynamic || !verify ||
          channel.provider !== 'META' || (channel.transport !== undefined && channel.transport !== 'BROKER_TRANSPORT') ||
          channel.id !== pin.channelId || channel.organizationId !== pin.organizationId ||
          channel.wabaId !== pin.wabaId || channel.phoneNumberId !== pin.phoneNumberId ||
          !channel.credentialReference.startsWith('meta-db:') ||
          !z.uuid().safeParse(channel.credentialReference.slice(8)).success) return denied();
      const reference = channel.credentialReference;
      const current = await resolveDynamic(channel);
      const { graphVersion } = current;
      if (!current.accessToken || current.accessToken === accessToken ||
          !/^v[1-9]\d{0,2}\.0$/u.test(graphVersion)) return denied();
      await check({ ...pin, appId, graphVersion, accessToken }, reference);
      return { accessToken, graphVersion, phoneNumberId: pin.phoneNumberId, wabaId: pin.wabaId };
    },
  };
}
