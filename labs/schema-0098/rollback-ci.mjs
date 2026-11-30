import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { upgrade0098 } from '../../apps/api/dist/db/upgrade-0098.js';
import { runMigrations } from '../../legacy/apps/api/dist/db/migrate.js';
import { RUNTIME_SCHEMA_BASELINE } from '../../legacy/apps/api/dist/db/runtime-schema.js';
import { startServer } from '../../legacy/apps/api/dist/server.js';
import { runMessagingWorker } from '../../legacy/apps/api/dist/commands/messaging-worker.js';
import { withOrganizationTransaction } from '../../legacy/apps/api/dist/db/tenant-transaction.js';
import { runInAdminTransaction } from '../../legacy/apps/api/dist/modules/organizations/repository.js';
import { createPostgresMessagingRepository } from '../../legacy/apps/api/dist/modules/messaging/repository.js';
import { ensureQrChannel, createQrMessagingService } from '../../legacy/apps/api/dist/modules/messaging/qr-service.js';
import { createMessagingWorker } from '../../legacy/apps/api/dist/modules/messaging/worker.js';

// Fixed loopback-only service accounts and database in a fresh GitHub Actions job.
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(RUNTIME_SCHEMA_BASELINE, '0096_chatwoot_live_claim_streak');
const database = 'lab_schema_0098';
const urlFor = role => `postgresql://${role}@127.0.0.1:5432/${database}`;
const org = randomUUID();
const target = { connectionString: urlFor('lab_ci'), database, organizationId: org };
const admin = new Pool({ connectionString: target.connectionString });
const pool = new Pool({ connectionString: urlFor('jrc_app') });
const transact = (id, operation) => withOrganizationTransaction(pool, id, operation);
const fixtureEnvironment = {
  NODE_ENV: 'development', PORT: '3117', REDIS_URL: 'redis://127.0.0.1:6379',
  DATABASE_URL: urlFor('jrc_app'), AUTH_DATABASE_URL: urlFor('jrc_auth'),
  EVOLUTION_BASE_URL: 'http://127.0.0.1:1', CONSOLE_ALLOWED_ORIGINS: 'http://127.0.0.1',
  MESSAGING_WORKER_MODE: 'allowlist', MESSAGING_WORKER_ORGANIZATIONS: org,
};
for (const key of ['EVOLUTION_API_KEY', 'JWT_SECRET', 'REFRESH_TOKEN_HASH_SECRET', 'API_KEY_HMAC_SECRET',
  'IP_RATE_LIMIT_HMAC_SECRET', 'IDENTITY_RATE_LIMIT_HMAC_SECRET', 'CHALLENGE_ENCRYPTION_KEY', 'BROWSER_CSRF_SECRET']) {
  fixtureEnvironment[key] = randomBytes(32).toString('hex');
}

async function createFixtureOrganization(id, slug) {
  await runInAdminTransaction(admin, async tx => {
    // The membership trigger reads limits initialized by the preceding tenant statement.
    await tx.query("INSERT INTO organizations(id,name,slug) VALUES($1,'Fixture',$2)", [id,slug]);
    const owner = await tx.query("INSERT INTO users(email,password_hash) VALUES($1,'synthetic-only') RETURNING id", [id+'@example.test']);
    await tx.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'OWNER')", [id,owner.rows[0].id]);
  });
}

async function prepareUpgrade() {
  await runMigrations(target.connectionString);
  await createFixtureOrganization(org, 'schema-compat');
  const check = await upgrade0098(target, { apply: false });
  assert.equal(check.state, 'PENDING');
  const apply = { apply: true, approved: check.hashes };
  await assert.rejects(upgrade0098({ ...target, database: 'wrong' }, apply), /UPGRADE_DATABASE_MISMATCH/);
  await assert.rejects(upgrade0098({...target, organizationId: randomUUID()}, apply), /UPGRADE_ORGANIZATION_MISMATCH/);
  const writer = await admin.connect();
  try {
    // A conflict on the second migration must roll back the first migration and both journal entries.
    await writer.query('BEGIN; LOCK TABLE public.whatsapp_group_catalogs IN ROW EXCLUSIVE MODE');
    await assert.rejects(upgrade0098(target, apply), { code: '55P03' });
    const before = await admin.query("SELECT count(*)::int AS count,to_regclass('public.qr_dispatch_evidence')::text AS evidence FROM drizzle.__drizzle_migrations");
    assert.deepEqual(before.rows[0], { count: 96, evidence: null });
  } finally {
    await writer.query('ROLLBACK');
    writer.release();
  }
  assert.equal((await upgrade0098(target, apply)).state, 'CURRENT');
  assert.equal((await upgrade0098(target, apply)).state, 'CURRENT');
  assert.equal((await admin.query('SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations')).rows[0].count, 98);
}

