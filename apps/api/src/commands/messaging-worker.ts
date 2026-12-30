import {centralTurnPolicy} from '../modules/messaging/central-turn.js';
import {createEvolutionFleetRuntime} from '../modules/evolution-fleet/runtime.js';
import {createCentralCatalogMaintenance} from './central-catalog-maintenance.js';
import {createInteractiveTurns,interactiveReady,mirrorReady,singleTurn} from './branef-interactive.js';
import { pathToFileURL } from "node:url";
import { createFlowService } from '../modules/flows/service.js';
import { createHash } from "node:crypto";
import { createIntegrationRuntime, loadIntegrationConfig, mirrorTransportReviewRules } from "../modules/integrations/runtime.js";
import {createChatwootWorker,individualMirrorTargetsSchema,liveMirrorTargetSchema} from '../modules/integrations/chatwoot-worker.js';
import { recoverPrivateMedia } from "../modules/messaging/private-media-worker.js";
import { setTimeout } from "node:timers/promises";
import { Client, Pool } from "pg";
import { loadDatabasePoolBudget } from '../db/pool-budget.js';
import { z } from "zod";
import { withOrganizationTransaction } from "../db/tenant-transaction.js";
import { createPostgresMessagingRepository } from "../modules/messaging/repository.js";
import {
  createMetaClientResolver,
  createTypebotClientResolver,
} from "../modules/messaging/credentials.js";
import { createMessagingWorker } from "../modules/messaging/worker.js";
import { verifyPartnerTransport } from "../modules/messaging/meta-partner-graph.js";
import { createMetaOnboardingService } from "../modules/meta-onboarding/service.js";
import { writeFile } from "node:fs/promises";
import { EvolutionProviderAdapter, ProviderRegistry } from '@jrc/providers';
import { createInstanceService } from '../modules/instances/service.js';
import { createPostgresInstanceRepository } from '../modules/instances/repository.js';
import { writeTenantAudit } from '../modules/audit/audit.js';
import { createChatwootControlAuth } from '../modules/integrations/chatwoot-control-auth.js';
import { createMessagingMembershipResolver } from '../modules/messaging/membership.js';
import { createEventRouter } from '../modules/automations/service.js';
import { automationRuntimeEnabled } from '../modules/automations/availability.js';
import { createPostgresAutomationRepository } from '../modules/automations/repository.js';
import { recordHeartbeat, workerInstanceId } from '../modules/observability/service.js';
import { createWorkerHeartbeat } from './worker-heartbeat.js';

export function loadWorkerConfig(environment: NodeJS.ProcessEnv) {
  const databaseUrl = z.string().url().parse(environment.DATABASE_URL);
  if (new URL(databaseUrl).username !== "jrc_app")
    throw new Error("WORKER_REQUIRES_APP_ROLE");
  const mode = z
    .enum(["allowlist", "automatic"])
    .parse(environment.MESSAGING_WORKER_MODE || "allowlist");
  const shards = z.coerce
    .number()
    .int()
    .min(1)
    .max(128)
    .parse(environment.MESSAGING_WORKER_SHARDS || 1);
  const shard = z.coerce
    .number()
    .int()
    .min(0)
    .max(shards - 1)
    .parse(environment.MESSAGING_WORKER_SHARD || 0);
  const organizations =
    mode === "automatic"
      ? []
      : z
          .array(z.string().uuid())
          .min(1)
          .max(1000)
          .parse(
            (environment.MESSAGING_WORKER_ORGANIZATIONS ?? "")
              .split(",")
              .map((value) => value.trim()),
          );
  const lane=z.enum(['all','live-mirrors','individual-mirrors']).default('all').parse(environment.MESSAGING_WORKER_LANE);
  if(lane!=='all' && (mode!=='allowlist'||organizations.length!==1||shards!==1))
    throw new Error('LIVE_MIRROR_WORKER_REQUIRES_SINGLE_ORGANIZATION');
  const mirrorTarget=lane==='live-mirrors'
    ? liveMirrorTargetSchema.parse(JSON.parse(environment.MESSAGING_WORKER_MIRROR_TARGET_JSON??'null')):undefined;
  if(mirrorTarget&&mirrorTarget.organizationId!==organizations[0])throw new Error('LIVE_MIRROR_WORKER_TENANT_MISMATCH');
  const mirrorTargets=lane==='individual-mirrors'
    ? individualMirrorTargetsSchema.parse(JSON.parse(environment.MESSAGING_WORKER_MIRROR_TARGETS_JSON??'null')) : undefined;
  if(mirrorTargets && mirrorTargets[0]!.organizationId!==organizations[0])throw new Error('LIVE_MIRROR_WORKER_TENANT_MISMATCH');
  return {
    databaseUrl,
    mode,
    shard,
    shards,
    organizations: [...new Set(organizations)],
    lane,
    mirrorTarget,
    ...(mirrorTargets ? {mirrorTargets} : {}),
  };
}

