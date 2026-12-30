import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMetaClientResolver, createMetaTemplateResolver } from '../../src/modules/messaging/credentials.js';
import { PartnerCheckUnavailable } from '../../src/modules/messaging/meta-partner-transport.js';
import type { MessagingChannel } from '../../src/modules/messaging/types.js';
import type { MetaPartnerTransportInput } from '../../src/modules/messaging/meta-partner-transport.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const channelId = '22222222-2222-4222-8222-222222222222';
const integrationId = '33333333-3333-4333-8333-333333333333';
const otherId = '44444444-4444-4444-8444-444444444444';
const channel: MessagingChannel = {
  id: channelId, organizationId, transport: 'BROKER_TRANSPORT', provider: 'META',
  providerAccountId: '55555555-5555-4555-8555-555555555555', instanceId: null,
  credentialReference: 'meta-db:66666666-6666-4666-8666-666666666666',
  wabaId: '22111', phoneNumberId: '33222', botPublicId: null, botOriginReference: null,
  createdAt: new Date(0), updatedAt: new Date(0),
};
const scope = [organizationId,channelId,integrationId,91,3,22111,33222,7].join('/');
const token = 'synthetic-partner-only-token';
const config = {
  META_APP_ID: '55111', META_PARTNER_MODE: 'LIVE', META_PARTNER_SCOPE: scope,
  META_PARTNER_TRANSPORT_SCOPE: scope, META_PARTNER_TRANSPORT_TOKEN: token,
  META_PARTNER_TRANSPORT_APP_ID: '44111',
};
const credential = { accessToken: 'synthetic-regular-token', graphVersion: 'v25.0' };
const ready = async () => credential;
const proof = async () => ({
  appId: '44111', wabaId: '22111', phoneNumberId: '33222', responsible: true, messaging: true,
  expiresAtMs: Date.now() + 120_000,
});
const blocked = { message: 'META_CHANNEL_NOT_CONFIGURED', status: 503 };