async function seedConversation(instanceKey) {
  const channel = await transact(org, async tx => {
    await tx.query("INSERT INTO provider_accounts(organization_id,provider,name) VALUES($1,'BAILEYS','fixture') ON CONFLICT (organization_id,provider) DO NOTHING", [org]);
    const provider = (await tx.query("SELECT id FROM provider_accounts WHERE organization_id=$1 AND provider='BAILEYS'", [org])).rows[0].id;
    const instance = (await tx.query("INSERT INTO instances(organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,$3,$3,'CONNECTED') RETURNING id", [org,provider,instanceKey])).rows[0].id;
    return ensureQrChannel(tx,org,instance);
  });
  const key = randomBytes(32).toString('hex');
  const qr = createQrMessagingService({
    baseUrl: fixtureEnvironment.EVOLUTION_BASE_URL, apiKey: key, signingKey:key, webhookOrigin:'http://127.0.0.1',
    transact, resolveChannel: async id => {
      const row = (await pool.query('SELECT * FROM resolve_qr_channel($1)', [id])).rows[0];
      return row ? {organizationId: row.organization_id, instanceId: row.instance_id} : undefined;
    },
  });
  const auth = 'Bearer ' + createHmac('sha256',key).update(['qr-webhook',org,channel.id].join('\0')).digest('base64url');
  const event = { event:'messages.upsert', instance:instanceKey, data:{key:{id:instanceKey+'-in',remoteJid:'15550000001@s.whatsapp.net',fromMe:false},
    messageTimestamp: Math.floor(Date.now()/1000), message:{conversation:'synthetic inbound'}} };
  await qr.ingest(channel.id,auth,event);
  await qr.ingest(channel.id,auth,event);
  const incoming = await transact(org, tx => tx.query("SELECT conversation_id FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND direction='INCOMING'", [org, channel.id]));
  assert.equal(incoming.rowCount, 1);
  return { channelId: channel.id, conversationId: incoming.rows[0].conversation_id };
}

async function legacyTraffic() {
  const { channelId, conversationId } = await seedConversation('schema-compat-synthetic');
  const repository = createPostgresMessagingRepository();
  await transact(org, tx => repository.enqueueOutgoing(tx, {id:randomUUID(),organizationId:org,channelId,
    conversationId,source:'OPERATOR',content:{type:'TEXT',text:'synthetic reply'},
    idempotencyKey:'ci-0098-out',bodyHash:'ci-0098-out-hash',policy:{requireOptIn:false}}));
  let calls = 0;
  const unexpected = async () => { throw new Error('unexpected transport'); };
  const worker = createMessagingWorker({repository,transact,resolveMetaClient:unexpected,resolveTypebotClient:unexpected,
    resolveQrClient:async () => ({sendTemplate:unexpected,listTemplates:unexpected,sendText:async (_recipient, text) => {
      assert.equal(text, 'synthetic reply');
      calls++;
      return { upstreamMessageId:'ci-0098-out' };
    }})});
  await worker.runOnce(org);
  await worker.runOnce(org);
  assert.equal(calls, 1);
  const outgoing = await transact(org, tx => tx.query("SELECT state,upstream_message_id FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND direction='OUTGOING'", [org, channelId]));
  assert.deepEqual(outgoing.rows, [{ state:'SENT',upstream_message_id:'ci-0098-out' }]);
}

