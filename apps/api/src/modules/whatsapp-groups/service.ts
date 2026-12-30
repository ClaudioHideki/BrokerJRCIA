import type {EvolutionFleetRuntime} from '../evolution-fleet/runtime.js';
import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { OrganizationTransaction, TenantTransaction } from '../../db/tenant-transaction.js';
import type { ProviderContext, EvolutionGroupCatalogItem } from '@jrc/providers';
import { WhatsAppGroupCatalogItemSchema, WhatsAppGroupCatalogPageQuerySchema, WhatsAppGroupCatalogPageSchema,
  UpdateWhatsAppGroupSelectionSchema, AUTOMATION_ORIGIN, type WhatsAppGroupCatalogPage, type WhatsAppGroupCatalogPageQuery,
  type UpdateWhatsAppGroupSelection } from '@jrc/contracts';
import { requireActiveOrganization, TenantOperationalError } from '../tenancy/operational-limits.js';
import { lockAttendanceChannel } from '../attendance/repository.js';
import { reconcileWhatsAppGroupParticipation } from './events.js';
import { bindHumanGroupIngress, updateGroupIngressExclusions } from './human-ingress.js';

export interface GroupCatalogPrincipal { organizationId: string; actorId: string }
const workerAuthority=Symbol('group-catalog-worker');
type WorkerPrincipal={organizationId:string;[workerAuthority]:true|'CENTRAL'};
type CatalogPrincipal=GroupCatalogPrincipal|WorkerPrincipal;
const isWorker=(principal:CatalogPrincipal):principal is WorkerPrincipal=>workerAuthority in principal;
export type GroupCatalogFailurePhase = 'CAPTURE' | 'IDENTITY_BEFORE' | 'CATALOG' | 'IDENTITY_AFTER' | 'ENGINE_REVALIDATION' | 'COMMIT';
const groupFailureKinds = z.enum(['GROUP_RATE_LIMIT', 'GROUP_SESSION_UNAVAILABLE',
  'GROUP_METADATA_INCOMPLETE', 'GROUP_TIMEOUT', 'GROUP_UNCLASSIFIED']);
export interface GroupCatalogFailureDiagnostic {
  phase: GroupCatalogFailurePhase;
  safeCode: string;
  httpStatus: number | null;
  groupFailureKind?: z.infer<typeof groupFailureKinds>;
  elapsedMs: number;
  requestId: string;
  organizationId: string;
  channelId: string;
}
export interface GroupCatalogOptions {
  humanGroupIngressOrganizations?: ReadonlySet<string>;
  pausedOrganizations?: ReadonlySet<string>;
  captureBinding?:EvolutionFleetRuntime['capture'];assertBinding?:EvolutionFleetRuntime['assert'];
  encryptionKey: string;
  transact<T>(org: string, work: OrganizationTransaction<T>): Promise<T>;
  readIdentity(context: ProviderContext, instanceKey: string): Promise<{ connected: boolean; phone: string | null }>;
  readGroups(context: ProviderContext, instanceKey: string): Promise<EvolutionGroupCatalogItem[]>;
  ensureEventsConfiguration?(principal:GroupCatalogPrincipal,channel:string):Promise<void>;
  onRefreshFailure?(diagnostic: GroupCatalogFailureDiagnostic): void | Promise<void>;
}
export class GroupCatalogError extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); }
}
interface CatalogRow {
  identity_revision: string; identity_fingerprint: string | null; catalog_revision: string;
  snapshot_id: string | null; observed_at: Date | null; valid_until: Date | null;
  last_attempt_at: Date; last_error_code: string | null; lease_token: string | null;
}
interface ChannelRow { instance_id: string; upstream_instance_key: string; connected: boolean }
const errors = new Set(['PROVIDER_ABORTED', 'PROVIDER_TIMEOUT', 'PROVIDER_REQUEST_FAILED', 'PROVIDER_INVALID_RESPONSE']);
// Both automatic sweeps share the same persisted cooldown on the channel.
const automaticRetryDelay = (column:'last_error_code'|'k.last_error_code') =>
  `CASE WHEN ${column} IN ('PROVIDER_ABORTED','PROVIDER_TIMEOUT','PROVIDER_REQUEST_FAILED','PROVIDER_INVALID_RESPONSE')
    THEN interval '5 minutes' ELSE interval '30 seconds' END`;
