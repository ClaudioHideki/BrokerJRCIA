import { randomUUID } from "node:crypto";
import { consumeJadeHumanAccepted, type JadeReopen } from './jade-human-accepted.js';
import {readTerminalInboundMedia} from '../messaging/inbound-notices.js';
import {readDeliverySummary} from './delivery-summary.js';
import {readJobFailureDiagnostic} from './job-failure-diagnostics.js';
import { createChatwootAttendanceService } from './chatwoot-attendance-service.js';
import type { ChatwootConnectionDestination, ChatwootStatus } from "@jrc/contracts";
import type {
  OrganizationTransaction,
  TenantTransaction,
} from "../../db/tenant-transaction.js";
import { requireActiveOrganization } from "../tenancy/operational-limits.js";
import { createPostgresMessagingRepository } from "../messaging/repository.js";
import { lockAttendanceChannel } from '../attendance/repository.js';
import {lockOwnershipMutations} from '../attendance/transition.js';
import {
  ChatwootClient,
  ChatwootError,
  type ChatwootInbox,
} from "./chatwoot-client.js";
import {
  createIntegrationSecrets,
  verifyChatwootSignature,
} from "./secrets.js";
import { recordChatwootAttendanceEvent,confirmChatwootMirrorAttempt,type ChatwootObservationScope } from './chatwoot-attendance-store.js';
import {LIVE_INGRESS_PROTOCOL,liveIngressProofSchema,type LiveIngressProof} from './chatwoot-live-ingress.js';
import {assertChatwootMirrorContext} from './chatwoot-mirror-context.js';
import {readGroupCentralSnapshot,readGroupRemoteMap} from '../whatsapp-groups/central-group-store.js';
import {currentGroupWebhookBinding} from '../whatsapp-groups/automation-authority.js';
import { guardDirectSource,type DirectSourcePolicy } from './direct-source-policy.js';
import { createChatwootRuntimeIngress } from './chatwoot-runtime-ingress.js';
import type { MediaStore } from "../messaging/media-store.js";
import { createChatwootDestinationService, lockChatwootDestination } from './chatwoot-destination.js';
import { IntegrationError } from './integration-error.js';
import { accountCompatibility, observeChatwootCapabilities } from './chatwoot-compatibility.js';
import { readChatwootAccount, resolveChatwootContext, requireApprovedDestination, mayUsePlatformToken, type AccountRow } from './chatwoot-context.js';
import { createChatwootInitialIdentity } from './chatwoot-initial-identity.js';
import type { ChatwootHealth } from './chatwoot-health.js';
import type { ChatwootControlAuth, ChatwootControlPrincipal } from './chatwoot-control-auth.js';
import type { AuthenticationContext } from '../../http/plugins/authorization.js';
export { IntegrationError } from './integration-error.js';
export { readChatwootAccount, type AccountRow } from './chatwoot-context.js';
export interface ChatwootOptions extends DirectSourcePolicy {
  jadeReopen?: JadeReopen | undefined;
  groupPausedOrganizations?: ReadonlySet<string>;
  groupHumanAssignmentTargets?: readonly import('./chatwoot-worker.js').LiveMirrorTarget[];
  humanGroupIngressOrganizations?: ReadonlySet<string>;
  statusReceiptRecoveryOrganizations?: ReadonlySet<string>;
  preDispatchTimeoutOrganizations?: ReadonlySet<string>;
  humanReplyResumeScopes?: import('./chatwoot-human-intent.js').HumanReplyResumeScopes;
  firstContactIntegrations?: ReadonlySet<string>;
  groupPolicy?:import('../whatsapp-groups/automation-authority.js').GroupPhysicalPolicy;
  baseUrl?: string;
  publicOrigin: string;
  encryptionKey: string;
  platformToken?: string;
  allowLocal?: boolean;
  externalDestinationsEnabled?: boolean;
  controlEnabled?: boolean;
  embedEnabled?: boolean;
  fetch?: typeof globalThis.fetch;
  mediaOrigins?: readonly string[];
  media?: MediaStore;
  transact<T>(org: string, operation: OrganizationTransaction<T>): Promise<T>;
  resolveIntegration(id: string): Promise<string | undefined>;
  activateQr?(org: string, instanceId: string): Promise<{ id: string }>;
  assertIdentity?(org: string, channelId: string): Promise<void>;
  health?: ChatwootHealth;
  controlAuth?: ChatwootControlAuth;
}
type IntegrationState = "PENDING" | "READY" | "FAILED" | "UNKNOWN" | "DISABLED";
export interface ConnectionRow {
  id: string;
  organization_id: string;
  channel_id: string;
  inbox_id: string | null;
  name: string;
  encrypted_webhook_secret: string | null;
  status: IntegrationState;
  last_error: string | null;
}
export async function readChatwootConnection(
  tx: TenantTransaction,
  org: string,
  id: string,
): Promise<ConnectionRow | undefined> {
  return (
    await tx.query<ConnectionRow>(
      "SELECT id,organization_id,channel_id,inbox_id,name,encrypted_webhook_secret,status,last_error FROM chatwoot_connections WHERE organization_id=$1 AND id=$2",
      [org, id],
    )
  ).rows[0];
}
export async function integrationAudit(
  tx: TenantTransaction,
  org: string,
  action: string,
  resourceId: string | null,
  reason: string,
  actorId?: string,
): Promise<void> {
  await tx.query(
    "INSERT INTO integration_audit(organization_id,actor_id,action,resource_id,reason) VALUES($1,$2,$3,$4,$5)",
    [org, actorId ?? null, action, resourceId, reason],
  );
}
export function chatwootEnvironment(options: ChatwootOptions) {
  const vault = createIntegrationSecrets(options.encryptionKey);
  const origin = options.baseUrl ? new URL(options.baseUrl).origin : undefined;
  if (options.platformToken && !origin) throw new Error('CHATWOOT_MANAGED_ORIGIN_REQUIRED');
  // Validate configured origins before any credential is sent. Clients cannot choose an arbitrary server.
  if (options.baseUrl) new ChatwootClient({
    baseUrl: options.baseUrl,
    token: "configuration-validation",
    allowLocal: options.allowLocal,
  });
  const publicUrl = new URL(options.publicOrigin);
  if (
    publicUrl.origin !== options.publicOrigin ||
    (publicUrl.protocol !== "https:" &&
      !(
        options.allowLocal &&
        publicUrl.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(publicUrl.hostname)
      ))
  )
    throw new Error("INVALID_INTEGRATION_PUBLIC_ORIGIN");
  return {
    vault,
    origin,
    callback: (id: string) =>
      `${options.publicOrigin}/v1/integrations/chatwoot/${id}/events`,
    client(account: AccountRow) {
      const destination = requireApprovedDestination(account.destination, account.organization_id, origin);
      if (
        account.base_url !== destination.baseUrl ||
        !account.encrypted_token ||
        !account.account_id ||
        account.status !== "READY"
      )
        throw new IntegrationError("CHATWOOT_ACCOUNT_NOT_READY", 409);
      const scope=process.env.BRANEF_PERMANENT_REENTRY_SCOPE?.split('/');
      return new ChatwootClient({
        baseUrl: destination.baseUrl,
        branefAttendanceView: scope?.length===5 && scope[0]===account.organization_id &&
          scope[3]==='3' && scope[4]==='13' && String(account.account_id)==='3',
        token: vault.decrypt(
          `${account.organization_id}:chatwoot-account`,
          account.encrypted_token,
        ),
        allowLocal: destination.mode === 'MANAGED' && options.allowLocal === true,
        fetch: options.fetch,
        mediaOrigins: [...destination.mediaOrigins, ...(destination.mode === 'MANAGED' ? options.mediaOrigins ?? [] : [])],
      });
    },
  };
}
export function createChatwootService(options: ChatwootOptions) {
  const env = chatwootEnvironment(options);
  const attendance=createChatwootAttendanceService({transact:options.transact,client:env.client});
  const repo = createPostgresMessagingRepository();
  const tx = options.transact;
  const initialIdentity = options.health && options.controlAuth?.enabled
    ? createChatwootInitialIdentity({ ...options, health: options.health, auth: options.controlAuth }) : undefined;
  const destinations = createChatwootDestinationService({ enabled: options.externalDestinationsEnabled === true,
    managedOrigin: env.origin, transact: tx });
  function connectionView(row: ConnectionRow) {
    return {
      id: row.id,
      channelId: row.channel_id,
      inboxId: row.inbox_id ? Number(row.inbox_id) : null,
      name: row.name,
      status: row.status,
      lastError: row.last_error,
      webhookUrl: env.callback(row.id),
    };
  }
  async function account(org: string) {
    const row = await tx(org, (t) => readChatwootAccount(t, org));
    if (!row)
      throw new IntegrationError("CHATWOOT_ACCOUNT_NOT_CONFIGURED", 409);
    return row;
  }
  async function physicalMutation(t:TenantTransaction,org:string,id:string){
    await lockOwnershipMutations(t,org);
    if((await t.query(`SELECT 1 FROM chatwoot_connections c JOIN messaging_channels m ON m.organization_id=c.organization_id AND m.id=c.channel_id
      WHERE c.organization_id=$1 AND c.id=$2 AND (m.transport='CENTRAL_TRANSPORT' OR EXISTS(SELECT 1 FROM central_cutover_operations op
      WHERE op.organization_id=c.organization_id AND op.inbox_id=c.inbox_id AND op.status NOT IN ('ROLLED_BACK','CANCELED')))`,[org,id])).rowCount)
      throw new IntegrationError('CENTRAL_INBOX_CLAIMED',409);
  }
  async function rememberInbox(org: string, id: string, remote: ChatwootInbox, snapshot: AccountRow) {
    // Keep a successful creation ID even when a later verification needs repair.
    await tx(org, async t => {
      await lockChatwootDestination(t, org);
      const current = await readChatwootAccount(t, org);
      if (current?.credential_version !== snapshot.credential_version || current.destination?.revision !== snapshot.destination?.revision)
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
      const remembered = await t.query(
        "UPDATE chatwoot_connections SET inbox_id=$3 WHERE organization_id=$1 AND id=$2 AND (inbox_id IS NULL OR inbox_id=$3)",
        [org, id, remote.id],
      );
      if (!remembered.rowCount) throw new IntegrationError('CHATWOOT_BINDING_MISMATCH', 409);
      await observeChatwootCapabilities(t, snapshot, { apiInbox: remote.channel_type === 'Channel::Api', webhookSecret: Boolean(remote.secret) });
    });
    if (
      remote.channel_type !== "Channel::Api" ||
      !remote.secret ||
      remote.webhook_url !== env.callback(id)
    )
      throw new IntegrationError("CHATWOOT_WEBHOOK_NOT_READY", 409);
    const encryptedSecret = env.vault.encrypt(
      `${org}:chatwoot-webhook:${id}`,
      remote.secret,
    );
    await tx(org, async (t) => {
      await requireActiveOrganization(t, org);
      const current = await readChatwootAccount(t, org);
      if (current?.credential_version !== snapshot.credential_version || current.destination?.revision !== snapshot.destination?.revision)
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
      const verified = await t.query(
        "UPDATE chatwoot_connections SET encrypted_webhook_secret=$4,status='READY',last_error=NULL,updated_at=now() WHERE organization_id=$1 AND id=$2 AND inbox_id=$3",
        [org, id, remote.id, encryptedSecret],
      );
      if (!verified.rowCount) throw new IntegrationError('CHATWOOT_BINDING_MISMATCH', 409);
      await integrationAudit(
        t,
        org,
        "CONNECTION_READY",
        id,
        "API inbox and signed callback configured",
      );
    });
  }
  async function mutateAgents(org: string, id: string, userIds: number[], mode: 'ADD' | 'REPLACE',
    actorId?: string, beforeMutation?: (t: TenantTransaction) => Promise<void>, expectedInboxId?: number) {
    const a = await account(org), c = await tx(org, t => readChatwootConnection(t, org, id));
    if (!c?.inbox_id || !['READY', 'DISABLED'].includes(c.status))
      throw new IntegrationError('INTEGRATION_NOT_FOUND', 404);
    if (expectedInboxId !== undefined && (c.status !== 'READY' || Number(c.inbox_id) !== expectedInboxId))
      throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
    const client = env.client(a), users = await client.agents(Number(a.account_id));
    if ((mode === 'ADD' && !userIds.length) || userIds.some(userId => !users.some(user => user.id === userId)))
      throw new IntegrationError('CHATWOOT_AGENT_NOT_IN_ACCOUNT');
    await tx(org, async t => {
      await requireActiveOrganization(t, org);
      const current = await readChatwootAccount(t, org), binding = await readChatwootConnection(t, org, id);
      if (current?.status !== 'READY' || current.credential_version !== a.credential_version
        || current.encrypted_token !== a.encrypted_token || current.account_id !== a.account_id
        || current.base_url !== a.base_url || current.destination?.revision !== a.destination?.revision
        || current.destination?.approvalStatus !== 'APPROVED' || !binding
        || binding.channel_id !== c.channel_id || binding.inbox_id !== c.inbox_id || binding.status !== c.status
        || binding.encrypted_webhook_secret !== c.encrypted_webhook_secret)
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
      await beforeMutation?.(t);
      await integrationAudit(t, org, 'INBOX_AGENTS_REQUESTED', id,
        mode === 'REPLACE' ? 'Replace inbox agents with existing account agents' : 'Assign existing account agents to inbox', actorId);
    });
    // HTTP stays outside the transaction. Revalidation fences changes observed
    // during the catalogue GET; it cannot undo a request already dispatched.
    const ids = [...new Set(userIds)];
    if (mode === 'REPLACE') await client.replaceAgents(Number(a.account_id), Number(c.inbox_id), ids);
    else await client.assignAgents(Number(a.account_id), Number(c.inbox_id), ids);
  }
  return {
    destinations,
    attendanceCatalog:attendance.catalog,
    attendanceTeamMembers:attendance.teamMembers,
    validateHumanDestination:attendance.validateTarget,
    validateGuidedHumanDestination:attendance.validateGuidedTarget,
    async status(org: string) {
      return tx(org, async (t) => {
        const { account: a, destination } = await resolveChatwootContext(t, org, env.origin);
        const connections = (
          await t.query<ConnectionRow>(
            "SELECT id,channel_id,inbox_id,name,status,last_error FROM chatwoot_connections WHERE organization_id=$1 ORDER BY created_at DESC",
            [org],
          )
        ).rows;
        const counts = (
          await t.query<{ status: string; count: string }>(
            "SELECT status,count(*)::text AS count FROM integration_jobs WHERE organization_id=$1 GROUP BY status",
            [org],
          )
        ).rows;
        const provisioning =
          (
            await t.query<NonNullable<ChatwootStatus["provisioning"]>>(
              'SELECT stage,state,last_error AS "lastError" FROM chatwoot_provisioning WHERE organization_id=$1',
              [org],
            )
          ).rows[0] ?? null;
        return {
          configured: true,
          baseUrl: destination?.baseUrl ?? null,
          managedBaseUrl: env.origin ?? null,
          destination: destination ?? null,
          externalDestinationsEnabled: destinations.enabled,
          controlEnabled: options.controlEnabled === true,
          embedEnabled: options.controlEnabled === true && options.embedEnabled === true,
          provisioningAvailable: Boolean(options.platformToken && destination?.approvalStatus === 'APPROVED' &&
            mayUsePlatformToken({ mode: destination.mode, origin: destination.baseUrl, managedOrigin: env.origin ?? null })),
          provisioning,
          account: a
            ? {
                accountId: a.account_id ? Number(a.account_id) : null,
                status: a.status,
                lastError: a.last_error,
                hasCredential: Boolean(a.encrypted_token),
                credentialVersion: a.credential_version,
                compatibility: accountCompatibility(a).state === 'READY' ? 'SUPPORTED' as const : accountCompatibility(a).state === 'UNSUPPORTED' ? 'UNSUPPORTED' as const : 'UNVERIFIED' as const,
              }
            : null,
          connections: connections.map(connectionView),
          jobs: Object.fromEntries(
            counts.map((r) => [r.status, Number(r.count)]),
          ),
        };
      });
    },
    async bindAccount(
      org: string,
      input: { accountId: number; token: string },
      actorId?: string,
    ) {
      const snapshot = await tx(org, async t => {
        await requireActiveOrganization(t, org);
        const context = await resolveChatwootContext(t, org, env.origin);
        return { ...context, destination: requireApprovedDestination(context.destination, org, env.origin) };
      });
      const client = new ChatwootClient({
        baseUrl: snapshot.destination.baseUrl,
        token: input.token,
        allowLocal: snapshot.destination.mode === 'MANAGED' && options.allowLocal === true,
        fetch: options.fetch,
      });
      await client.verifyAccount(input.accountId);
      await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        await lockChatwootDestination(t, org);
        const context = await resolveChatwootContext(t, org, env.origin);
        const destination = requireApprovedDestination(context.destination, org, env.origin);
        const current = context.account;
        if (destination.revision !== snapshot.destination.revision || destination.baseUrl !== snapshot.destination.baseUrl || destination.mode !== snapshot.destination.mode ||
          (current?.credential_version ?? 0) !== (snapshot.account?.credential_version ?? 0))
          throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
        if (
          current &&
          (current.base_url !== destination.baseUrl ||
            (current.account_id &&
              Number(current.account_id) !== input.accountId))
        )
          throw new IntegrationError("CHATWOOT_ACCOUNT_ALREADY_BOUND", 409);
        const provisioning = await t.query(
          "SELECT organization_id FROM chatwoot_provisioning WHERE organization_id=$1 AND state<>'READY'",
          [org],
        );
        if (provisioning.rowCount)
          throw new IntegrationError(
            "PROVISIONING_REQUIRES_RECONCILIATION",
            409,
          );
        await t.query(
          `INSERT INTO chatwoot_accounts(organization_id,base_url,account_id,encrypted_token,status) VALUES($1,$2,$3,$4,'READY')
          ON CONFLICT(organization_id) DO UPDATE SET account_id=$3,encrypted_token=$4,status='READY',last_error=NULL,
            credential_version=chatwoot_accounts.credential_version+1,capabilities='{}',capabilities_verified_at=NULL,updated_at=now()`,
          [
            org,
            destination.baseUrl,
            input.accountId,
            env.vault.encrypt(`${org}:chatwoot-account`, input.token),
          ],
        );
        await observeChatwootCapabilities(t, (await readChatwootAccount(t, org))!, { adminAccount: true, apiAccess: true });
        await integrationAudit(
          t,
          org,
          "ACCOUNT_BOUND",
          null,
          "Chatwoot account access verified",
          actorId,
        );
      });
      return this.status(org);
    },
    async sources(org: string) {
      return tx(org, async (t) => ({
        data: (
          await t.query(
            `
        SELECT 'instance' AS kind,i.id,i.name,'QR Code' AS label FROM instances i
        JOIN provider_accounts p ON p.organization_id=i.organization_id AND p.id=i.provider_account_id
        WHERE i.organization_id=$1 AND p.provider='BAILEYS' AND i.status NOT IN ('PROVISIONING','PROVISIONING_FAILED')
        AND NOT EXISTS(SELECT 1 FROM messaging_channels ch JOIN chatwoot_connections c ON c.organization_id=ch.organization_id AND c.channel_id=ch.id WHERE ch.organization_id=i.organization_id AND ch.instance_id=i.id)
        UNION ALL SELECT 'channel',ch.id,'Número oficial '||ch.phone_number_id,'API oficial Meta' FROM messaging_channels ch
        WHERE ch.organization_id=$1 AND ch.provider='META' AND NOT EXISTS(SELECT 1 FROM chatwoot_connections c WHERE c.organization_id=ch.organization_id AND c.channel_id=ch.id)
        ORDER BY name`,
            [org],
          )
        ).rows,
      }));
    },
    async inboxes(org: string) {
      const a = await account(org);
      return {
        data: (await env.client(a).listInboxes(Number(a.account_id)))
          .filter((i) => i.channel_type === "Channel::Api")
          .map((i) => ({
            id: i.id,
            name: i.name,
            hasWebhook: Boolean(i.webhook_url),
          })),
      };
    },
    async agents(org: string, id: string, expectedInboxId?: number) {
      const a = await account(org),
        c = await tx(org, (t) => readChatwootConnection(t, org, id));
      if (!c?.inbox_id)
        throw new IntegrationError("INTEGRATION_NOT_FOUND", 404);
      if (expectedInboxId !== undefined && (c.status !== 'READY' || Number(c.inbox_id) !== expectedInboxId))
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
      const client = env.client(a);
      const [available, assigned] = await Promise.all([
        client.agents(Number(a.account_id)),
        client.inboxAgents(Number(a.account_id), Number(c.inbox_id)),
      ]);
      return {
        data: available.map((user) => ({
          ...user,
          assigned: assigned.some((member) => member.id === user.id),
        })),
      };
    },
    async addAgents(
      org: string,
      id: string,
      userIds: number[],
      actorId?: string,
      beforeMutation?: (t: TenantTransaction) => Promise<void>,
      expectedInboxId?: number,
    ) {
      await mutateAgents(org, id, userIds, 'ADD', actorId, beforeMutation, expectedInboxId);
      return this.agents(org, id, expectedInboxId);
    },
    async replaceAgents(org: string, id: string, userIds: number[], actorId?: string,
      beforeMutation?: (t: TenantTransaction) => Promise<void>) {
      await mutateAgents(org, id, userIds, 'REPLACE', actorId, beforeMutation);
      const result = await this.agents(org, id), assigned = result.data.filter(user => user.assigned).map(user => user.id);
      if (assigned.length !== userIds.length || userIds.some(userId => !assigned.includes(userId)))
        throw new IntegrationError('CHATWOOT_AGENTS_RECONCILIATION_REQUIRED', 409);
      return result;
    },
    initialIdentity,
    async connect(
      org: string,
      input: {
        channelId?: string | undefined;
        instanceId?: string | undefined;
        inboxId?: number | undefined;
        name: string;
        replaceExistingWebhook?: boolean | undefined;
        requireIdentity?: boolean | undefined;
        expectedDestination?: ChatwootConnectionDestination | undefined;
      },
      actorId?: string,
      authentication?: AuthenticationContext | ChatwootControlPrincipal,
    ) {
      const initialPrincipal = authentication && initialIdentity ? await initialIdentity.authorize(authentication) : undefined;
      const a = await account(org);
      const expected = input.expectedDestination;
      if (expected && (expected.organizationId !== org || expected.accountId !== Number(a.account_id) ||
          expected.destinationRevision !== a.destination?.revision || expected.credentialVersion !== a.credential_version))
        throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
      const client = env.client(a);
      let channelId = input.channelId;
      if (input.instanceId) {
        if (!options.activateQr)
          throw new IntegrationError("QR_NOT_CONFIGURED", 503);
        channelId = (await options.activateQr(org, input.instanceId)).id;
      }
      if (!channelId) throw new IntegrationError("CHANNEL_REQUIRED", 400);
      const id = randomUUID();
      const connection = await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        await lockOwnershipMutations(t,org);
        if(input.inboxId&&(await t.query("SELECT 1 FROM central_cutover_operations WHERE organization_id=$1 AND inbox_id=$2 AND status NOT IN ('ROLLED_BACK','CANCELED')",[org,input.inboxId])).rowCount)
          throw new IntegrationError('CENTRAL_INBOX_CLAIMED',409);
        await lockChatwootDestination(t, org);
        const current = await readChatwootAccount(t, org);
        const destination = requireApprovedDestination(current?.destination, org, env.origin);
        if (destination.revision !== a.destination?.revision || destination.baseUrl !== a.base_url || current?.credential_version !== a.credential_version)
          throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
        if (!(await repo.findChannel(t, org, channelId!)))
          throw new IntegrationError("CHANNEL_NOT_FOUND", 404);
        // Serialize admission with local publication, binding and handoff checks.
        // The FK's KEY SHARE alone does not conflict with their channel lock.
        await lockAttendanceChannel(t, org, channelId!);
        const row = (
          await t.query<ConnectionRow>(
            `INSERT INTO chatwoot_connections(id,organization_id,channel_id,name,inbox_id) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(organization_id,channel_id) DO NOTHING RETURNING *`,
            [id, org, channelId, input.name, input.inboxId ?? null],
          )
        ).rows[0];
        if (!row) throw new IntegrationError("CONNECTION_ALREADY_EXISTS", 409);
        if (initialPrincipal) await initialIdentity!.register(t, initialPrincipal, id);
        if (input.requireIdentity) await t.query(`INSERT INTO chatwoot_connection_health(organization_id,integration_id,channel_id,identity_enforced) VALUES($1,$2,$3,true) ON CONFLICT DO NOTHING`, [org, id, channelId]);
        await integrationAudit(
          t,
          org,
          "CONNECTION_STARTED",
          id,
          "Requested API inbox binding",
          actorId,
        );
        return row;
      });
      try {
        let remote: ChatwootInbox;
        if (input.inboxId) {
          remote = await client.getInbox(Number(a.account_id), input.inboxId);
          if (remote.channel_type !== "Channel::Api")
            throw new IntegrationError("CHATWOOT_API_INBOX_REQUIRED");
          if (
            remote.webhook_url &&
            remote.webhook_url !== env.callback(connection.id) &&
            !input.replaceExistingWebhook
          )
            throw new IntegrationError(
              "CHATWOOT_WEBHOOK_REPLACEMENT_REQUIRED",
              409,
            );
          remote = await client.configureInbox(
            Number(a.account_id),
            input.inboxId,
            env.callback(connection.id),
          );
        } else
          remote = await client.createInbox(
            Number(a.account_id),
            input.name,
            env.callback(connection.id),
          );
        await rememberInbox(org, connection.id, remote, a);
      } catch (failure) {
        const uncertain =
          !(failure instanceof IntegrationError) &&
          (!(failure instanceof ChatwootError) || failure.uncertain);
        const code =
          failure instanceof IntegrationError ||
          failure instanceof ChatwootError
            ? failure.code
            : "CHATWOOT_CONFIGURATION_UNKNOWN";
        await tx(org, (t) =>
          t
            .query(
              "UPDATE chatwoot_connections SET status=$3,last_error=$4,updated_at=now() WHERE organization_id=$1 AND id=$2",
              [org, id, uncertain ? "UNKNOWN" : "FAILED", code],
            )
            .then(() => undefined),
        );
        throw failure;
      }
      if (initialPrincipal) await initialIdentity!.created(initialPrincipal, connection.id);
      return this.status(org);
    },
    async reconcileConnection(org: string, id: string) {
      const a = await account(org),
        client = env.client(a);
      const c = await tx(org, async t => {await physicalMutation(t,org,id);return readChatwootConnection(t,org,id);});
      if (!c) throw new IntegrationError("INTEGRATION_NOT_FOUND", 404);
      const matches = (await client.listInboxes(Number(a.account_id))).filter(
        (i) => i.webhook_url === env.callback(id),
      );
      if (matches.length !== 1)
        throw new IntegrationError(
          "CHATWOOT_INBOX_RECONCILIATION_REQUIRED",
          409,
        );
      await rememberInbox(
        org,
        id,
        await client.getInbox(Number(a.account_id), matches[0]!.id),
        a,
      );
      return this.status(org);
    },
    async retryConnection(
      org: string,
      id: string,
      replaceExistingWebhook: boolean,
      actorId?: string,
    ) {
      const a = await account(org),
        client = env.client(a);
      const c = await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        await physicalMutation(t,org,id);
        const row = (
          await t.query<ConnectionRow>(
            "UPDATE chatwoot_connections SET status='PENDING',updated_at=now() WHERE organization_id=$1 AND id=$2 AND status='FAILED' RETURNING *",
            [org, id],
          )
        ).rows[0];
        if (!row)
          throw new IntegrationError(
            "CHATWOOT_INBOX_RECONCILIATION_REQUIRED",
            409,
          );
        await integrationAudit(
          t,
          org,
          "CONNECTION_RETRIED",
          id,
          "Operator requested configuration retry",
          actorId,
        );
        return row;
      });
      try {
        let remote: ChatwootInbox;
        if (c.inbox_id) {
          const existing = await client.getInbox(
            Number(a.account_id),
            Number(c.inbox_id),
          );
          if (existing.channel_type !== "Channel::Api")
            throw new IntegrationError("CHATWOOT_API_INBOX_REQUIRED");
          if (
            existing.webhook_url &&
            existing.webhook_url !== env.callback(id) &&
            !replaceExistingWebhook
          )
            throw new IntegrationError(
              "CHATWOOT_WEBHOOK_REPLACEMENT_REQUIRED",
              409,
            );
          remote = await client.configureInbox(
            Number(a.account_id),
            Number(c.inbox_id),
            env.callback(id),
          );
        } else
          remote = await client.createInbox(
            Number(a.account_id),
            c.name,
            env.callback(id),
          );
        await rememberInbox(org, id, remote, a);
      } catch (failure) {
        const uncertain =
          !(failure instanceof IntegrationError) &&
          (!(failure instanceof ChatwootError) || failure.uncertain);
        const code =
          failure instanceof IntegrationError ||
          failure instanceof ChatwootError
            ? failure.code
            : "CHATWOOT_CONFIGURATION_UNKNOWN";
        await tx(org, (t) =>
          t.query(
            "UPDATE chatwoot_connections SET status=$3,last_error=$4,updated_at=now() WHERE organization_id=$1 AND id=$2",
            [org, id, uncertain ? "UNKNOWN" : "FAILED", code],
          ),
        );
        throw failure;
      }
      return this.status(org);
    },
    async removeUnusedConnection(org:string,id:string,actorId?:string){
      try {await tx(org,async t=>{
        await requireActiveOrganization(t,org);
        const row=(await t.query<{status:string}>('SELECT status FROM chatwoot_connections WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
        if(!row)throw new IntegrationError('INTEGRATION_NOT_FOUND',404);
        if(!['DISABLED','FAILED'].includes(row.status))throw new IntegrationError('INTEGRATION_PAUSE_REQUIRED',409);
        // Referenced bindings cannot be deleted: conversations, messages, jobs and control grants retain their FK.
        await t.query('DELETE FROM chatwoot_connections WHERE organization_id=$1 AND id=$2',[org,id]);
        await integrationAudit(t,org,'UNUSED_CONNECTION_REMOVED',id,'Removed unused local binding; remote inbox preserved',actorId);
      });}catch(error){if((error as {code?:string}).code==='23503')throw new IntegrationError('INTEGRATION_HAS_HISTORY',409);throw error;}
      return {ok:true};
    },
    async setEnabled(
      org: string,
      id: string,
      enabled: boolean,
      actorId?: string,
    ) {
      await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        await physicalMutation(t,org,id);
        const c = await readChatwootConnection(t, org, id);
        if (!c) throw new IntegrationError("INTEGRATION_NOT_FOUND", 404);
        if (enabled && (!c.inbox_id || !c.encrypted_webhook_secret))
          throw new IntegrationError("CHATWOOT_WEBHOOK_NOT_READY", 409);
        await t.query(
          "UPDATE chatwoot_connections SET status=$3,updated_at=now() WHERE organization_id=$1 AND id=$2",
          [org, id, enabled ? "READY" : "DISABLED"],
        );
        await integrationAudit(
          t,
          org,
          enabled ? "CONNECTION_RESUMED" : "CONNECTION_PAUSED",
          id,
          "Operator changed integration state",
          actorId,
        );
      });
      return this.status(org);
    },
    async ingest(
      id: string,
      raw: Buffer,
      timestamp: string | undefined,
      signature: string | undefined,
    ) {
      const org = await options.resolveIntegration(id);
      if (!org) throw new IntegrationError("INVALID_WEBHOOK_SIGNATURE", 401);
      const central=await tx(org,async t=>(await t.query(`SELECT 1 FROM chatwoot_connections c JOIN messaging_channels m
        ON m.organization_id=c.organization_id AND m.id=c.channel_id WHERE c.organization_id=$1 AND c.id=$2 AND m.transport='CENTRAL_TRANSPORT'`,[org,id])).rowCount!==0);
      if(central){
        try {
          await createChatwootRuntimeIngress({transact:tx,secrets:env.vault,resolveIntegration:async incomingId=>incomingId===id?org:null})
            .receive({integrationId:id,raw,timestamp,signature});
        }catch(error){
          if(error instanceof IntegrationError)throw error;
          const code=error instanceof Error?error.message:'CENTRAL_EVENT_INVALID';
          if(code==='CENTRAL_SIGNATURE_INVALID')throw new IntegrationError(code,401);
          if(code==='CENTRAL_CONTEXT_CHANGED'||code==='CENTRAL_BINDING_NOT_READY'||code==='CENTRAL_BINDING_NOT_FOUND')throw new IntegrationError(code,409);
          throw new IntegrationError('CENTRAL_EVENT_INVALID',400);
        }
        return;
      }
      const acceptance=await tx(org, async (t) => {
        const c = await readChatwootConnection(t, org, id),
          a = await readChatwootAccount(t, org);
        if (!c?.encrypted_webhook_secret || !c.inbox_id || !a?.account_id)
          throw new IntegrationError("INVALID_WEBHOOK_SIGNATURE", 401);
        const secret = env.vault.decrypt(
          `${org}:chatwoot-webhook:${id}`,
          c.encrypted_webhook_secret,
        );
        if (!verifyChatwootSignature(secret, raw, timestamp, signature))
          throw new IntegrationError("INVALID_WEBHOOK_SIGNATURE", 401);
        let payload: unknown;
        try {
          payload = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(raw),
          );
        } catch {
          throw new IntegrationError("INVALID_WEBHOOK_PAYLOAD", 400);
        }
        if(!a.destination)throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED',409);
        if(payload&&typeof payload==='object'&&'event' in payload&&payload.event==='jrc_human_accepted'){
          if(!options.jadeReopen||options.jadeReopen.scope.organizationId!==org||options.jadeReopen.scope.integrationId!==id)return;
          return {account:a,connection:c,payload};
        }
        const observation=await recordChatwootAttendanceEvent(t,{organizationId:org,channelId:c.channel_id,integrationId:id,
          destinationRevision:a.destination.revision,credentialRevision:a.credential_version,accountId:Number(a.account_id),inboxId:Number(c.inbox_id)},payload,guardDirectSource(options,id),{willObserveSignedCallback:true,groupRepliesPaused:options.groupPausedOrganizations?.has(org)===true});
        if(!observation.observationId)return;
        await observeChatwootCapabilities(t, a, { signedCallback: true });
        await t.query(`INSERT INTO chatwoot_connection_health(organization_id,integration_id,channel_id,callback_verified_at,callback_destination_revision,callback_credential_version)
          VALUES($1,$2,$3,now(),$4,$5) ON CONFLICT(organization_id,integration_id) DO UPDATE SET
          callback_verified_at=now(),callback_destination_revision=$4,callback_credential_version=$5`, [org, id, c.channel_id, a.destination?.revision ?? null, a.credential_version]);
      });
      if(acceptance&&options.jadeReopen)await consumeJadeHumanAccepted(options.jadeReopen,acceptance,{
        transact:tx,client:env.client,validateTarget:attendance.validateTarget,
      });
    },
    async jobsSummary(org:string){
      return tx(org,t=>readDeliverySummary(t,org));
    },
    async jobs(org: string, searchId?: string) {
      return tx(org, async (t) => ({
        data: (
          await t.query(
            `SELECT id,integration_id AS "integrationId",kind,coalesce(payload->>'historical'='true',false) AS historical,status,attempts,last_error AS "lastError",failure_diagnostic AS "failureDiagnostic",payload->>'operation' AS operation,message_id AS "messageId",created_at AS "createdAt",updated_at AS "updatedAt"
        FROM integration_jobs WHERE organization_id=$1
        ${searchId ? 'AND (id=$2::uuid OR message_id=$2::uuid)' : ''}
        ORDER BY created_at DESC,id DESC LIMIT 100`,
            searchId ? [org, searchId] : [org],
          )
        ).rows.map((row) => ({
          ...row,
          failureDiagnostic:readJobFailureDiagnostic(row.failureDiagnostic),
          createdAt: new Date(row.createdAt).toISOString(),
          updatedAt: new Date(row.updatedAt).toISOString(),
        })),
      }));
    },
    async retryJob(org: string, id: string, reason: string, actorId?: string) {
      await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        const result = await t.query(
          `UPDATE integration_jobs SET status=CASE WHEN payload->>'historical'='true' THEN 'HISTORY_PENDING' ELSE 'PENDING' END,attempts=0,available_at=now(),last_error=NULL,updated_at=now()
          WHERE organization_id=$1 AND id=$2 AND status='FAILED' RETURNING id,message_id`,
          [org, id],
        );
        if (!result.rowCount)
          throw new IntegrationError("JOB_REQUIRES_RECONCILIATION", 409);
        const terminal=await readTerminalInboundMedia(t,org,id);
        if(terminal?.possible_effect)throw new IntegrationError("JOB_REQUIRES_RECONCILIATION",409);
        if(!terminal)await t.query(
          `UPDATE messaging_media SET status='PENDING',attempts=0,available_at=now(),last_error=NULL,updated_at=now() WHERE organization_id=$1 AND status='FAILED' AND storage_backend='INLINE_V1' AND private_object_id IS NULL AND id IN (SELECT media_id FROM messaging_messages WHERE organization_id=$1 AND id=$2)`,
          [org, result.rows[0]?.message_id],
        );
        await integrationAudit(t, org, "JOB_RETRIED", id, reason, actorId);
      });
      return { ok: true as const };
    },
    async reconcileJob(
      org: string,
      id: string,
      reason: string,
      remoteId?: number,
      actorId?: string,
      receiptReadTimeoutMs?: number,
    ) {
      const context = await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        const job = (
          await t.query<{
            id: string;
            integration_id: string;
            message_id: string;
            kind: string;
            status: string;
            payload: Record<string, unknown>;
          }>(
            "SELECT * FROM integration_jobs WHERE organization_id=$1 AND id=$2 AND status='UNKNOWN'",
            [org, id],
          )
        ).rows[0];
        if (!job || job.kind !== "MIRROR_MESSAGE")
          throw new IntegrationError("JOB_REQUIRES_RECONCILIATION", 409);
        const a = await readChatwootAccount(t, org),
          c = await readChatwootConnection(t, org, job.integration_id);
        if (!a || !c?.inbox_id)
          throw new IntegrationError("INTEGRATION_NOT_FOUND", 404);
        const contact = (
          await t.query<{ external_id:string|null;conversation_id:string;recipient_kind:string;provider_scope:string|null;instance_id:string|null }>(
            `SELECT contact.external_id,conversation.id AS conversation_id,conversation.recipient_kind,m.provider_scope,ch.instance_id FROM messaging_messages m
          JOIN messaging_conversations conversation ON conversation.organization_id=m.organization_id AND conversation.id=m.conversation_id
          JOIN messaging_channels ch ON ch.organization_id=m.organization_id AND ch.id=m.channel_id
          LEFT JOIN messaging_contacts contact ON contact.organization_id=conversation.organization_id AND contact.id=conversation.contact_id
          WHERE m.organization_id=$1 AND m.id=$2 AND m.channel_id=$3`,
            [org, job.message_id,c.channel_id],
          )
        ).rows[0];
        if (!contact)
          throw new IntegrationError("INTEGRATION_MESSAGE_NOT_FOUND", 404);
        return { job, a, c, contact };
      });
      const { job, a, c, contact } = context,
        client = env.client(a),
        accountId = Number(a.account_id),
        inboxId = Number(c.inbox_id);
      const patch: Record<string, unknown> = {};
      // Keep the recovery marker private. An older API can still list the job,
      // and an older worker sees an unresolved operation it cannot dispatch.
      const marker=job.payload.preDispatchRecovery;
      const recoveredOriginal=job.payload.operation==null&&job.payload.requiresNativeReceipt===true&&
        typeof marker==='object'&&marker!==null&&'operation' in marker&&marker.operation==='RECOVER_PRE_DISPATCH';
      const operation=recoveredOriginal?'RECOVER_PRE_DISPATCH':job.payload.operation;
      let nativeProof:LiveIngressProof|undefined;
      const assertNativeProof=async(t:TenantTransaction,proof:LiveIngressProof)=>{
        await assertChatwootMirrorContext(t,a,c,contact.instance_id);
        if(proof.organization_id!==org||proof.integration_id!==c.id||proof.instance_id!==contact.instance_id
          ||proof.destination_revision!==a.destination?.revision||proof.account_id!==accountId||proof.inbox_id!==inboxId
          ||proof.credential_revision!==a.credential_version||proof.base_url!==a.base_url
          ||proof.broker_message_id!==job.message_id||proof.conversation_id!==job.payload.conversationId)
          throw new IntegrationError('CHATWOOT_LIVE_CONTEXT_CHANGED',409);
        const attempt=(await t.query<{state:string;remote_message_id:string|null}>(`SELECT state,remote_message_id FROM chatwoot_mirror_attempts
          WHERE organization_id=$1 AND id=$2 AND job_id=$3 AND integration_id=$4 AND channel_id=$5
            AND destination_revision=$6 AND account_id=$7 AND inbox_id=$8 AND message_id=$9 AND conversation_id=$10
            AND remote_conversation_id=$11 AND state IN('DISPATCHED','UNKNOWN','CONFIRMED') FOR UPDATE`,
          [org,proof.attempt_id,id,c.id,c.channel_id,proof.destination_revision,accountId,inboxId,job.message_id,
            contact.conversation_id,proof.conversation_id])).rows[0];
        if(!attempt)throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_REQUIRED',409);
        if(contact.recipient_kind==='GROUP'){
          if(!options.groupPolicy||job.payload.operation!=='GROUP_SEND_MESSAGE')throw new IntegrationError('GROUP_CENTRAL_SCOPE_CHANGED',409);
          await lockAttendanceChannel(t,org,c.channel_id);
          const group=await readGroupCentralSnapshot(t,{organizationId:org,channelId:c.channel_id,conversationId:contact.conversation_id,
            incomingMessageId:proof.broker_message_id,
            expectedWebhookBinding:await currentGroupWebhookBinding(t,org,c.channel_id,options.groupPolicy),
            ...(contact.provider_scope?{providerScope:contact.provider_scope}:{})},options.humanGroupIngressOrganizations);
          const map=group?await readGroupRemoteMap(t,group):null;
          if(!group||!map||group.envelope.scopeKey!==job.payload.groupScopeKey||group.scope.integrationId!==c.id
            ||group.credentialRevision!==proof.credential_revision||group.accountId!==accountId||group.inboxId!==inboxId
            ||Number(map.remote_conversation_id)!==proof.conversation_id)
            throw new IntegrationError('GROUP_CENTRAL_SCOPE_CHANGED',409);
        }else if(operation!=='SEND_MESSAGE'&&!(recoveredOriginal&&contact.recipient_kind==='INDIVIDUAL'))
          throw new IntegrationError('CHATWOOT_LIVE_CONTEXT_CHANGED',409);
        return attempt;
      };
      switch (operation) {
        case "CREATE_CONTACT": {
          if(!contact.external_id)throw new IntegrationError('CHATWOOT_CONTACT_NOT_CONFIRMED',409);
          const found = await client.findContact(
            accountId,
            contact.external_id,
          );
          if (!found)
            throw new IntegrationError("CHATWOOT_CONTACT_NOT_CONFIRMED", 409);
          patch.contactId = found;
          break;
        }
        case "LINK_CONTACT": {
          const found = await client.contact(
            accountId,
            Number(job.payload.contactId),
          );
          if (found.phone_number?.replace(/\D/g, "") !== contact.external_id)
            throw new IntegrationError("CHATWOOT_CONTACT_NOT_CONFIRMED", 409);
          const inbox = found.contact_inboxes.filter(
            (i) => i.inbox.id === inboxId,
          );
          if (inbox.length !== 1)
            throw new IntegrationError("CHATWOOT_CONTACT_NOT_CONFIRMED", 409);
          patch.sourceId = inbox[0]!.source_id;
          break;
        }
        case "CREATE_CONVERSATION": {
          if (!remoteId)
            throw new IntegrationError(
              "CHATWOOT_CONVERSATION_ID_REQUIRED",
              409,
            );
          const found = await client.conversation(accountId, remoteId);
          if (
            found.account_id !== accountId ||
            found.inbox_id !== inboxId ||
            found.meta.sender.id !== Number(job.payload.contactId) ||
            found.meta.sender.phone_number?.replace(/\D/g, "") !==
              contact.external_id
          )
            throw new IntegrationError("CHATWOOT_CONVERSATION_MISMATCH", 409);
          patch.conversationId = found.id;
          break;
        }
        case 'GROUP_SEND_MESSAGE':
        case 'RECOVER_PRE_DISPATCH':
        case "SEND_MESSAGE": {
          if(job.payload.mirrorProtocol===LIVE_INGRESS_PROTOCOL){
            const parsed=liveIngressProofSchema.safeParse(job.payload.liveIngressProof);
            if(!parsed.success)throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_REQUIRED',409);
            const proof=parsed.data;
            await tx(org,t=>assertNativeProof(t,proof));
            const receiptClient=receiptReadTimeoutMs===undefined?client:client.withRequestTimeout(receiptReadTimeoutMs);
            const receipt=await receiptClient.liveIngress().receipt(accountId,inboxId,proof);
            if(!receipt)throw new IntegrationError('CHATWOOT_LIVE_RECEIPT_NOT_FOUND',409);
            if(proof.receipt_id!==undefined&&proof.receipt_id!==receipt.receipt_id)
              throw new IntegrationError('CHATWOOT_LIVE_RECEIPT_ID_CHANGED',409);
            nativeProof={...proof,receipt_id:receipt.receipt_id};
            if(receipt.state!=='PERSISTED'){
              if(proof.receipt_id===undefined)await tx(org,async t=>{
                await assertNativeProof(t,proof);
                const pinned=await t.query(`UPDATE integration_jobs SET payload=payload||$4::jsonb,updated_at=now()
                  WHERE organization_id=$1 AND id=$2 AND status='UNKNOWN' AND payload=$3::jsonb RETURNING id`,
                  [org,id,JSON.stringify(job.payload),JSON.stringify({liveIngressProof:nativeProof})]);
                if(!pinned.rowCount)throw new IntegrationError('JOB_REQUIRES_RECONCILIATION',409);
              });
              throw new IntegrationError('CHATWOOT_LIVE_CUSTODY_PENDING',409);
            }
            if(remoteId!==undefined&&remoteId!==receipt.message_id)throw new IntegrationError('CHATWOOT_MESSAGE_NOT_CONFIRMED',409);
            patch.remoteMessageId=receipt.message_id;patch.liveIngressProof=nativeProof;
            break;
          }
          if(operation==='GROUP_SEND_MESSAGE'||operation==='RECOVER_PRE_DISPATCH'||job.payload.liveIngressProof!==undefined)
            throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_REQUIRED',409);
          // An editable marker is not proof of a Broker POST. New attempts require its persisted response ID.
          const evidence=await tx(org,async t=>(await t.query<{state:string;remote_message_id:string|null}>(`SELECT state,remote_message_id FROM chatwoot_mirror_attempts
            WHERE organization_id=$1 AND job_id=$2 AND integration_id=$3 AND destination_revision=$4 AND account_id=$5 AND inbox_id=$6
              AND remote_conversation_id=$7 ORDER BY created_at DESC`,[org,id,c.id,a.destination?.revision,accountId,inboxId,job.payload.conversationId])).rows);
          if(evidence.length){
            const confirmed=evidence.find(attempt=>attempt.state==='CONFIRMED'&&attempt.remote_message_id!==null);
            if(!confirmed||remoteId!==undefined&&Number(confirmed.remote_message_id)!==remoteId)
              throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_REQUIRED',409);
            patch.remoteMessageId=Number(confirmed.remote_message_id);
            break;
          }
          const found = await client.findBrokerMessage(
            accountId,
            Number(job.payload.conversationId),
            job.message_id,
            remoteId,
          );
          if (!found)
            throw new IntegrationError("CHATWOOT_MESSAGE_NOT_CONFIRMED", 409);
          patch.remoteMessageId = found;
          break;
        }
        case "UPDATE_STATUS":
          break; // Status PATCH is idempotent and can be repeated.
        default:
          throw new IntegrationError("JOB_REQUIRES_RECONCILIATION", 409);
      }
      await tx(org, async (t) => {
        await requireActiveOrganization(t, org);
        // Remote reads prove only the captured destination/account/inbox. Hold
        // the configuration rows until settlement so a concurrent remapping or
        // revocation cannot make that evidence apply to a different consumer.
        // HTTP stays outside this transaction; UNKNOWN is preserved on conflict.
        await lockChatwootDestination(t, org);
        await t.query('SELECT organization_id FROM chatwoot_destinations WHERE organization_id=$1 FOR SHARE', [org]);
        await t.query('SELECT organization_id FROM chatwoot_accounts WHERE organization_id=$1 FOR SHARE', [org]);
        await t.query('SELECT id FROM chatwoot_connections WHERE organization_id=$1 AND id=$2 FOR SHARE', [org, c.id]);
        const currentAccount = await readChatwootAccount(t, org);
        const currentConnection = await readChatwootConnection(t, org, c.id);
        if (!currentAccount || currentAccount.status !== 'READY'
          || currentAccount.credential_version !== a.credential_version
          || currentAccount.encrypted_token !== a.encrypted_token
          || currentAccount.account_id !== a.account_id || currentAccount.base_url !== a.base_url
          || currentAccount.destination?.revision !== a.destination?.revision
          || currentAccount.destination?.baseUrl !== a.destination?.baseUrl
          || currentAccount.destination?.mode !== a.destination?.mode
          || currentAccount.destination?.approvalStatus !== 'APPROVED'
          || !currentConnection || currentConnection.channel_id !== c.channel_id
          || currentConnection.inbox_id !== c.inbox_id || currentConnection.status !== c.status
          || currentConnection.encrypted_webhook_secret !== c.encrypted_webhook_secret)
          throw new IntegrationError('CHATWOOT_CONTEXT_CHANGED', 409);
        const result = await t.query(
          `UPDATE integration_jobs SET status=CASE WHEN payload->>'historical'='true' THEN 'HISTORY_PENDING' ELSE 'PENDING' END,payload=payload||$3::jsonb,last_error=NULL,available_at=now(),updated_at=now()
          WHERE organization_id=$1 AND id=$2 AND status='UNKNOWN' AND integration_id=$4 AND message_id=$5
            AND kind=$6 AND payload=$7::jsonb RETURNING id`,
          [org, id, JSON.stringify(patch), job.integration_id, job.message_id, job.kind, JSON.stringify(job.payload)],
        );
        if (!result.rowCount)
          throw new IntegrationError("JOB_REQUIRES_RECONCILIATION", 409);
        if(nativeProof){
          const attempt=await assertNativeProof(t,nativeProof);
          if(attempt.remote_message_id!==null&&Number(attempt.remote_message_id)!==patch.remoteMessageId)
            throw new IntegrationError('CHATWOOT_MIRROR_EVIDENCE_CONFLICT',409);
          const scope:ChatwootObservationScope={organizationId:org,channelId:c.channel_id,integrationId:c.id,
            destinationRevision:nativeProof.destination_revision,credentialRevision:nativeProof.credential_revision,accountId,inboxId};
          await confirmChatwootMirrorAttempt(t,scope,{attemptId:nativeProof.attempt_id,remoteMessageId:patch.remoteMessageId as number});
        }
        await integrationAudit(t, org, "JOB_RECONCILED", id, reason, actorId);
      });
      return { ok: true as const };
    },
  };
}
export type ChatwootService = ReturnType<typeof createChatwootService>;
