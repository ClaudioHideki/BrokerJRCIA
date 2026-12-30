import { performance } from 'node:perf_hooks';

const intervalMs = 5_000;
const maxOrganizations = 4_096;

/** One cache per worker invocation. The tenant scans visit organizations serially. */
export function createWorkerHeartbeat(
  commit: (organizationId: string, enabled: boolean) => Promise<void>,
  now: () => number = () => performance.now(),
) {
  const observed = new Map<string, { startedAt: number; enabled: boolean }>();
  return async (organizationId: string, enabled: boolean) => {
    const startedAt = now();
    const last = observed.get(organizationId);
    if (last && last.enabled === enabled && startedAt >= last.startedAt && startedAt - last.startedAt < intervalMs) {
      return;
    }

    // A lost COMMIT response leaves the old status uncertain. Retry on the next visit.
    observed.delete(organizationId);
    await commit(organizationId, enabled);
    if (observed.size >= maxOrganizations) {
      const oldest = observed.keys().next();
      if (!oldest.done) observed.delete(oldest.value);
    }
    // PostgreSQL now() reflects transaction start. Never extend freshness by the commit latency.
    observed.set(organizationId, { startedAt, enabled });
  };
}
