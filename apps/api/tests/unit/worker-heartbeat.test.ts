import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createWorkerHeartbeat } from '../../src/commands/worker-heartbeat.js';
import { withOrganizationTransaction } from '../../src/db/tenant-transaction.js';
import { recordAutomationHeartbeat } from '../../src/modules/automations/availability.js';
import { recordHeartbeat } from '../../src/modules/observability/service.js';

describe('committed worker heartbeat cadence', () => {
  it('records first observations, status transitions and restarts immediately for each tenant', async () => {
    let now = 0;
    const write = vi.fn(async (_org: string, _enabled: boolean) => {});
    const beat = createWorkerHeartbeat(write, () => now);
    await beat('a', true);
    await beat('b', false);
    now = 4999;
    await beat('a', true);
    await beat('b', false);
    expect(write).toHaveBeenCalledTimes(2);
    now = 5000;
    await beat('a', true);
    await beat('a', false);
    await beat('a', false);
    await beat('a', true);
    await createWorkerHeartbeat(write, () => now)('a', true);
    expect(write.mock.calls).toEqual([
      ['a', true], ['b', false], ['a', true], ['a', false], ['a', true], ['a', true],
    ]);
  });

  it('does not conceal a failed first commit or reuse stale status after an uncertain commit', async () => {
    const write = vi.fn(async (_org: string, _enabled: boolean) => {});
    const beat = createWorkerHeartbeat(write, () => 0);
    write.mockRejectedValueOnce(new Error('commit failed'));
    await expect(beat('a', true)).rejects.toThrow('commit failed');
    await beat('a', true);
    write.mockRejectedValueOnce(new Error('connection lost'));
    await expect(beat('a', false)).rejects.toThrow('connection lost');
    await beat('a', true);
    expect(write).toHaveBeenCalledTimes(4);
  });

  it('counts transaction time against freshness and refreshes on a backwards clock', async () => {
    let now = 0;
    const write = vi.fn(async () => { now = 8000; });
    const beat = createWorkerHeartbeat(write, () => now);
    await beat('a', true);
    await beat('a', true);
    now = 100;
    await beat('a', true);
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('evicts old tenants at the memory limit without suppressing their return', async () => {
    let writes = 0;
    const beat = createWorkerHeartbeat(async () => { writes++; }, () => 0);
    for (let i = 0; i < 4097; i++) await beat(String(i), true);
    await beat('4096', true);
    await beat('0', true);
    expect(writes).toBe(4098);
  });

  it('skips entire transactions for stable states and keeps all 60 one-second work turns', async () => {
    let now = 0, turns = 0, queries = 0, writes = 0, commits = 0, releases = 0;
    const client = {
      async query(sql: string) {
        queries++;
        if (sql.includes('record_operational_heartbeat')) writes++;
        if (sql === 'COMMIT') commits++;
        return { rows: [{ currentUser: 'jrc_app', sessionUser: 'jrc_app' }] };
      },
      release() { releases++; },
    };
    const pool = { connect: async () => client } as unknown as Pool;
    const components = ['MESSAGING_WORKER', 'AUTOMATION_WORKER', 'AUTOMATION_IO_WORKER', 'SCHEDULER'] as const;
    const workers = components.map(component => createWorkerHeartbeat(
      (org, enabled) => withOrganizationTransaction(pool, org, tx => component === 'MESSAGING_WORKER'
        ? recordHeartbeat(tx, org, component, 'instance')
        : recordAutomationHeartbeat(tx, org, component, 'instance', enabled)),
      () => now,
    ));

    for (now = 0; now < 60000; now += 1000) {
      for (const beat of workers) {
        for (const org of ['a', 'b', 'c']) {
          await beat(org, true);
          turns++;
        }
      }
    }
    expect({ turns, writes, commits, releases, queries }).toEqual({
      turns: 720, writes: 144, commits: 144, releases: 144, queries: 720,
    });
  });
});