async function crashThenRollback() {
  const { channelId, conversationId } = await seedConversation('schema-crash-synthetic');
  const repository = createPostgresMessagingRepository();
  const messageId = randomUUID();
  const content = 'Synthetic interrupted reply';
  await transact(org, tx => repository.enqueueOutgoing(tx, { id: messageId, organizationId: org, channelId, conversationId,
    source: 'OPERATOR', content: { type: 'TEXT', text: content }, idempotencyKey: messageId,
    bodyHash: 'synthetic-crash-rollback', policy: { requireOptIn: false } }));
  const accepted = [];
  const provider = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (request.method !== 'POST' || request.url !== '/message/sendText/schema-crash-synthetic') {
      response.writeHead(404).end();
      return;
    }
    accepted.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    provider.emit('accepted');
    // The provider retains the accepted body. Its ACK never reaches the first worker.
    if (accepted.length > 1) response.writeHead(200).end(JSON.stringify({ key: { id: 'duplicate' } }));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const port = String(provider.address().port);
  const received = once(provider, 'accepted', { signal: AbortSignal.timeout(30_000) });
  const workerFile = fileURLToPath(new URL('./crash-worker-ci.mjs', import.meta.url));
  const child = spawn(process.execPath, [workerFile, org, port], { stdio: 'inherit', env: { GITHUB_ACTIONS: 'true' } });
  const stopped = once(child, 'exit');
  const attempt = async () => (await transact(org, tx => tx.query(
    'SELECT state, physical_dispatch IS NOT NULL AS traced, physical_response_key FROM qr_traced_dispatch_attempts WHERE organization_id=$1 AND message_id=$2',
    [org, messageId]))).rows;
  try {
    await Promise.race([received, stopped.then(([code, signal]) => { throw new Error('Candidate exited before provider acceptance: ' + (signal || code)); })]);
    assert.equal(child.kill('SIGKILL'), true);
    assert.deepEqual(await stopped, [null, 'SIGKILL']);
    assert.deepEqual(await attempt(), [{ state: 'DISPATCHED', traced: true, physical_response_key: null }]);

    // Exercise the actual legacy repository and worker over the stranded candidate lease.
    const legacyClient = new (await import('../../legacy/packages/providers/dist/evolution/messaging.js')).EvolutionMessagingClient({
      baseUrl: 'http://127.0.0.1:' + port, apiKey: 'synthetic-schema-compatibility', instanceKey: 'schema-crash-synthetic',
    });
    const unexpected = async () => { throw new Error('unexpected transport'); };
    const worker = createMessagingWorker({ repository, transact, resolveMetaClient: unexpected, resolveTypebotClient: unexpected,
      resolveQrClient: async () => legacyClient });
    await worker.runOnce(org);
    assert.deepEqual(await attempt(), [{ state: 'DISPATCHED', traced: true, physical_response_key: null }]);
    await admin.query("UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2", [org,messageId]);
    await admin.query("UPDATE messaging_outbox SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2", [org,messageId]);
    await worker.runOnce(org);
    await worker.runOnce(org);
    assert.deepEqual(await attempt(), [{ state: 'UNKNOWN', traced: true, physical_response_key: null }]);
    const original = await admin.query('SELECT state,upstream_message_id FROM messaging_messages WHERE organization_id=$1 AND id=$2', [org,messageId]);
    assert.deepEqual(original.rows, [{ state: 'UNKNOWN', upstream_message_id: null }]);
    assert.equal((await admin.query('SELECT 1 FROM messaging_outbox WHERE organization_id=$1 AND message_id=$2', [org,messageId])).rowCount, 0);
    assert.deepEqual(accepted, [{ number: '15550000001', text: content, linkPreview: false }]);
    console.log('Candidate -> legacy rollback: SIGKILL after HTTP acceptance; POST=1, attempts=1, trace=1, pending outbox=0, result=UNKNOWN.');
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await stopped; }
    provider.closeAllConnections();
    await new Promise(resolve => provider.close(resolve));
  }
}

let server;
try {
  await prepareUpgrade();
  await crashThenRollback();
  server = await startServer(fixtureEnvironment);
  assert.equal((await fetch('http://127.0.0.1:3117/ready')).status, 200);
  await runMessagingWorker(fixtureEnvironment);
  assert.equal((await admin.query("SELECT count(*)::int AS count FROM operational_heartbeats WHERE organization_id=$1 AND component='MESSAGING_WORKER'", [org])).rows[0].count, 1);
  await legacyTraffic();
  await createFixtureOrganization(randomUUID(), 'schema-compat-b');
  await assert.rejects(upgrade0098(target, { apply:false }), /UPGRADE_ORGANIZATION_MISMATCH/);
  console.log('0098 rollback compatibility: legacy readiness 200, worker heartbeat, one inbound and one synthetic outbound.');
} finally {
  if (server) await server.close();
  await pool.end();
  await admin.end();
}
