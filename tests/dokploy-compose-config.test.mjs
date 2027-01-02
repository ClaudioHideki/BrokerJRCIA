import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const composeFile = join(root, 'infra', 'dokploy', 'compose.yaml');
const composeSource = readFileSync(composeFile, 'utf8');
const isolatedDockerConfig = join(root, 'node_modules', '.cache', 'compose-test-docker');
mkdirSync(isolatedDockerConfig, { recursive: true });

function renderCompose(overrides = {}, extraFiles = []) {
  const requiredNames = [...composeSource.matchAll(/\$\{([A-Z0-9_]+):\?[^}]*\}/g)].map((match) => match[1]);
  const synthetic = Object.fromEntries(requiredNames.map((name) => [name, 'synthetic-test-value']));
  Object.assign(synthetic, {
    JRC_API_IMAGE: 'example.invalid/jrc-api:test',
    JRC_WEB_IMAGE: 'example.invalid/jrc-web:test',
    EVOLUTION_ENGINE_IMAGE: 'example.invalid/evolution:test',
    META_CREDENTIALS_JSON: '{}',
    META_ASSET_BINDINGS_JSON: '{}',
    TYPEBOT_ORIGINS_JSON: '{}',
    PUBLIC_ORIGIN: 'https://jrc-broker.jrcws.cloud',
    CHATWOOT_BASE_URL: '',
    CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED: 'true',
    ...overrides,
  });

  const result = spawnSync('docker', ['compose', '--file', composeFile, ...extraFiles.flatMap(file=>['--file',file]), 'config', '--format', 'json'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      USERPROFILE: process.env.USERPROFILE,
      APPDATA: process.env.APPDATA,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      ProgramFiles: process.env.ProgramFiles,
      DOCKER_CONFIG: isolatedDockerConfig,
      ...synthetic,
    },
  });

  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

