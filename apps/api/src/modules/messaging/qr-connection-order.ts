import type { TenantTransaction } from '../../db/tenant-transaction.js';

/** Allowlisted facts only. Never serialize provider payloads, destination data or owner identity. */
export interface QrConnectionDiagnostic {
  provider: 'EVOLUTION_BAILEYS';
  channelId: string;
  instanceId: string;
  engineId: string | null;
  generation: number | null;
  state: 'CONNECTED' | 'DISCONNECTED';
  reason: string | null;
  providerCode: number | null;
  sourceOccurredAt: string | null;
  receivedAt: string;
}

type StoredClock = { observedAt: Date | null; fingerprint: string | null };
type ConnectionFact = { observedAt?: Date | undefined; fingerprint: string };

/** Polls have no source clock: discard a response if a webhook advanced its captured clock domain. */
export function isSameConnectionClock(previous: StoredClock, current: StoredClock): boolean {
  return previous.fingerprint === current.fingerprint
    && previous.observedAt?.getTime() === current.observedAt?.getTime();
}

/** Call only after authenticating the engine binding. Missing time never supersedes a known clock. */
export function shouldAcceptConnectionFact(previous: StoredClock, next: ConnectionFact): boolean {
  if (previous.fingerprint !== next.fingerprint) return true;
  if (previous.observedAt === null) return true;
  return next.observedAt !== undefined && next.observedAt.getTime() > previous.observedAt.getTime();
}

/** Lock instance BEFORE channel: upgrading an instance SHARE after locking the channel can deadlock ingress. */
export async function persistConnectionFact(tx: TenantTransaction, input: ConnectionFact & {
  organizationId: string; instanceId: string; state: QrConnectionDiagnostic['state'];
  diagnostic?: QrConnectionDiagnostic;
}): Promise<boolean> {
  const previous = (await tx.query<StoredClock & {status:string}>(`SELECT status,connection_observed_at AS "observedAt",
    connection_binding_fingerprint AS fingerprint FROM instances
    WHERE organization_id=$1 AND id=$2 AND archived_at IS NULL
      AND status NOT IN ('PROVISIONING','PROVISIONING_FAILED') FOR UPDATE`,
  [input.organizationId, input.instanceId])).rows[0];
  if (!previous || !shouldAcceptConnectionFact(previous, input)) return false;
  const update = `UPDATE instances SET status=$3,connection_observed_at=$4,
    connection_binding_fingerprint=$5,updated_at=clock_timestamp() WHERE organization_id=$1 AND id=$2`;
  const values = [input.organizationId, input.instanceId, input.state, input.observedAt ?? null, input.fingerprint];
  // Advance the watermark for repeated state reports without generating audit traffic.
  if (input.diagnostic && (previous.status !== input.state || previous.fingerprint !== input.fingerprint)) {
    await tx.query(`WITH changed AS (${update} RETURNING organization_id,id)
      INSERT INTO audit_logs (organization_id,event_type,resource_type,resource_id,outcome,metadata)
      SELECT organization_id,'QR_CONNECTION_TRANSITION','INSTANCE',id,'SUCCESS',$6::jsonb FROM changed`,
    [...values, input.diagnostic]);
  } else {
    await tx.query(update, values);
  }
  return true;
}