export function belongsToWorkerShard(
  org: string,
  shard: number,
  shards: number,
): boolean {
  return (
    createHash("sha256").update(org).digest().readUInt32BE(0) % shards === shard
  );
}
async function pollMirrors(poll:()=>Promise<number>,environment:NodeJS.ProcessEnv,watch:boolean,signal:AbortSignal){
  let idleDelay=1000;
  do {
    let processed=0;
    try {
      processed=await poll();
      if(environment.WORKER_HEARTBEAT_FILE)await writeFile(environment.WORKER_HEARTBEAT_FILE,String(Date.now()),{mode:0o600});
    }catch(error){
      if(!watch)throw error;
      process.stderr.write('LIVE_MIRROR_WORKER_TICK_FAILED\n');
    }
    const delay=processed?100:idleDelay;
    idleDelay=processed?1000:Math.min(8000,idleDelay*2);
    if(watch&&!signal.aborted)
      await setTimeout(delay,undefined,{signal:signal}).catch(()=>undefined);
  }while(watch&&!signal.aborted);
}

/** The discovery function returns only bounded organization IDs; all work still uses tenant RLS. */
export async function runMessagingWorker(
  environment: NodeJS.ProcessEnv = process.env,
  watch = false,
  queueSnapshot = false,
  preDispatch?:'preview'|'apply',
): Promise<void> {
  const config = loadWorkerConfig(environment);
  const centralMode=centralTurnPolicy(environment,watch);
  if(queueSnapshot&&(config.lane!=='live-mirrors'||watch))throw new Error('MIRROR_QUEUE_SNAPSHOT_REQUIRES_SCOPED_ONE_SHOT');
  if(preDispatch&&(config.lane!=='live-mirrors'||watch||queueSnapshot))throw new Error('PRE_DISPATCH_REQUIRES_SCOPED_ONE_SHOT');
  if(config.lane==='individual-mirrors'){
    const targets=config.mirrorTargets!;
    // Only the receiver configuration crosses this boundary. The lane has no provider, bot or outbound dispatcher.
    const {chatwoot}=loadIntegrationConfig({
      NODE_ENV:environment.NODE_ENV,CHATWOOT_BASE_URL:environment.CHATWOOT_BASE_URL,
      CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED:environment.CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED,
      INTEGRATION_ENCRYPTION_KEY:environment.INTEGRATION_ENCRYPTION_KEY,PUBLIC_ORIGIN:environment.PUBLIC_ORIGIN,
    });
    if(!chatwoot)throw new Error('LIVE_MIRROR_WORKER_REQUIRES_CHATWOOT');
    const pool=new Pool({connectionString:config.databaseUrl,...loadDatabasePoolBudget(environment,'MESSAGING_WORKER'),statement_timeout:30000});
    const shutdown=new AbortController(),stop=()=>shutdown.abort();
    process.once('SIGTERM',stop);
    process.once('SIGINT',stop);
    try{
      const worker=createChatwootWorker({...chatwoot,...mirrorTransportReviewRules(environment),
        transact:(org,work)=>withOrganizationTransaction(pool,org,work),
        resolveIntegration:async id=>targets.find(target=>target.integrationId===id)?.organizationId});
      await pollMirrors(worker.individualMirrorLane(targets),environment,watch,shutdown.signal);
    }finally{
      process.off('SIGTERM',stop);
      process.off('SIGINT',stop);
      await pool.end();
    }
    return;
  }
  const heartbeatInstanceId=workerInstanceId();
  const controlEnabled = config.lane==='all' && z.enum(['true', 'false']).default('false').parse(environment.CHATWOOT_CONTROL_ENABLED) === 'true';
  const controlConfig = controlEnabled ? {
    authUrl: z.url().parse(environment.AUTH_DATABASE_URL), hmacSecret: z.string().min(32).parse(environment.API_KEY_HMAC_SECRET),
    baseUrl: z.url().parse(environment.EVOLUTION_BASE_URL), apiKey: z.string().min(32).parse(environment.EVOLUTION_API_KEY),
  } : undefined;
  if (controlConfig && new URL(controlConfig.authUrl).username !== 'jrc_auth') throw new Error('CONTROL_WORKER_REQUIRES_AUTH_ROLE');
  const resolveTypebotClient = createTypebotClientResolver(environment);
  const pool = new Pool({
    connectionString: config.databaseUrl,
    ...loadDatabasePoolBudget(environment, 'MESSAGING_WORKER'),
    statement_timeout: 30_000,
  });
  const heartbeat = createWorkerHeartbeat(org =>
    withOrganizationTransaction(pool, org, tx => recordHeartbeat(tx, org, 'MESSAGING_WORKER', heartbeatInstanceId)),
  );
  const metaOnboarding = createMetaOnboardingService({
    environment,
    transact: (organizationId, operation) =>
      withOrganizationTransaction(pool, organizationId, operation),
  });
  const resolveMetaClient = createMetaClientResolver(
    environment,
    metaOnboarding.resolveCredential,
    verifyPartnerTransport,
  );
  const authPool = controlConfig ? new Pool({ connectionString: controlConfig.authUrl, ...loadDatabasePoolBudget(environment, 'MESSAGING_AUTH'), statement_timeout: 30_000 }) : undefined;
  const control = controlConfig && authPool ? (() => {
    const transact = <T>(org: string, work: Parameters<typeof withOrganizationTransaction<T>>[2]) => withOrganizationTransaction(pool, org, work);
    const fleet=createEvolutionFleetRuntime(environment,transact);
    const engine = fleet.provider;
    return {
      auth: createChatwootControlAuth({ enabled: true, hmacSecret: controlConfig.hmacSecret, transact,
        managedOrigin: environment.CHATWOOT_BASE_URL ? new URL(environment.CHATWOOT_BASE_URL).origin : undefined,
        resolveCurrentRole: createMessagingMembershipResolver(authPool) }),
      instances: createInstanceService({ repository: createPostgresInstanceRepository(), providers: new ProviderRegistry([engine], [['BAILEYS', engine]]),
        runInOrganizationTransaction: transact, writeAudit: writeTenantAudit,guardOperation:fleet.guardOperation }),
    };
  })() : undefined;
  const integrations = createIntegrationRuntime(
    environment,
    pool,
    resolveMetaClient,
    control,
  );
  const shutdown = new AbortController();
  let stopListening:(()=>Promise<void>)|undefined;
  let interactive:ReturnType<typeof createInteractiveTurns>|undefined;
  let mirrorTurns:ReturnType<typeof createInteractiveTurns>|undefined;
  const catalogMaintenance=createCentralCatalogMaintenance({
    signal:shutdown.signal,
    loadPage:async(after,limit)=>config.mode==='automatic'
      ? (await pool.query<{organization_id:string}>('SELECT * FROM messaging_worker_organizations($1,$2)',[after,limit])).rows.map(row=>row.organization_id)
      : config.organizations.slice(after?config.organizations.indexOf(after)+1:0,(after?config.organizations.indexOf(after)+1:0)+limit),
    refresh:async org=>{await integrations.refreshCentralGroupCatalogs?.(org);},
    belongsToShard:org=>belongsToWorkerShard(org,config.shard,config.shards),
    onError:()=>{process.stderr.write('CENTRAL_GROUP_CATALOG_REFRESH_FAILED\n');},
  });
  const stop = () => shutdown.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    if(config.lane==='live-mirrors'){
      if(!integrations.chatwootWorker)throw new Error('LIVE_MIRROR_WORKER_REQUIRES_CHATWOOT');
      if(preDispatch){
        const review=JSON.parse(z.string().min(1).parse(environment.MESSAGING_WORKER_PRE_DISPATCH_REVIEW_JSON));
        const digest=preDispatch==='apply'?z.string().regex(/^[0-9a-f]{64}$/).parse(environment.MESSAGING_WORKER_PRE_DISPATCH_DIGEST):undefined;
        const result=await integrations.chatwootWorker.recoverPreDispatch(config.mirrorTarget!,review,digest);
        process.stdout.write(JSON.stringify(result)+'\n');
        return;
      }
      if(queueSnapshot){
        const snapshot=await integrations.chatwootWorker.liveMirrorQueue(config.mirrorTarget!);
        process.stdout.write(JSON.stringify(snapshot)+'\n');
        return;
      }
      await pollMirrors(()=>integrations.chatwootWorker!.runLiveMirrors(config.mirrorTarget!),environment,watch,shutdown.signal);
      return;
    }
    const worker = createMessagingWorker({
      automationRuntimeEnabled:automationRuntimeEnabled(environment),
      automations:createEventRouter({repository:createPostgresAutomationRepository(integrations.groupPolicy),enabled:automationRuntimeEnabled(environment),transact:(org,work)=>withOrganizationTransaction(pool,org,work)}),
      ...(integrations.groupAutomation?{groupAutomation:integrations.groupAutomation}:{}),
      flows:createFlowService({transact:(org,work)=>withOrganizationTransaction(pool,org,work)}),
      repository: createPostgresMessagingRepository(),
      transact: (organizationId, operation) =>
        withOrganizationTransaction(pool, organizationId, operation),
      resolveMetaClient,
      resolveTypebotClient,
      prepareMedia: integrations.prepareMedia,
      ...(integrations.qr
        ? { resolveQrClient: integrations.qr.resolveClient,captureQrBinding:integrations.qr.captureBinding }
        : {}),
    });
    const realtime=watch&&automationRuntimeEnabled(environment)&&environment.BRANEF_REALTIME==='1';
    const mirror=singleTurn(async (org,integration)=>{await integrations.chatwootWorker?.runOnce(org,watch,integration);});
    const deliver=singleTurn((org,channel)=>worker.runOnce(org,channel));
    if(watch&&automationRuntimeEnabled(environment)){
      interactive=createInteractiveTurns({
        scope:environment.BRANEF_PERMANENT_REENTRY_SCOPE,signal:shutdown.signal,intervalMs:600,
        ready:(...scope)=>withOrganizationTransaction(pool,scope[0],tx=>interactiveReady(tx,...scope)),
        run:(org,channel)=>realtime?deliver(org,channel):worker.runOnce(org,channel),
      });
      if(integrations.chatwootWorker)mirrorTurns=createInteractiveTurns({
        scope:environment.BRANEF_PERMANENT_REENTRY_SCOPE,signal:shutdown.signal,intervalMs:900,
        ready:(...scope)=>withOrganizationTransaction(pool,scope[0],tx=>mirrorReady(tx,...scope)),
        run:org=>mirror(org,realtime?environment.BRANEF_PERMANENT_REENTRY_SCOPE?.split('/')[2]:undefined),
      });
    }
    if(realtime&&interactive&&mirrorTurns&&environment.BRANEF_PERMANENT_REENTRY_SCOPE?.endsWith('/13')){
      // A wake carries no customer content. Admission and SQL leases remain mandatory.
      let client:Client|undefined,retry:ReturnType<typeof globalThis.setTimeout>|undefined;
      const listen=async()=>{
        if(shutdown.signal.aborted)return;
        const current=new Client({connectionString:config.databaseUrl,connectionTimeoutMillis:3000,application_name:'broker_branef_wake'});
        client=current;
        const disconnected=()=>{
          if(client!==current)return;
          client=undefined;
          void current.end().catch(()=>{});
          if(!shutdown.signal.aborted)retry=globalThis.setTimeout(()=>void listen(),10000);
        };
        current.on('error',disconnected).on('end',disconnected);
        current.on('notification',event=>{
          if(event.channel!=='broker_branef_rt1')return;
          if(event.payload==='mirror')mirrorTurns?.wake();
          if(event.payload==='delivery')interactive?.wake();
        });
        try{await current.connect();await current.query('LISTEN broker_branef_rt1');}
        catch{disconnected();}
      };
      stopListening=async()=>{clearTimeout(retry);const c=client;client=undefined;await c?.end().catch(()=>{});};
      void listen();
    }
    do {
      if(integrations.refreshCentralGroupCatalogs)catalogMaintenance.start();
      if (environment.WORKER_HEARTBEAT_FILE)
        await writeFile(environment.WORKER_HEARTBEAT_FILE, String(Date.now()), {
          mode: 0o600,
        });
      if(integrations.privateMedia) await recoverPrivateMedia({
        mode:config.mode,organizations:config.organizations,signal:shutdown.signal,
        belongsToShard:org=>belongsToWorkerShard(org,config.shard,config.shards),
        discover:async(after,limit)=>(await pool.query<{organization_id:string}>(
          'SELECT * FROM media_private_worker_organizations($1,$2)',[after,limit])).rows.map(row=>row.organization_id),
        runOnce:async org=>{await integrations.privateMedia!.runOnce(org);},
        ...(watch?{onError:()=>{process.stderr.write('PRIVATE_MEDIA_RECOVERY_FAILED\n');}}:{}),
      });
      let cursor: string | null = null;
      let more = true;
      while (more && !shutdown.signal.aborted) {
        const organizations: string[] =
          config.mode === "automatic"
            ? (
                await pool.query<{ organization_id: string }>(
                  "SELECT * FROM messaging_worker_organizations($1,$2)",
                  [cursor, 100],
                )
              ).rows.map((row) => row.organization_id)
            : config.organizations;
        more = config.mode === "automatic" && organizations.length === 100;
        cursor = organizations.at(-1) ?? cursor;
        for (const organizationId of organizations) {
          if (shutdown.signal.aborted) break;
          if (
            !belongsToWorkerShard(organizationId, config.shard, config.shards)
          )
            continue;
          try {
            await heartbeat(organizationId, true);
            interactive?.observe(organizationId);
            mirrorTurns?.observe(organizationId);
            await integrations.identity?.runOnce(organizationId);
            await integrations.chatwoot?.initialIdentity?.runOnce(organizationId);
            await integrations.media?.runOnce(organizationId);
            await integrations.centralIngress?.runOnce(organizationId);
            await integrations.centralDispatcher?.runOnce(organizationId,centralMode(organizationId,shutdown.signal));
            if(realtime&&environment.BRANEF_PERMANENT_REENTRY_SCOPE?.startsWith(organizationId+'/'))await deliver(organizationId);
            else await worker.runOnce(organizationId);
            await mirror(organizationId);
            await integrations.flowChatwoot?.runOnce(organizationId);
            await integrations.onboarding?.runOnce(organizationId);
            // Identity reconciliation must not prevent ordinary delivery if a
            // pending channel's engine has since been disabled or reassigned.
            await integrations.qr?.runIdentityOnce(organizationId);
            if (environment.WORKER_HEARTBEAT_FILE)
              await writeFile(
                environment.WORKER_HEARTBEAT_FILE,
                String(Date.now()),
                { mode: 0o600 },
              );
          } catch {
            if (!watch) throw new Error("MESSAGING_WORKER_TICK_FAILED");
            process.stderr.write("MESSAGING_WORKER_TICK_FAILED\n");
          }
        }
      }
      if (watch && !shutdown.signal.aborted) {
        await setTimeout(1000, undefined, { signal: shutdown.signal }).catch(
          () => undefined,
        );
      }
    } while (watch && !shutdown.signal.aborted);
  } finally {
    shutdown.abort();
    await stopListening?.();
    await interactive?.finish();
    await mirrorTurns?.finish();
    await catalogMaintenance.finish();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await pool.end();
    await authPool?.end();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const flags=process.argv.slice(2);
  const preDispatch=flags.includes('--preview-pre-dispatch')?'preview':flags.includes('--apply-pre-dispatch')?'apply':undefined;
  const execute=flags.some(f=>!['--watch','--mirror-queue','--preview-pre-dispatch','--apply-pre-dispatch'].includes(f))||(preDispatch&&flags.length!==1)
    ?Promise.reject(new Error('INVALID_WORKER_FLAGS'))
    :runMessagingWorker(process.env,flags.includes('--watch'),flags.includes('--mirror-queue'),preDispatch);
  execute.catch(
    () => {
      process.stderr.write("MESSAGING_WORKER_FAILED\n");
      process.exitCode = 1;
    },
  );
}