describe('Dokploy Compose interpolation', () => {
  it('keeps partner transport and webhook secrets off both dedicated mirrors with every profile enabled', () => {
    const transport = {
      META_PARTNER_MODE: 'VERIFY',
      META_PARTNER_SCOPE: 'synthetic-inbound',
      META_PARTNER_TRANSPORT_SCOPE: 'synthetic-outbound',
      META_PARTNER_TRANSPORT_APP_ID: '123456',
      META_PARTNER_TRANSPORT_TOKEN: 'synthetic-service-only',
    };
    const webhook = {
      META_PARTNER_APP_SECRET: 'synthetic-partner-secret',
      META_PARTNER_VERIFY_TOKEN: 'synthetic-challenge',
    };
    const { services } = renderCompose({
      COMPOSE_PROFILES: '*', META_OBSERVER_GUARD: 'synthetic-guard', ...transport, ...webhook,
    });
    expect(services).toHaveProperty('live-mirror-worker');
    expect(services).toHaveProperty('individual-mirror-worker');
    expect(services['live-mirror-worker'].environment.META_OBSERVER_GUARD).toBe('synthetic-guard');
    expect(Object.keys(services).filter(name =>
      services[name].environment?.META_PARTNER_TRANSPORT_TOKEN
    ).sort()).toEqual(['api', 'worker']);
    for (const [name, service] of Object.entries(services)) {
      const env = service.environment ?? {};
      for (const [key, value] of Object.entries(transport)) {
        if (name === 'api' || name === 'worker') expect(env[key], name + '/' + key).toBe(value);
        else expect(env[key] || '', name + '/' + key).toBe('');
      }
      for (const [key, value] of Object.entries(webhook)) {
        if (name === 'api') expect(env[key], name + '/' + key).toBe(value);
        else expect(env[key] || '', name + '/' + key).toBe('');
      }
    }
  });

  it('keeps the observer guard independent of the temporary collection window', () => {
    const scope='test-org/test-channel/test-integration/62/2/test-waba/test-number';
    const services=renderCompose({META_OBSERVER_GUARD:scope}).services;
    for(const name of ['api','worker']){
      expect(services[name].environment.META_OBSERVER_GUARD).toBe(scope);
      expect(services[name].environment.META_STANDBY_TARGET).toBe('');
    }
    expect(services.web.environment.META_OBSERVER_GUARD).toBeUndefined();
  },60000);
  it('pins only the two BRANEF runtime workers and preserves the default API image', () => {
    const scope='test-org/test-channel/test-integration/3/13';
    const image='example.invalid/jrc-api:worker-test';
    const original=renderCompose().services;
    const selected=renderCompose({BRANEF_WORKERS_IMAGE:image,BRANEF_PERMANENT_REENTRY_SCOPE:scope}).services;
    for(const name of ['worker','automation-worker']){
      expect(original[name].image).toBe(original.api.image);
      expect(selected[name].image).toBe(image);
      expect(selected[name].environment.BRANEF_PERMANENT_REENTRY_SCOPE).toBe(scope);
    }
    for(const name of ['api','web','automation-io-worker','postgres','redis','evolution']){
      expect(selected[name]).toEqual(original[name]);
    }
  });
  it('keeps the real-time wake opt-in confined to the sending worker on a unified API release', () => {
    const image = 'example.invalid/combined:tested';
    const before = renderCompose().services;
    const after = renderCompose({JRC_API_IMAGE:image, BRANEF_REALTIME:'1'}).services;
    expect(before.worker.environment.BRANEF_REALTIME).toBe('0');
    for (const service of ['api','worker','automation-worker','automation-io-worker']) {
      expect(after[service].image).toBe(image);
      expect(after[service].environment.BRANEF_REALTIME).toBe(service==='worker'?'1':undefined);
    }
    expect(after.web.image).toBe(before.web.image);
  });
  it('limits the 0104 override to the reviewed API image', () => {
    const image = 'example.invalid/jrc-api@sha256:' + 'a'.repeat(64);
    const before = renderCompose();
    const after = renderCompose({JRC_REVIEWED_API_IMAGE:image}, [join(dirname(composeFile),'compose.api-0104.yaml')]);
    before.services.api.image = image;
    expect(after).toEqual(before);
  });
  it('forwards the catalog opt-in to API and worker with an empty default', () => {
    const key = 'EVOLUTION_GROUP_CATALOG_METADATA_ONLY_ORGANIZATION_ID';
    for (const selected of ['', 'b83b3e44-0424-4b73-b150-f678e2220521']) {
      const config = renderCompose(selected ? { [key]: selected } : {});
      for (const service of ['api', 'worker']) expect(config.services[service].environment[key]).toBe(selected);
      expect(config.services.evolution.environment).not.toHaveProperty(key);
    }
  });
  it('brands new linked devices as Broker JRC without replacing the compatible Chrome identity', () => {
    const config = renderCompose();
    expect(config.services.evolution.environment.CONFIG_SESSION_PHONE_CLIENT).toBe('Broker JRC');
    expect(config.services.evolution.environment.CONFIG_SESSION_PHONE_NAME).toBe('Chrome');
  });

  it('forwards explicitly configured device branding to the engine', () => {
    const config = renderCompose({ CONFIG_SESSION_PHONE_CLIENT: 'Broker Example', CONFIG_SESSION_PHONE_NAME: 'Chrome' });
    expect(config.services.evolution.environment.CONFIG_SESSION_PHONE_CLIENT).toBe('Broker Example');
    expect(config.services.evolution.environment.CONFIG_SESSION_PHONE_NAME).toBe('Chrome');
  });

  it('keeps guided setup disabled by default and forwards only the explicit tenant allowlist to the API', () => {
    expect(renderCompose().services.api.environment.GUIDED_SETUP_TENANTS).toBe('');
    const tenant = '11111111-1111-4111-8111-111111111111';
    expect(renderCompose({ GUIDED_SETUP_TENANTS: tenant }).services.api.environment.GUIDED_SETUP_TENANTS).toBe(tenant);
  });
  it('allows an external-only Chatwoot installation while keeping the existing broker host', () => {
    const config = renderCompose();
    const labels = config.services.web.labels;

    expect(config.services.api.environment.CHATWOOT_BASE_URL).toBe('');
    expect(config.services.worker.environment.CHATWOOT_BASE_URL).toBe('');
    expect(config.services.api.environment.CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED).toBe('true');
    expect(labels['traefik.http.routers.jrc-broker-broker-ophydn-57-web.rule']).toBe(
      'Host(`jrc-broker.jrcws.cloud`)',
    );
    expect(labels['traefik.http.routers.jrc-broker-broker-ophydn-57-websecure.rule']).toBe(
      'Host(`jrc-broker.jrcws.cloud`)',
    );
  });

  it('routes both HTTP and HTTPS through a commercial broker host', () => {
    const config = renderCompose({
      BROKER_HOST: 'broker.customer.example',
      PUBLIC_ORIGIN: 'https://broker.customer.example',
    });
    const labels = config.services.web.labels;

    expect(labels['traefik.http.routers.jrc-broker-broker-ophydn-57-web.rule']).toBe(
      'Host(`broker.customer.example`)',
    );
    expect(labels['traefik.http.routers.jrc-broker-broker-ophydn-57-websecure.rule']).toBe(
      'Host(`broker.customer.example`)',
    );
    expect(config.services.api.environment.PUBLIC_ORIGIN).toBe('https://broker.customer.example');
  });

  it('isolates project and Traefik identifiers for a second installation', () => {
    const config = renderCompose({
      BROKER_STACK_NAME: 'broker-customer-a',
      BROKER_ROUTE_ID: 'broker-customer-a',
      BROKER_HOST: 'broker.customer.example',
      PUBLIC_ORIGIN: 'https://broker.customer.example',
    });
    expect(config.name).toBe('broker-customer-a');
    expect(config.services.web.labels['traefik.http.routers.broker-customer-a-web.rule']).toBe(
      'Host(`broker.customer.example`)',
    );
    expect(config.services.web.labels['traefik.http.routers.broker-customer-a-websecure.rule']).toBe(
      'Host(`broker.customer.example`)',
    );
    expect(config.services.web.labels['traefik.http.routers.broker-customer-a-web.service']).toBe(
      'broker-customer-a-web',
    );
  });

  it('preserves a configured managed Chatwoot origin', () => {
    const config = renderCompose({
      CHATWOOT_BASE_URL: 'https://conversas.customer.example',
      CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED: 'false',
    });

    expect(config.services.api.environment.CHATWOOT_BASE_URL).toBe(
      'https://conversas.customer.example',
    );
    expect(config.services.worker.environment.CHATWOOT_BASE_URL).toBe(
      'https://conversas.customer.example',
    );
  });
});
