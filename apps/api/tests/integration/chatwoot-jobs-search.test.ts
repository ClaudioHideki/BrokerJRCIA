import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createChatwootService } from '../../src/modules/integrations/chatwoot-service.js';
import { attendanceDatabase, seedAttendanceTenant } from './helpers/attendance.js';

let db: Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async () => { db = await attendanceDatabase(); });
afterAll(async () => { await db?.dispose(); });

it('finds jobs older than the recent list by job or message UUID only within the selected tenant', async () => {
  const tenant = await seedAttendanceTenant(db.database);
  const another = await seedAttendanceTenant(db.database);
  const jobId = randomUUID(), messageId = randomUUID();
  await db.database.pool.query(`
    INSERT INTO messaging_messages (id, organization_id, channel_id, conversation_id, direction, source, content, state)
    VALUES ($1,$2,$3,$4,'OUTGOING','OPERATOR','{"type":"TEXT","text":"Synthetic reply"}','ACCEPTED')
  `, [messageId, tenant.org, tenant.channel, tenant.conversation]);
  await db.database.pool.query(`
    INSERT INTO integration_jobs (id, organization_id, integration_id, kind, dedupe_key, message_id, status, created_at)
    VALUES ($1,$2,$3,'CHATWOOT_REPLY','synthetic-old-job',$4,'SUCCEEDED',now()-interval '1 month')
  `, [jobId, tenant.org, tenant.integration, messageId]);
  await db.database.pool.query(`
    INSERT INTO integration_jobs (organization_id, integration_id, kind, dedupe_key, status)
    SELECT $1,$2,'CHATWOOT_REPLY','synthetic-recent-job-'||n,'SUCCEEDED' FROM generate_series(1,101) n
  `, [tenant.org, tenant.integration]);
  const service = createChatwootService({
    baseUrl: 'https://conversas.test', publicOrigin: 'https://broker.test',
    encryptionKey: Buffer.alloc(32, 7).toString('base64'), transact: db.transact,
    resolveIntegration: async () => undefined,
    fetch: async () => { throw new Error('Searching the queue must not contact the destination'); },
  });

  expect((await service.jobs(tenant.org)).data).toHaveLength(100);
  expect((await service.jobs(tenant.org)).data.map(job => job.id)).not.toContain(jobId);
  expect((await service.jobs(tenant.org, jobId)).data).toMatchObject([{ id: jobId, messageId }]);
  const messageJobs = (await service.jobs(tenant.org, messageId)).data;
  expect(messageJobs).toContainEqual(expect.objectContaining({ id: jobId, messageId }));
  expect(messageJobs.every(job => job.messageId === messageId)).toBe(true);
  expect((await service.jobs(another.org, jobId)).data).toEqual([]);
  expect((await service.jobs(another.org, messageId)).data).toEqual([]);
});
