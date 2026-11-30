import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { withOrganizationTransaction } from '../../apps/api/dist/db/tenant-transaction.js';
import { createEvolutionFleetRuntime } from '../../apps/api/dist/modules/evolution-fleet/runtime.js';
import { createPostgresMessagingRepository } from '../../apps/api/dist/modules/messaging/repository.js';
import { createMessagingWorker } from '../../apps/api/dist/modules/messaging/worker.js';

// The parent terminates this disposable process after its HTTP body is accepted.
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const [organizationId, port] = process.argv.slice(2);
assert.match(organizationId, /^[0-9a-f-]{36}$/);
assert.match(port, /^[1-9][0-9]{0,4}$/);
const pool = new Pool({ connectionString: 'postgresql://jrc_app@127.0.0.1:5432/lab_schema_0098' });
const transact = (org, work) => withOrganizationTransaction(pool, org, work);
const fleet = createEvolutionFleetRuntime({
  EVOLUTION_BASE_URL: 'http://127.0.0.1:' + port,
  EVOLUTION_API_KEY: 'synthetic-schema-compatibility',
  QR_DISPATCH_TRACE_ORGANIZATIONS: organizationId,
}, transact);
const unexpected = async () => { throw new Error('unexpected transport'); };
try {
  const worker = createMessagingWorker({
    repository: createPostgresMessagingRepository(), transact,
    resolveMetaClient: unexpected, resolveTypebotClient: unexpected,
    resolveQrClient: (_channel, claim) => fleet.messaging(organizationId, 'schema-crash-synthetic', {
      kind: 'QR_DISPATCH', messageId: claim.message.id, leaseToken: claim.leaseToken,
    }),
  });
  await worker.runOnce(organizationId);
} finally {
  await pool.end();
}
