import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { loadWorkerConfig } from '../apps/api/src/commands/messaging-worker.js';

const source = readFileSync(new URL('../infra/dokploy/compose.yaml', import.meta.url), 'utf8');
const { services } = parse(source, { merge: true, uniqueKeys: true });
const general = services.worker;
const live = services['live-mirror-worker'];
const individual = services['individual-mirror-worker'];
const apiImage = '${JRC_API_IMAGE:?required}';
const compatibleImage = '${BRANEF_WORKERS_IMAGE:-${JRC_API_IMAGE:?required}}';

describe('shared backend and isolated mirror profiles', () => {
  it('uses the shared image by default and retains the previous scoped override', () => {
    for (const name of ['api', 'automation-io-worker', 'automation-sandbox', 'scheduler-worker',
      'history-import-worker', 'partner-events-worker', 'lifecycle-worker']) {
      expect(services[name].image, name).toBe(apiImage);
    }
    expect(live.extends).toEqual({ service: 'worker' });
    expect(live.image).toBeUndefined();
    for (const name of ['worker', 'automation-worker', 'individual-mirror-worker']) {
      expect(services[name]?.image, name).toBe(compatibleImage);
    }
    expect(services.web.image).toBe('${JRC_WEB_IMAGE:?required}');
    expect(services.migrate.profiles).toEqual(['maintenance']);
    expect(services['partner-events-worker'].profiles).toEqual(['partner-api']);
    expect(live.profiles).toEqual(['live-mirror-canary']);
    expect(individual.profiles).toEqual(['individual-mirror-canary']);
  });

  it('limits the individual receiver to one app pool and an explicit set of settings', () => {
    expect(individual).toMatchObject({
      mem_limit: '384m', cpus: 0.5, read_only: true, cap_drop: ['ALL'],
      security_opt: ['no-new-privileges:true'], networks: ['backend', 'egress'],
      healthcheck: general.healthcheck, tmpfs: general.tmpfs, entrypoint: general.entrypoint,
      depends_on: general.depends_on, restart: general.restart,
    });
    for (const key of ['extends', 'env_file', 'ports', 'volumes']) expect(individual).not.toHaveProperty(key);
    const shared = ['NODE_ENV', 'DATABASE_URL', 'PUBLIC_ORIGIN', 'CHATWOOT_BASE_URL',
      'CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED', 'INTEGRATION_ENCRYPTION_KEY',
      'CHATWOOT_FIRST_CONTACT_INTEGRATIONS', 'MEDIA_STORAGE_BYTES_PER_ORGANIZATION',
      'CHATWOOT_DIRECT_SOURCE_GUARD_INTEGRATIONS', 'CHATWOOT_DIRECT_TRANSPORT_REVIEW_INTEGRATIONS',
      'WORKER_HEARTBEAT_FILE'];
    expect(individual.environment).toEqual({
      ...Object.fromEntries(shared.map(key => [key, general.environment[key]])),
      MESSAGING_WORKER_MODE: 'allowlist', MESSAGING_WORKER_LANE: 'individual-mirrors',
      MESSAGING_WORKER_ORGANIZATIONS: '${INDIVIDUAL_MIRROR_ORGANIZATION_ID:-}',
      MESSAGING_WORKER_MIRROR_TARGETS_JSON: '${INDIVIDUAL_MIRROR_TARGETS_JSON:-}',
      MESSAGING_WORKER_DB_POOL_MAX: '2',
    });
    expect(live.environment.MESSAGING_WORKER_DB_POOL_MAX).toBe('2');
    expect(live.environment.MESSAGING_WORKER_LANE).toBe('live-mirrors');
    for (const name of ['CHATWOOT_DIRECT_SOURCE_GUARD_INTEGRATIONS','CHATWOOT_DIRECT_TRANSPORT_REVIEW_INTEGRATIONS']) {
      for (const service of [services.api, general, individual]) expect(service.environment[name]).toBe('${' + name + ':-}');
      expect(services['automation-worker'].environment).not.toHaveProperty(name);
    }
  });

  it('rejects missing, duplicate and cross-tenant targets in the actual worker reader', () => {
    const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
    const company = id(1);
    const target = n => ({ organizationId: company, integrationId: id(n+10), channelId: id(n+20),
      instanceId: id(n+30), origin: 'https://test.invalid', accountId: 1, inboxId: n,
      destinationRevision: 1, credentialRevision: 1 });
    const read = (targets, org = company) => loadWorkerConfig({
      ...individual.environment, DATABASE_URL: 'postgresql://jrc_app@test.invalid/fixture',
      MESSAGING_WORKER_ORGANIZATIONS: org, MESSAGING_WORKER_MIRROR_TARGETS_JSON: JSON.stringify(targets),
    });
    const targets = [target(1), target(2)];
    expect(read(targets)).toMatchObject({lane: 'individual-mirrors', mirrorTargets: targets, shards: 1, shard: 0});
    for (const invalid of [[], [target(1),target(1)], [target(1),{ ...target(2), organizationId: id(2) }]]) {
      expect(() => read(invalid)).toThrow();
    }
    expect(() => read(targets, '')).toThrow();
    expect(() => read(targets, id(2))).toThrow();
  });
});