function observeGraph() {
  const requests: { url: string; auth: string | null }[] = [];
  vi.stubGlobal('fetch', async (url: URL, options: RequestInit) => {
    requests.push({ url: String(url), auth: new Headers(options.headers).get('authorization') });
    return Response.json({ messages: [{ id: 'test-message' }] });
  });
  return requests;
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Meta partner transport', () => {
  it('keeps template administration in VERIFY with no access to sending or partner secrets', async () => {
    const env = {...config, META_PARTNER_MODE:'VERIFY'};
    const access = vi.fn(ready);
    const templates = await createMetaTemplateResolver(env, access)(channel);
    expect(access).toHaveBeenCalledWith(channel);
    expect(Object.keys(templates).sort()).toEqual(['createTextTemplate','findTemplateByName','listTemplates']);
    expect('sendText' in templates).toBe(false);
    await expect(createMetaClientResolver(env, access, proof)(channel)).rejects.toMatchObject(blocked);
    expect(access).toHaveBeenCalledOnce();
  });

  it('propagates only a classified temporary preflight failure before any send', async () => {
    const check = async () => {throw new PartnerCheckUnavailable()};
    await expect(createMetaClientResolver(config,ready,check)(channel)).rejects.toBeInstanceOf(PartnerCheckUnavailable);
  });
  it('keeps VERIFY without transport on the existing client and blocks LIVE without a service token', async () => {
    const existing = { META_PARTNER_MODE: 'VERIFY', META_PARTNER_SCOPE: scope };
    const check = vi.fn(proof);
    await createMetaClientResolver(existing, ready, check)(channel);
    expect(check).not.toHaveBeenCalled();
    await expect(createMetaClientResolver({ ...existing, META_PARTNER_MODE: 'LIVE' }, ready, check)(channel))
      .rejects.toMatchObject(blocked);
  });

  it('rejects unscoped startup without disclosing credentials', () => {
    expect(() => createMetaClientResolver({ META_PARTNER_TRANSPORT_TOKEN: token }, ready, proof))
      .toThrow(/^INVALID_META_PARTNER_TRANSPORT_CONFIGURATION$/);
  });

  it('supports a worker without webhook secrets and checks the proof again if its graph version changes', async () => {
    const requests = observeGraph();
    const worker = { META_PARTNER_MODE: 'LIVE', META_PARTNER_SCOPE: scope, META_PARTNER_TRANSPORT_SCOPE: scope, META_PARTNER_TRANSPORT_TOKEN: token,
      META_PARTNER_TRANSPORT_APP_ID: '44111' };
    const check = vi.fn(proof);
    const dynamic = vi.fn(ready).mockResolvedValueOnce({ ...credential, graphVersion: 'v26.0' });
    const resolve = createMetaClientResolver(worker, dynamic, check);
    await (await resolve(channel)).sendText('15550000001', 'synthetic');
    await resolve(channel);
    expect(check).toHaveBeenCalledTimes(2);
    expect(requests).toEqual([{ url: 'https://graph.facebook.com/v26.0/33222/messages', auth: 'Bearer ' + token }]);
  });

  it('uses only the partner credential at the exact signed destination, including worker claims without transport', async () => {
    const requests = observeGraph();
    const check = vi.fn(async (input: MetaPartnerTransportInput) => {
      expect(input).toEqual({
        appId: '44111', organizationId, channelId, integrationId, inboxId: '91',
        destinationRevision: '3', wabaId: '22111', phoneNumberId: '33222', accountId: '7',
        graphVersion: 'v25.0', accessToken: token,
      });
      return proof();
    });
    const { transport: _, ...claim } = channel;
    const client = await createMetaClientResolver(config, ready, check)(claim);
    expect(JSON.stringify(client)).not.toContain(token);
    await client.sendText('15550000001', 'synthetic');
    expect(requests).toEqual([{ url: 'https://graph.facebook.com/v25.0/33222/messages', auth: 'Bearer ' + token }]);
    expect(check).toHaveBeenCalledOnce();
  });

  it('preserves channels sharing a WABA and never calls the verifier for other tenants or numbers', async () => {
    const requests = observeGraph();
    const check = vi.fn(proof);
    const resolve = createMetaClientResolver({
      ...config, META_PARTNER_TRANSPORT_TOKEN: '',
      META_CREDENTIALS_JSON: JSON.stringify({ legacy: { ...credential, organizationIds: [otherId] } }),
    }, ready, check);
    const other = { ...channel, id: otherId, phoneNumberId: '33333' };
    await (await resolve(other)).sendText('15550000001', 'synthetic');
    await (await resolve({ ...other, organizationId: otherId, credentialReference: 'legacy' })).sendText('15550000001', 'synthetic');
    expect(requests.map(r => r.auth)).toEqual(['Bearer synthetic-regular-token', 'Bearer synthetic-regular-token']);
    expect(check).not.toHaveBeenCalled();
    await expect(resolve(channel)).rejects.toMatchObject(blocked);
  });

  it.each([
    { META_PARTNER_TRANSPORT_TOKEN: '' }, { META_PARTNER_TRANSPORT_TOKEN: 'secret\r\n' },
    { META_PARTNER_TRANSPORT_TOKEN: credential.accessToken },
    { META_PARTNER_TRANSPORT_APP_ID: '' }, { META_PARTNER_TRANSPORT_APP_ID: '55111' },
    { META_PARTNER_TRANSPORT_SCOPE: '' }, { META_PARTNER_TRANSPORT_SCOPE: 'invalid' },
    { META_PARTNER_TRANSPORT_SCOPE: scope.replace('/91/', '/92/') },
    { META_PARTNER_MODE: 'VERIFY' }, { META_PARTNER_MODE: '', META_PARTNER_SCOPE: '' },
    { META_OBSERVER_GUARD: scope.slice(0,-2) },
    { META_STANDBY_TARGET: scope.slice(0,-2) }, { META_HANDOVER_TARGET: scope.slice(0,-2) },
  ])('never falls back to the main app for invalid or conflicting transport %#', async patch => {
    await expect(createMetaClientResolver({ ...config, ...patch }, ready, proof)(channel)).rejects.toMatchObject(blocked);
  });

  it.each([
    { id: otherId }, { organizationId: otherId }, { phoneNumberId: '44222' }, { wabaId: '44112' },
    { credentialReference: 'legacy' }, { credentialReference: 'meta-db:bad' },
  ])('blocks cross-channel, tenant, WABA and registry substitution %#', async patch => {
    const resolve = createMetaClientResolver({ ...config,
      META_CREDENTIALS_JSON: JSON.stringify({ legacy: { ...credential, organizationIds: [organizationId] } }),
    }, ready, proof);
    await expect(resolve({ ...channel, ...patch })).rejects.toMatchObject(blocked);
  });

  it('requires independent verification and a fresh database authorization before every use', async () => {
    await expect(createMetaClientResolver(config, ready)(channel)).rejects.toMatchObject(blocked);
    await expect(createMetaClientResolver(config, undefined, proof)(channel)).rejects.toMatchObject(blocked);
    const dynamic = vi.fn(ready).mockResolvedValueOnce(credential).mockRejectedValueOnce(Error(token));
    const resolve = createMetaClientResolver(config, dynamic, proof);
    await resolve(channel);
    await expect(resolve(channel)).rejects.toMatchObject(blocked);
  });

  it.each([
    { appId: '55111' }, { phoneNumberId: '55123' }, { wabaId: '55111' },
    { messaging: false }, { responsible: false }, { expiresAtMs: 0 }, { expiresAtMs: Infinity },
  ])('rejects a conflicting or expired proof %#', async patch => {
    const resolve = createMetaClientResolver(config, ready, async () => ({ ...await proof(), ...patch }));
    await expect(resolve(channel)).rejects.toMatchObject(blocked);
  });

  it('redacts verifier errors, retries only on a new resolution and never sends before verification', async () => {
    const requests = observeGraph();
    const check = vi.fn(proof).mockRejectedValueOnce(new Error(token));
    const resolve = createMetaClientResolver(config, ready, check);
    const failure = await resolve(channel).catch((error: unknown) => error);
    expect(failure).toMatchObject(blocked);
    expect(JSON.stringify(Object.getOwnPropertyDescriptors(failure))).not.toContain(token);
    await resolve(channel);
    expect(check).toHaveBeenCalledTimes(2);
    expect(requests).toHaveLength(0);
  });

  it('never combines a partner token with another phone if the caller changes the channel during verification', async () => {
    const requests = observeGraph();
    const mutable = { ...channel };
    const client = await createMetaClientResolver(config, ready, async () => {
      mutable.phoneNumberId = '44444';
      return proof();
    })(mutable);
    await client.sendText('15550000001', 'synthetic');
    expect(requests[0]?.url).toBe('https://graph.facebook.com/v25.0/33222/messages');
  });

  it('coalesces verification by resolver and caps successful proofs at one minute or their earlier expiry', async () => {
    vi.useFakeTimers();
    const dynamic = vi.fn(ready);
    const check = vi.fn(proof).mockResolvedValueOnce({ ...await proof(), expiresAtMs: Date.now() + 1000 });
    const resolve = createMetaClientResolver(config, dynamic, check);
    await Promise.all([resolve(channel), resolve(channel)]);
    await resolve(channel);
    expect(check).toHaveBeenCalledOnce();
    expect(dynamic).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1000);
    await Promise.all([resolve(channel), resolve(channel)]);
    expect(check).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    await resolve(channel);
    expect(check).toHaveBeenCalledTimes(3);
    await createMetaClientResolver(config, ready, check)(channel);
    expect(check).toHaveBeenCalledTimes(4);
  });
});