const diagnosticCodes = new Set([...errors, 'GROUP_ACCESS_DENIED', 'GROUP_CHANNEL_NOT_FOUND',
  'GROUP_CHANNEL_DISCONNECTED', 'GROUP_IDENTITY_CHANGED', 'GROUP_REFRESH_LEASE_LOST']);
// Read-only discovery is independent of selection and the optional bot. Reuse
// this predicate after provider I/O; discovery never grants mirroring or sending.
const centralCatalogAuthority=`c.transport='BROKER_TRANSPORT'
  AND chatwoot_channel_identity_ready(c.organization_id,c.id)
  AND EXISTS(SELECT 1 FROM chatwoot_connections x
    JOIN chatwoot_accounts a ON a.organization_id=x.organization_id
    JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
    WHERE x.organization_id=c.organization_id AND x.channel_id=c.id AND x.status='READY'
      AND x.inbox_id IS NOT NULL AND a.status='READY' AND a.account_id IS NOT NULL
      AND d.approval_status='APPROVED')`;
function providerCode(error: unknown) {
  const value = error as { code?: unknown; canonicalErrorCode?: unknown } | null;
  const code = value?.code ?? value?.canonicalErrorCode;
  return typeof code === 'string' && errors.has(code) ? code : 'PROVIDER_REQUEST_FAILED';
}
function diagnosticHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  // Read only an own data property; arbitrary provider getters are not diagnostic input.
  const value: unknown = Object.getOwnPropertyDescriptor(error, 'httpStatus')?.value;
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599 ? value : null;
}
function catalogHttpDiagnostic(error: unknown, phase: GroupCatalogFailurePhase, code: string) {
  const httpStatus = diagnosticHttpStatus(error);
  if (phase === 'CATALOG' && code === 'PROVIDER_REQUEST_FAILED' && httpStatus === 500 && error && typeof error === 'object') {
    const value: unknown = Object.getOwnPropertyDescriptor(error, 'groupFailureKind')?.value;
    // Do not forward the upstream error message, arbitrary strings or accessors.
    const groupFailureKind = groupFailureKinds.options.find(kind => kind === value);
    if (groupFailureKind) return { httpStatus, groupFailureKind };
  }
  return { httpStatus };
}
export function createWhatsAppGroupCatalog(options: GroupCatalogOptions) {
  const key = Buffer.from(options.encryptionKey, 'base64');
  if (key.length !== 32 || key.toString('base64') !== options.encryptionKey) throw new Error('INVALID_INTEGRATION_ENCRYPTION_KEY');
  async function access(tx: TenantTransaction, principal: CatalogPrincipal, channel: string, write = false): Promise<ChannelRow> {
    z.uuid().parse(channel); z.uuid().parse(principal.organizationId);
    await requireActiveOrganization(tx, principal.organizationId);
    // This projection locks current membership AND active user; JWT roles alone
    // cannot authorize a result after provider I/O or a page kept open in a tab.
    if(!isWorker(principal)){
      z.uuid().parse(principal.actorId);
      const member = (await tx.query<{ role: string }>('SELECT role FROM lock_local_attendance_member($1)', [principal.actorId])).rows[0];
      if (!member || write && !['OWNER', 'ADMIN'].includes(member.role)) throw new GroupCatalogError('GROUP_ACCESS_DENIED', 403);
    }
    try { await lockAttendanceChannel(tx, principal.organizationId, channel); }
    catch (error) {
      if ((error as { code?: unknown })?.code === 'CHANNEL_NOT_FOUND') throw new GroupCatalogError('GROUP_CHANNEL_NOT_FOUND', 404);
      throw error;
    }
    if(isWorker(principal)&&principal[workerAuthority]==='CENTRAL'){
      if(!(await tx.query(`/* GROUP_CENTRAL_CATALOG_ACCESS */ SELECT 1 AS allowed FROM messaging_channels c
        WHERE c.organization_id=$1 AND c.id=$2 AND ${centralCatalogAuthority}`,
      [principal.organizationId,channel])).rowCount)throw new GroupCatalogError('GROUP_ACCESS_DENIED',403);
    }
    if(isWorker(principal)&&principal[workerAuthority]===true&&!(await tx.query(`/* GROUP_AUTOMATION_CATALOG_ACCESS */ SELECT 1 AS allowed
      FROM whatsapp_group_automation_controls g
      JOIN flow_features f ON f.organization_id=g.organization_id
      JOIN attendance_owners o ON o.organization_id=g.organization_id AND o.channel_id=g.channel_id
      JOIN automation_bindings b ON b.organization_id=g.organization_id AND b.id=g.binding_id
      JOIN automation_definitions d ON d.organization_id=g.organization_id AND d.id=g.automation_id
      JOIN messaging_channels c ON c.organization_id=g.organization_id AND c.id=g.channel_id
      JOIN whatsapp_group_catalog_items item ON item.organization_id=g.organization_id AND item.channel_id=g.channel_id AND item.group_jid=g.group_jid
      WHERE g.organization_id=$1 AND g.channel_id=$2 AND g.enabled AND item.selected AND f.enabled
        AND o.executor='BROKER' AND o.remote_binding_id IS NULL AND o.revision=g.owner_revision
        AND o.automation_id=g.automation_id AND o.version=g.version
        AND b.status='ACTIVE' AND b.channel_id=g.channel_id AND b.automation_id=g.automation_id AND b.version=g.version AND b.revision=g.binding_revision
        AND d.lifecycle_status='PUBLISHED' AND d.active_version=g.version
        AND c.transport='BROKER_TRANSPORT' AND c.bot_public_id=g.automation_id::text AND c.bot_origin_reference=$3`,
      [principal.organizationId,channel,AUTOMATION_ORIGIN])).rowCount)throw new GroupCatalogError('GROUP_ACCESS_DENIED',403);
    // Read AFTER acquiring locks: archive, deletion or disconnect may have
    // committed while this request waited for the instance/channel lock.
    const row = (await tx.query<ChannelRow>(`SELECT c.instance_id,i.upstream_instance_key,i.status='CONNECTED' AS connected
      FROM messaging_channels c JOIN instances i ON i.organization_id=c.organization_id AND i.id=c.instance_id
      WHERE c.organization_id=$1 AND c.id=$2 AND c.provider='BAILEYS' AND c.deleting_at IS NULL AND i.archived_at IS NULL`, [principal.organizationId, channel])).rows[0];
    if (!row) throw new GroupCatalogError('GROUP_CHANNEL_NOT_FOUND', 404);
    return row;
  }
  const catalog = async (tx: TenantTransaction, org: string, channel: string) =>
    (await tx.query<CatalogRow>('SELECT * FROM whatsapp_group_catalogs WHERE organization_id=$1 AND channel_id=$2 FOR UPDATE', [org, channel])).rows[0];
  async function pageIn(tx: TenantTransaction, principal: CatalogPrincipal, channel: string, input: WhatsAppGroupCatalogPageQuery, connected: boolean): Promise<WhatsAppGroupCatalogPage> {
    const query = WhatsAppGroupCatalogPageQuerySchema.parse(input), row = await catalog(tx, principal.organizationId, channel);
    if (!row?.snapshot_id || !row.identity_fingerprint || !row.observed_at || !row.valid_until) throw new GroupCatalogError('GROUP_CATALOG_NOT_READY', 404);
    if (query.cursor && query.cursor.snapshotId !== row.snapshot_id) throw new GroupCatalogError('GROUP_CATALOG_CHANGED');
    const data = (await tx.query<Record<string, unknown>>(`SELECT group_jid AS "groupJid",subject,participant_count AS "participantCount",
      restrict,announce,is_community AS "isCommunity",is_community_announce AS "isCommunityAnnounce",linked_parent AS "linkedParent",
      selected,EXISTS(SELECT 1 FROM whatsapp_group_automation_controls g WHERE g.organization_id=item.organization_id
        AND g.channel_id=item.channel_id AND g.group_jid=item.group_jid AND g.enabled) AS "automationEnabled"
      FROM whatsapp_group_catalog_items item WHERE organization_id=$1 AND channel_id=$2
      AND ($3::text IS NULL OR group_jid>$3) ORDER BY group_jid LIMIT $4`, [principal.organizationId, channel, query.cursor?.afterGroupJid ?? null, query.limit + 1])).rows;
    const total = Number((await tx.query<{ count: string }>('SELECT count(*)::text AS count FROM whatsapp_group_catalog_items WHERE organization_id=$1 AND channel_id=$2', [principal.organizationId, channel])).rows[0]!.count);
    const items = data.slice(0, query.limit).map(item => WhatsAppGroupCatalogItemSchema.parse(item));
    const fresh = connected && !row.lease_token && !row.last_error_code && row.valid_until.getTime() > Date.now();
    return WhatsAppGroupCatalogPageSchema.parse({ snapshot: {
      schemaVersion: 1, scope: { provider: 'QR', organizationId: principal.organizationId, channelId: channel,
        identityRevision: Number(row.identity_revision), identityFingerprint: row.identity_fingerprint },
      snapshotId: row.snapshot_id, catalogRevision: Number(row.catalog_revision), observedAt: row.observed_at.toISOString(),
      status: fresh ? 'CURRENT' : 'STALE', lastAttemptAt: row.last_attempt_at.toISOString(), lastErrorCode: row.last_error_code,
    }, items, total, nextCursor: data.length > query.limit ? { snapshotId: row.snapshot_id, afterGroupJid: items.at(-1)!.groupJid } : null });
  }
  async function fail(org: string, channel: string, lease: string, code: string) {
    // Cleanup may release a read-only lease after membership revocation or a
    // lifecycle fence; it never inserts metadata or creates an external effect.
    await options.transact(org, tx => tx.query(`UPDATE whatsapp_group_catalogs SET lease_token=NULL,lease_expires_at=NULL,
      last_error_code=$4,updated_at=now() WHERE organization_id=$1 AND channel_id=$2 AND lease_token=$3`, [org, channel, lease, code]));
  }
  const service={
    async refresh(principal: CatalogPrincipal, channel: string): Promise<WhatsAppGroupCatalogPage> {
      if (options.pausedOrganizations?.has(principal.organizationId)) throw new GroupCatalogError('GROUP_OPERATIONS_PAUSED');
      // Existing explicit OWNER/ADMIN action also upgrades boxes connected
      // before G2. Configuration confirmation is independent of catalog facts.
      if(!isWorker(principal))await options.ensureEventsConfiguration?.(principal,channel);
      const lease = randomUUID(), org = principal.organizationId;
      const captured = await options.transact(org, async tx => {
        const current = await access(tx, principal, channel, true);
        if (!current.connected) throw new GroupCatalogError('GROUP_CHANNEL_DISCONNECTED');
        const initialized = (await tx.query('INSERT INTO whatsapp_group_catalogs(organization_id,channel_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING channel_id', [org, channel])).rowCount === 1;
        const claimed = await tx.query(`UPDATE whatsapp_group_catalogs SET lease_token=$3,lease_expires_at=clock_timestamp()+interval '60 seconds',
          last_attempt_at=clock_timestamp(),updated_at=clock_timestamp() WHERE organization_id=$1 AND channel_id=$2
          AND (lease_token IS NULL OR lease_expires_at<=clock_timestamp())
          ${isWorker(principal)?`AND (valid_until IS NULL OR valid_until<clock_timestamp()+interval '2 minutes') AND ($4::boolean OR last_attempt_at<clock_timestamp()-${automaticRetryDelay('last_error_code')})`:''}
          RETURNING channel_id`, [org, channel, lease,...(isWorker(principal)?[initialized]:[])]);
        if (!claimed.rowCount) throw new GroupCatalogError('GROUP_CATALOG_REFRESHING');
        return current;
      });
      const startedAt = performance.now();
      let phase: GroupCatalogFailurePhase = 'CAPTURE';
      try {
        // All provider I/O owns a deadline outside every database transaction.
        // Before/after observations bind the catalog to an actually observed
        // number even for standalone channels with no Chatwoot health record.
        const context: ProviderContext = { organizationId: org, requestId: lease, deadline: new Date(Date.now() + 45000), signal: AbortSignal.timeout(45000) };
        const engine=await options.captureBinding?.(org,captured.upstream_instance_key);
        phase = 'IDENTITY_BEFORE';
        const before = await options.readIdentity(context, captured.upstream_instance_key);
        if (!before.connected || !before.phone || !/^[1-9]\d{6,14}$/.test(before.phone)) throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
        phase = 'CATALOG';
        const raw = await options.readGroups(context, captured.upstream_instance_key);
        const parsed = z.array(WhatsAppGroupCatalogItemSchema).max(2000).safeParse(raw);
        if (!parsed.success || new Set(raw.map(item => item.groupJid)).size !== raw.length) throw new GroupCatalogError('PROVIDER_INVALID_RESPONSE');
        phase = 'IDENTITY_AFTER';
        const after = await options.readIdentity(context, captured.upstream_instance_key);
        if (!after.connected || after.phone !== before.phone) throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
        const fingerprint = createHmac('sha256', key).update(`whatsapp-group-identity:v1:${org}:${channel}:${before.phone}`).digest('hex');
        phase = 'COMMIT';
        return await options.transact(org, async tx => {
          const current = await access(tx, principal, channel, true), previous = await catalog(tx, org, channel);
          if(engine) {
            phase = 'ENGINE_REVALIDATION';
            await options.assertBinding!(engine,tx,true);
            phase = 'COMMIT';
          }
          if (!current.connected || current.instance_id !== captured.instance_id || current.upstream_instance_key !== captured.upstream_instance_key) throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
          const completed = await tx.query(`UPDATE whatsapp_group_catalogs SET snapshot_id=$4,observed_at=clock_timestamp(),valid_until=clock_timestamp()+interval '5 minutes',
            identity_revision=identity_revision+CASE WHEN identity_fingerprint IS NOT NULL AND identity_fingerprint<>$5 THEN 1 ELSE 0 END,
            identity_fingerprint=$5,catalog_revision=catalog_revision+1,last_error_code=NULL,lease_token=NULL,lease_expires_at=NULL,updated_at=now()
            WHERE organization_id=$1 AND channel_id=$2 AND lease_token=$3 AND lease_expires_at>clock_timestamp()
              AND clock_timestamp()<$6::timestamptz RETURNING channel_id`, [org, channel, lease, randomUUID(), fingerprint,context.deadline]);
          if (!completed.rowCount) throw new GroupCatalogError('GROUP_REFRESH_LEASE_LOST');
          const selected = previous?.identity_fingerprint === fingerprint ? new Set((await tx.query<{ group_jid: string }>('SELECT group_jid FROM whatsapp_group_catalog_items WHERE organization_id=$1 AND channel_id=$2 AND selected', [org, channel])).rows.map(item => item.group_jid)) : new Set<string>();
          await tx.query('DELETE FROM whatsapp_group_catalog_items WHERE organization_id=$1 AND channel_id=$2', [org, channel]);
          if (parsed.data.length) await tx.query(`INSERT INTO whatsapp_group_catalog_items(organization_id,channel_id,group_jid,subject,participant_count,
            restrict,announce,is_community,is_community_announce,linked_parent,selected)
            SELECT $1,$2,x."groupJid",x.subject,x."participantCount",x.restrict,x.announce,x."isCommunity",x."isCommunityAnnounce",x."linkedParent",x.selected
            FROM jsonb_to_recordset($3::jsonb) AS x("groupJid" text,subject text,"participantCount" integer,restrict boolean,announce boolean,"isCommunity" boolean,"isCommunityAnnounce" boolean,"linkedParent" text,selected boolean)`,
            [org, channel, JSON.stringify(parsed.data.map(item => ({ ...item, selected: selected.has(item.groupJid) })))]);
          await reconcileWhatsAppGroupParticipation(tx, org, channel);
          if (options.humanGroupIngressOrganizations?.has(org)) {
            await bindHumanGroupIngress(tx,org,channel,createHmac('sha256',key).update(`chatwoot-identity:v1:${org}:${channel}:${before.phone}`).digest('hex'));
          }
          return pageIn(tx, principal, channel, { limit: 50 }, true);
        });
      } catch (error) {
        const code = error instanceof GroupCatalogError ? error.code
          : error instanceof TenantOperationalError ? 'GROUP_ACCESS_DENIED' : providerCode(error);
        const recorded = code === 'GROUP_IDENTITY_CHANGED' ? 'IDENTITY_CHANGED' : code.startsWith('GROUP_') ? 'LEASE_LOST' : code;
        // Observability cannot delay lease cleanup or replace the original settlement.
        // No raw error value crosses this boundary, including unknown error codes.
        try {
          void Promise.resolve(options.onRefreshFailure?.({ phase,
            safeCode: diagnosticCodes.has(code) ? code : 'GROUP_CATALOG_UNAVAILABLE',
            ...catalogHttpDiagnostic(error, phase, code),
            elapsedMs: Math.max(0, Math.floor(performance.now() - startedAt)),
            requestId: lease, organizationId: org, channelId: channel })).catch(() => {});
        } catch { /* A failed observer is never a refresh failure. */ }
        await fail(org, channel, lease, recorded);
        throw error instanceof GroupCatalogError || error instanceof TenantOperationalError
          ? error : new GroupCatalogError(code, 502);
      }
    },
    page: (principal: GroupCatalogPrincipal, channel: string, query: WhatsAppGroupCatalogPageQuery) => options.transact(principal.organizationId, async tx => {
      const current = await access(tx, principal, channel);
      return pageIn(tx, principal, channel, query, current.connected);
    }),
    async select(principal: GroupCatalogPrincipal, channel: string, input: UpdateWhatsAppGroupSelection): Promise<WhatsAppGroupCatalogPage> {
      if (options.pausedOrganizations?.has(principal.organizationId)) throw new GroupCatalogError('GROUP_OPERATIONS_PAUSED');
      const parsed = UpdateWhatsAppGroupSelectionSchema.parse(input);
      const check = (row: CatalogRow | undefined, connected: boolean) => {
      if (!row?.snapshot_id) throw new GroupCatalogError('GROUP_CATALOG_NOT_READY', 404);
      if (!connected || row.lease_token || row.last_error_code || !row.valid_until || row.valid_until.getTime() <= Date.now()) throw new GroupCatalogError('GROUP_CATALOG_STALE');
      if (row.snapshot_id !== parsed.expectedSnapshotId || Number(row.catalog_revision) !== parsed.expectedCatalogRevision) throw new GroupCatalogError('GROUP_CATALOG_CHANGED');
      if (row.identity_fingerprint !== parsed.expectedIdentityFingerprint || Number(row.identity_revision) !== parsed.expectedIdentityRevision) throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
      return row;
      };
      const captured = await options.transact(principal.organizationId, async tx => {
        const current = await access(tx, principal, channel, true);
        check(await catalog(tx, principal.organizationId, channel), current.connected);
        return current;
      });
      const engine=await options.captureBinding?.(principal.organizationId,captured.upstream_instance_key);
      const verifyReturn = async (tx: TenantTransaction) => {
        const current = await access(tx, principal, channel, true);
        if (engine) await options.assertBinding!(engine, tx, true);
        const row = check(await catalog(tx, principal.organizationId, channel), current.connected);
        if (current.instance_id !== captured.instance_id || current.upstream_instance_key !== captured.upstream_instance_key) {
          throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
        }
        return row;
      };
      try {
        const context: ProviderContext = { organizationId: principal.organizationId, requestId: randomUUID(), deadline: new Date(Date.now() + 10000), signal: AbortSignal.timeout(10000) };
        const identity = await options.readIdentity(context, captured.upstream_instance_key);
        const fingerprint = identity.connected && identity.phone && /^[1-9]\d{6,14}$/.test(identity.phone)
          ? createHmac('sha256', key).update(`whatsapp-group-identity:v1:${principal.organizationId}:${channel}:${identity.phone}`).digest('hex') : null;
        if (fingerprint !== parsed.expectedIdentityFingerprint) throw new GroupCatalogError('GROUP_IDENTITY_CHANGED');
      } catch (error) {
        const code = error instanceof GroupCatalogError ? error.code : providerCode(error);
        await options.transact(principal.organizationId, async tx => {
          if ('allCurrent' in parsed) await verifyReturn(tx);
          await tx.query(`UPDATE whatsapp_group_catalogs SET last_error_code=$5,updated_at=clock_timestamp()
            WHERE organization_id=$1 AND channel_id=$2 AND snapshot_id=$3 AND catalog_revision=$4`, [principal.organizationId, channel, parsed.expectedSnapshotId, parsed.expectedCatalogRevision, code === 'GROUP_IDENTITY_CHANGED' ? 'IDENTITY_CHANGED' : code]);
        });
        throw error instanceof GroupCatalogError ? error : new GroupCatalogError(code, 502);
      }
      return options.transact(principal.organizationId, async tx => {
      const row = await verifyReturn(tx);
      const allCurrent = 'allCurrent' in parsed;
      const selected = allCurrent || parsed.enabled;
      const updated = allCurrent
        ? await tx.query('UPDATE whatsapp_group_catalog_items SET selected=true WHERE organization_id=$1 AND channel_id=$2 AND NOT selected', [principal.organizationId, channel])
        : await tx.query('UPDATE whatsapp_group_catalog_items SET selected=$4 WHERE organization_id=$1 AND channel_id=$2 AND group_jid=$3', [principal.organizationId, channel, parsed.groupJid, selected]);
      if (!updated.rowCount && !allCurrent) throw new GroupCatalogError('GROUP_NOT_IN_CATALOG', 404);
      if (options.humanGroupIngressOrganizations?.has(principal.organizationId)) {
        await updateGroupIngressExclusions(tx,principal.organizationId,channel,row.identity_revision,row.identity_fingerprint!,parsed);
      }
      if (updated.rowCount) {
        await tx.query('UPDATE whatsapp_group_catalogs SET catalog_revision=catalog_revision+1,updated_at=now() WHERE organization_id=$1 AND channel_id=$2', [principal.organizationId, channel]);
        await tx.query(`INSERT INTO audit_logs(organization_id,actor_id,event_type,resource_type,resource_id,request_id,outcome,metadata)
          VALUES($1,$2,'WHATSAPP_GROUP_SELECTION_CHANGED','messaging_channel',$3,$4,'SUCCESS',$5::jsonb)`, [principal.organizationId, principal.actorId, channel, randomUUID(), JSON.stringify({ snapshotId: row.snapshot_id, selected,
            ...(allCurrent ? { allCurrent: true, changedCount: updated.rowCount } : {}) })]);
      }
      const page = await pageIn(tx, principal, channel, { limit: 50 }, true);
      if (allCurrent && page.snapshot.status !== 'CURRENT') throw new GroupCatalogError('GROUP_CATALOG_STALE');
      return page;
      });
    },
  };
  return{...service,refresh:(principal:GroupCatalogPrincipal,channel:string)=>service.refresh(principal,channel),
    async refreshDueForCentral(org:string):Promise<{processed:boolean;channelId?:string;status?:'CURRENT'|'FAILED';code?:string}>{
      if (options.pausedOrganizations?.has(org)) return {processed:false};
      z.uuid().parse(org);
      const due=await options.transact(org,async tx=>(await tx.query<{channel_id:string}>(`/* GROUP_CENTRAL_CATALOG_DUE */
        SELECT c.id AS channel_id FROM messaging_channels c
        LEFT JOIN whatsapp_group_catalogs k ON k.organization_id=c.organization_id AND k.channel_id=c.id
        JOIN instances i ON i.organization_id=c.organization_id AND i.id=c.instance_id
        JOIN organizations t ON t.id=c.organization_id
        WHERE c.organization_id=$1 AND t.status='ACTIVE' AND c.provider='BAILEYS'
          AND c.deleting_at IS NULL AND i.archived_at IS NULL AND i.status='CONNECTED'
          AND (k.valid_until IS NULL OR k.valid_until<clock_timestamp()+interval '2 minutes')
          AND (k.last_attempt_at IS NULL OR k.last_attempt_at<clock_timestamp()-${automaticRetryDelay('k.last_error_code')})
          AND (k.lease_token IS NULL OR k.lease_expires_at<=clock_timestamp())
          AND ${centralCatalogAuthority}
        ORDER BY k.last_attempt_at NULLS FIRST,c.id LIMIT 1`,[org])).rows[0]);
      if(!due)return{processed:false};
      try{await service.refresh({organizationId:org,[workerAuthority]:'CENTRAL'},due.channel_id);return{processed:true,channelId:due.channel_id,status:'CURRENT'};}
      catch(error){return{processed:true,channelId:due.channel_id,status:'FAILED',code:error instanceof GroupCatalogError?error.code:'GROUP_CATALOG_UNAVAILABLE'};}
    },
    async refreshDueForAutomation(org:string):Promise<{processed:boolean;channelId?:string;status?:'CURRENT'|'FAILED';code?:string}>{
      if (options.pausedOrganizations?.has(org)) return {processed:false};
      z.uuid().parse(org);
      const due=await options.transact(org,async tx=>(await tx.query<{channel_id:string}>(`/* GROUP_AUTOMATION_CATALOG_DUE */
        SELECT k.channel_id FROM whatsapp_group_catalogs k
        JOIN messaging_channels c ON c.organization_id=k.organization_id AND c.id=k.channel_id
        JOIN instances i ON i.organization_id=c.organization_id AND i.id=c.instance_id
        JOIN organizations t ON t.id=k.organization_id JOIN flow_features f ON f.organization_id=k.organization_id
        WHERE k.organization_id=$1 AND t.status='ACTIVE' AND f.enabled AND c.provider='BAILEYS' AND c.transport='BROKER_TRANSPORT'
          AND c.deleting_at IS NULL AND i.archived_at IS NULL AND i.status='CONNECTED'
          AND (k.valid_until IS NULL OR k.valid_until<clock_timestamp()+interval '2 minutes')
          AND k.last_attempt_at<clock_timestamp()-${automaticRetryDelay('k.last_error_code')}
          AND (k.lease_token IS NULL OR k.lease_expires_at<=clock_timestamp())
          AND EXISTS(SELECT 1 FROM whatsapp_group_automation_controls g JOIN whatsapp_group_catalog_items item
            ON item.organization_id=g.organization_id AND item.channel_id=g.channel_id AND item.group_jid=g.group_jid
            JOIN attendance_owners o ON o.organization_id=g.organization_id AND o.channel_id=g.channel_id
            JOIN automation_bindings b ON b.organization_id=g.organization_id AND b.id=g.binding_id
            JOIN automation_definitions d ON d.organization_id=g.organization_id AND d.id=g.automation_id
            WHERE g.organization_id=k.organization_id AND g.channel_id=k.channel_id AND g.enabled AND item.selected
              AND o.executor='BROKER' AND o.remote_binding_id IS NULL AND o.revision=g.owner_revision
              AND o.automation_id=g.automation_id AND o.version=g.version
              AND b.status='ACTIVE' AND b.channel_id=g.channel_id AND b.automation_id=g.automation_id AND b.version=g.version AND b.revision=g.binding_revision
              AND d.lifecycle_status='PUBLISHED' AND d.active_version=g.version
              AND c.bot_public_id=g.automation_id::text AND c.bot_origin_reference=$2)
        ORDER BY k.last_attempt_at,k.channel_id LIMIT 1`,[org,AUTOMATION_ORIGIN])).rows[0]);
      if(!due)return{processed:false};
      try{await service.refresh({organizationId:org,[workerAuthority]:true},due.channel_id);return{processed:true,channelId:due.channel_id,status:'CURRENT'};}
      catch(error){return{processed:true,channelId:due.channel_id,status:'FAILED',code:error instanceof GroupCatalogError?error.code:'GROUP_CATALOG_UNAVAILABLE'};}
    },
  };
}
