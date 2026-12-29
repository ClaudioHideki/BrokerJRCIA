import {readJadeReopen} from './jade-human-accepted.js';
import {dispatchTraceOrganizations} from '../evolution-fleet/dispatch-trace.js';
import {readPausedOrganizations} from '../whatsapp-groups/operational-pause.js';
import {humanGroupIngressOrganizations} from '../whatsapp-groups/human-ingress.js';
import {createEvolutionFleetRuntime} from '../evolution-fleet/runtime.js';
import {createHistoryConnectionAdmission} from '../history-sync/connection-admission.js';
import {createHistoryLiveMediaRecovery} from '../history-sync/live-media-recovery.js';
import { createRedactedLogger } from '@jrc/security';
import type { Pool } from "pg";
import {createCentralCutoverService} from '../channels/central-cutover-service.js';
import { z } from "zod";
import { humanReplyResumeScopesSchema } from './chatwoot-human-intent.js';
import { withOrganizationTransaction } from "../../db/tenant-transaction.js";
import {
  createQrMessagingService,
  type QrServiceOptions,
} from "../messaging/qr-service.js";
import {
  createChatwootService,
  chatwootEnvironment,
  type ChatwootOptions,
} from "./chatwoot-service.js";
import { createChatwootWorker, liveMirrorTargetSchema } from "./chatwoot-worker.js";
import { createChatwootProvisioner } from "./chatwoot-provisioner.js";
import { createMediaStore, assertChatwootMediaSnapshot, type MediaStore } from "../messaging/media-store.js";
import { createPrivateMediaRuntime } from "../messaging/private-media-runtime.js";
import { createPostgresMessagingRepository } from "../messaging/repository.js";
import {
  readChatwootAccount,
  readChatwootConnection,
} from "./chatwoot-service.js";
import { MediaError, validateMedia, validateQrMedia, validateVoiceNote, EvolutionWorkspaceClient, EvolutionGroupsClient, createEvolutionGroupTextSender, type MetaCloudClient } from "@jrc/providers";
import { randomUUID } from 'node:crypto';
import { createChatwootHealth } from './chatwoot-health.js';
import { createChatwootControlService } from './chatwoot-control-service.js';
import { createNicoTakeovers } from './nico-takeovers.js';
import { createPairActionStore, type PairActionRedisClient } from './chatwoot-pair-action-store.js';
import type { MessagingChannel, OutboxClaim } from "../messaging/types.js";
import { createOnboardingService } from './chatwoot-onboarding.js';
import type { ChatwootControlAuth } from './chatwoot-control-auth.js';
import type { InstanceService } from '../instances/service.js';
import { createFlowChatwootService } from '../flows/chatwoot-service.js';
import { createCentralDispatcher } from '../messaging/central-dispatcher.js';
import { createChatwootRuntimeIngress } from './chatwoot-runtime-ingress.js';
import { readCentralTransportContext } from '../messaging/central-transport.js';
import { createEventRouter } from '../automations/service.js';
import { automationRuntimeEnabled } from '../automations/availability.js';
import { createWhatsAppGroupEvents } from '../whatsapp-groups/events.js';
import { createGroupAutomationRuntime } from '../whatsapp-groups/automation-runtime.js';
import { createWhatsAppGroupCatalog } from '../whatsapp-groups/service.js';
import {createConversationEffectRuntime} from '../automations/conversation-runtime.js';
import {assertQueuedMediaAuthority} from '../automations/conversation-media.js';
import {assertPartnerMessageAuthority} from '../messaging/partner-authority.js';
import {createBoxRoutingService,type BoxRoutingService} from '../automations/box-routing-service.js';
import {createHandoffReadiness} from '../attendance/handoff-readiness.js';
import {resolveAttendanceScope} from '../attendance/repository.js';
import type {TenantTransaction} from '../../db/tenant-transaction.js';

type QrConfig = Pick<
  QrServiceOptions,
  "baseUrl" | "apiKey" | "webhookOrigin" | "signingKey"
>;
type ChatwootConfig = Pick<
  ChatwootOptions,
  "baseUrl" | "publicOrigin" | "encryptionKey" | "platformToken" | "allowLocal" | "externalDestinationsEnabled" | "controlEnabled" | "embedEnabled"
>;
export function loadIntegrationConfig(environment: NodeJS.ProcessEnv): {
  qr?: QrConfig;
  chatwoot?: ChatwootConfig;
} {
  const config: { qr?: QrConfig; chatwoot?: ChatwootConfig } = {};
  if (environment.QR_WEBHOOK_SIGNING_KEY || environment.QR_WEBHOOK_ORIGIN) {
    const webhookOrigin = z
      .url()
      .parse(environment.QR_WEBHOOK_ORIGIN || environment.PUBLIC_ORIGIN);
    const origin = new URL(webhookOrigin);
    if (
      !["http:", "https:"].includes(origin.protocol) ||
      origin.origin !== webhookOrigin
    )
      throw new Error("INVALID_QR_WEBHOOK_ORIGIN");
    config.qr = {
      baseUrl: z.url().parse(environment.EVOLUTION_BASE_URL),
      apiKey: z.string().min(32).parse(environment.EVOLUTION_API_KEY),
      webhookOrigin,
      signingKey: z.string().min(32).parse(environment.QR_WEBHOOK_SIGNING_KEY),
    };
  }
  const externalDestinationsEnabled = z.enum(['true', 'false']).default('false')
    .parse(environment.CHATWOOT_EXTERNAL_DESTINATIONS_ENABLED) === 'true';
  const controlEnabled = z.enum(['true', 'false']).default('false').parse(environment.CHATWOOT_CONTROL_ENABLED) === 'true';
  const embedEnabled = z.enum(['true', 'false']).default('false').parse(environment.CHATWOOT_EMBED_ENABLED) === 'true' && controlEnabled;
  if (
    environment.CHATWOOT_BASE_URL ||
    environment.CHATWOOT_PLATFORM_TOKEN ||
    externalDestinationsEnabled ||
    (environment.INTEGRATION_ENCRYPTION_KEY && environment.PUBLIC_ORIGIN)
  ) {
    const chatwoot: ChatwootConfig = {
      ...(environment.CHATWOOT_BASE_URL ? { baseUrl: z.url().parse(environment.CHATWOOT_BASE_URL) } : {}),
      publicOrigin: z.url().parse(environment.PUBLIC_ORIGIN),
      encryptionKey: z
        .string()
        .min(1)
        .parse(environment.INTEGRATION_ENCRYPTION_KEY),
      allowLocal: environment.NODE_ENV !== "production",
      externalDestinationsEnabled,
      controlEnabled, embedEnabled,
      ...(environment.CHATWOOT_PLATFORM_TOKEN
        ? {
            platformToken: z
              .string()
              .min(8)
              .max(4096)
              .regex(/^[^\r\n]+$/)
              .parse(environment.CHATWOOT_PLATFORM_TOKEN),
          }
        : {}),
    };
    chatwootEnvironment({
      ...chatwoot,
      transact: async () => {
        throw new Error("CONFIGURATION_ONLY");
      },
      resolveIntegration: async () => undefined,
    });
    config.chatwoot = chatwoot;
  }
  return config;
}
export function mirrorTransportReviewRules(environment:NodeJS.ProcessEnv){
  return {
    directSourceGuardIntegrations: new Set((environment.CHATWOOT_DIRECT_SOURCE_GUARD_INTEGRATIONS ?? '').split(',').map(id => id.trim()).filter(Boolean).map(id => z.uuid().parse(id))),
    directTransportReviewIntegrations: new Set((environment.CHATWOOT_DIRECT_TRANSPORT_REVIEW_INTEGRATIONS ?? '').split(',').map(id => id.trim()).filter(Boolean).map(id => z.uuid().parse(id))),
  };
}
export function createIntegrationRuntime(
  environment: NodeJS.ProcessEnv,
  pool: Pool,
  resolveMetaClient?: (channel: MessagingChannel) => Promise<MetaCloudClient>,
  control?: { auth: ChatwootControlAuth; instances: InstanceService; pairActionRedis?: PairActionRedisClient },
) {
  const config = loadIntegrationConfig(environment);
  const groupPausedOrganizations = readPausedOrganizations(environment.WHATSAPP_GROUP_PAUSED_ORGANIZATIONS);
  const historyPausedOrganizations = readPausedOrganizations(environment.WHATSAPP_AUTO_HISTORY_PAUSED_ORGANIZATIONS);
  const qrMedia20Organizations = readPausedOrganizations(environment.WHATSAPP_QR_MEDIA_20_MIB_ORGANIZATIONS);
  const ingressOrganizations = humanGroupIngressOrganizations(environment.CHATWOOT_HUMAN_GROUP_INGRESS_ORGANIZATIONS);
  const transact: ChatwootOptions["transact"] = (org, operation) =>
    withOrganizationTransaction(pool, org, operation);
  const fleet=config.qr?createEvolutionFleetRuntime(environment,transact):undefined;
  const groupPolicy=config.qr&&environment.INTEGRATION_ENCRYPTION_KEY?{
    encryptionKey:environment.INTEGRATION_ENCRYPTION_KEY,
    pausedOrganizations:groupPausedOrganizations,
    configurationScope:fleet!.configurationScope(config.qr.webhookOrigin),
  }:undefined;
  const qrLogger=config.qr?createRedactedLogger():undefined;
  const groupCatalog=groupPolicy&&config.qr?createWhatsAppGroupCatalog({
    humanGroupIngressOrganizations: ingressOrganizations,
    pausedOrganizations:groupPausedOrganizations,
    encryptionKey:groupPolicy.encryptionKey,transact,captureBinding:fleet!.capture,assertBinding:fleet!.assert,
    onRefreshFailure:diagnostic=>qrLogger!.warn(diagnostic,'WHATSAPP_GROUP_CATALOG_REFRESH_FAILED'),
    async readIdentity(context,key){const snapshot=await fleet!.workspace.read(context,key);
      return{connected:snapshot.profile.state==='open',phone:snapshot.profile.phone};},
    readGroups:(context,key)=>fleet!.groups.list(context,key),
  }):undefined;
  let boxRouting:BoxRoutingService|undefined;
  const groupAutomation=groupPolicy&&config.qr?createGroupAutomationRuntime({
    get boxRouting(){return boxRouting;},
    get media(){return media;},
    sendMedia:(context,instanceKey,recipient,file)=>fleet!.groupMedia(context,instanceKey,recipient,file),
    ...groupPolicy,qrMedia20Organizations,transact,captureBinding:fleet!.capture,assertBinding:fleet!.assert,enabled:automationRuntimeEnabled(environment),
    ...(groupCatalog?{refreshCatalogs:groupCatalog.refreshDueForAutomation}:{}),
    async readIdentity(context,instanceKey){
      const snapshot=await fleet!.workspace.read(context,instanceKey);
      return{connected:snapshot.profile.state==='open',phone:snapshot.profile.phone,groupsIgnore:snapshot.settings?.groupsIgnore??null};
    },
    async sendText(context,instanceKey,recipient,text){
      return fleet!.groupText(context,instanceKey,recipient,text);
    },
  }):undefined;
  const identity = config.qr && config.chatwoot ? createChatwootHealth({ transact, encryptionKey: config.chatwoot.encryptionKey,
    async readIdentity(org, instanceId) {
      const row = await transact(org, async t => (await t.query<{ upstream_instance_key: string }>('SELECT upstream_instance_key FROM instances WHERE organization_id=$1 AND id=$2', [org, instanceId])).rows[0]);
      if (!row) throw new Error('INSTANCE_NOT_FOUND');
      const snapshot = await fleet!.workspace.read({ organizationId: org,
        requestId: randomUUID(), deadline: new Date(Date.now() + 10000), signal: AbortSignal.timeout(10000) }, row.upstream_instance_key);
      return { connected: snapshot.profile.state === 'open', phone: snapshot.profile.phone };
    },
  }) : undefined;
  const qr = config.qr
    ? createQrMessagingService({
        ...config.qr,
        onConnectionObserved: diagnostic => qrLogger!.info(diagnostic, 'QR_CONNECTION_OBSERVED'),
        traceOrganizations:dispatchTraceOrganizations(environment.QR_DISPATCH_TRACE_ORGANIZATIONS),
        fleet:fleet!,
        transact,
        identity,
        groups:environment.INTEGRATION_ENCRYPTION_KEY?createWhatsAppGroupEvents({encryptionKey:environment.INTEGRATION_ENCRYPTION_KEY}):undefined,
        groupAutomation,
        groupPausedOrganizations,
        qrMedia20Organizations,
        autoHistoryPausedOrganizations:historyPausedOrganizations,
        async resolveChannel(id) {
          const row = (
            await pool.query<{ organization_id: string; instance_id: string }>(
              "SELECT * FROM resolve_qr_channel($1)",
              [id],
            )
          ).rows[0];
          return row
            ? {
                organizationId: row.organization_id,
                instanceId: row.instance_id,
              }
            : undefined;
        },
      })
    : undefined;
  const options: ChatwootOptions | undefined = config.chatwoot
    ? {
        ...config.chatwoot,
        jadeReopen:readJadeReopen(environment,resolveMetaClient),
        groupPausedOrganizations,
        humanGroupIngressOrganizations: ingressOrganizations,
        preDispatchTimeoutOrganizations: new Set((environment.CHATWOOT_PRE_DISPATCH_TIMEOUT_ORGANIZATIONS ?? '')
          .split(',').map(value => value.trim()).filter(Boolean).map(id => z.uuid().parse(id))),
        humanReplyResumeScopes: humanReplyResumeScopesSchema.parse(JSON.parse(environment.CHATWOOT_HUMAN_REPLY_RESUME_SCOPES || '[]')),
        statusReceiptRecoveryOrganizations: new Set((environment.CHATWOOT_STATUS_RECEIPT_RECOVERY_ORGANIZATIONS ?? '')
          .split(',').map(value=>value.trim()).filter(Boolean).map(id=>z.uuid().parse(id))),
        groupHumanAssignmentTargets: liveMirrorTargetSchema.array().parse(JSON.parse(environment.CHATWOOT_GROUP_HUMAN_ASSIGNMENT_TARGETS || '[]')),
        ...mirrorTransportReviewRules(environment),
        firstContactIntegrations: new Set((environment.CHATWOOT_FIRST_CONTACT_INTEGRATIONS ?? '').split(',').map(id => id.trim()).filter(Boolean)),
        transact,
        mediaOrigins: (environment.CHATWOOT_MEDIA_ORIGINS ?? "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .map((value) => {
            const u = new URL(value);
            if (u.protocol !== "https:" || u.origin !== value)
              throw new Error("INVALID_CHATWOOT_MEDIA_ORIGIN");
            return value;
          }),
        ...(qr ? { activateQr: qr.activate } : {}),
        ...(identity ? { assertIdentity: identity.assertReady } : {}),
        ...(identity && control ? { health: identity, controlAuth: control.auth } : {}),
        ...(groupPolicy ? {groupPolicy} : {}),
        async resolveIntegration(id) {
          return (
            await pool.query<{ organization_id: string }>(
              "SELECT * FROM resolve_chatwoot_integration($1)",
              [id],
            )
          ).rows[0]?.organization_id;
        },
      }
    : undefined;
  const privateMedia=createPrivateMediaRuntime(environment,{transact,
    cleanupTransact:async()=>{throw new Error("PRIVATE_MEDIA_CLEANUP_REQUIRES_LIFECYCLE_ROLE");}});
  let liveMediaRecovery:ReturnType<typeof createHistoryLiveMediaRecovery>|undefined;
  const media: MediaStore | undefined = environment.INTEGRATION_ENCRYPTION_KEY
    ? createMediaStore({
        groupPausedOrganizations,
        qrMedia20Organizations,
        encryptionKey: environment.INTEGRATION_ENCRYPTION_KEY,
        maxStorageBytes: Number(
          environment.MEDIA_STORAGE_BYTES_PER_ORGANIZATION ?? 1073741824,
        ),
        transact,
        ...(privateMedia?{privateStore:privateMedia}:{}),
        async download(asset) {
          const channel = await transact(asset.organization_id, (t) =>
            createPostgresMessagingRepository().findChannel(
              t,
              asset.organization_id,
              asset.channel_id,
            ),
          );
          if (!channel) throw new MediaError("MEDIA_CHANNEL_NOT_FOUND");
          if (asset.source === "QR") {
            if(fleet)liveMediaRecovery??=createHistoryLiveMediaRecovery({environment,transact,fleet});
            const recovered=await(await liveMediaRecovery)?.download(asset);if(recovered)return recovered;
            if (!qr) throw new MediaError("MEDIA_NOT_CONFIGURED");
            return qr.downloadMedia(
              channel,
              String(asset.descriptor.messageId),
              asset.descriptor.inboundNotice === true,
            );
          }
          if (asset.source === "META") {
            if (!resolveMetaClient)
              throw new MediaError("MEDIA_NOT_CONFIGURED");
            return (await resolveMetaClient(channel)).downloadMedia(
              String(asset.descriptor.mediaId),
            );
          }
          if (!options) throw new MediaError("MEDIA_NOT_CONFIGURED");
          const context = await transact(asset.organization_id, async (t) => ({
            account: await readChatwootAccount(t, asset.organization_id),
            connection: await readChatwootConnection(
              t,
              asset.organization_id,
              String(asset.descriptor.integrationId),
            ),
          }));
          if (
            !context.account ||
            context.connection?.channel_id !== channel.id ||
            !context.connection.inbox_id
          )
            throw new MediaError("CHATWOOT_BINDING_MISMATCH");
          const humanProof=typeof asset.descriptor.humanReplyProof==='string'?asset.descriptor.humanReplyProof:undefined;
          if((asset.descriptor.groupReply===true||humanProof)&&(context.account.status!=='READY'||context.connection.status!=='READY'))throw new MediaError('MEDIA_CONTEXT_CHANGED');
          assertChatwootMediaSnapshot(asset,{destinationRevision:context.account.destination?.revision,credentialRevision:context.account.credential_version,
            accountId:Number(context.account.account_id),inboxId:Number(context.connection.inbox_id)});
          const file=await chatwootEnvironment(options)
            .client(context.account)
            .downloadAttachment(
              Number(context.account.account_id),
              Number(context.connection.inbox_id),
              Number(asset.descriptor.conversationId),
              Number(asset.descriptor.messageId),
              Number(asset.descriptor.attachmentId),
              humanProof?{message:humanProof,recipient:String(asset.descriptor.recipientProof)}:undefined,
              channel.provider==='BAILEYS' && qrMedia20Organizations.has(asset.organization_id),
            );
          if(humanProof&&file.kind!==asset.kind)throw new MediaError('MEDIA_CONTEXT_CHANGED');
          if(asset.descriptor.groupReply===true||humanProof){
            const after=await transact(asset.organization_id,async t=>({account:await readChatwootAccount(t,asset.organization_id),
              connection:await readChatwootConnection(t,asset.organization_id,String(asset.descriptor.integrationId))}));
            if(!after.account||after.account.status!=='READY'||after.connection?.status!=='READY'||after.connection.channel_id!==channel.id||after.connection.inbox_id!==context.connection.inbox_id
              ||after.account.account_id!==context.account.account_id)throw new MediaError('MEDIA_CONTEXT_CHANGED');
            assertChatwootMediaSnapshot(asset,{destinationRevision:after.account.destination?.revision,credentialRevision:after.account.credential_version,
              accountId:Number(after.account.account_id),inboxId:Number(after.connection.inbox_id)});
          }
          return file;
        },
      })
    : undefined;
  if (options && media) options.media = media;
  async function prepareMedia(claim: OutboxClaim) {
    if (!media || claim.message.content.type !== "MEDIA")
      throw new MediaError("MEDIA_NOT_CONFIGURED");
    const content = claim.message.content;
    const file = {
      ...(await media.read(claim.message.organizationId, content.mediaId,{authorize:async tx=>{
        await assertPartnerMessageAuthority(tx as TenantTransaction,claim.message.organizationId,claim.message.id);
        await assertQueuedMediaAuthority(tx as TenantTransaction,claim.message.organizationId,claim.message.id);
        const moved=await tx.query(`SELECT 1 FROM messaging_media asset
          WHERE asset.organization_id=$1 AND asset.id=$2 AND asset.source='CHATWOOT' AND asset.descriptor?'humanReplyProof'
            AND NOT EXISTS(SELECT 1 FROM chatwoot_connections c JOIN chatwoot_accounts a ON a.organization_id=c.organization_id
              JOIN chatwoot_destinations d ON d.organization_id=a.organization_id AND d.base_url=a.base_url
              WHERE c.organization_id=asset.organization_id AND c.id::text=asset.descriptor->>'integrationId'
                AND c.channel_id=asset.channel_id AND c.status='READY' AND a.status='READY' AND d.approval_status='APPROVED'
                AND asset.descriptor @> jsonb_build_object('accountId',a.account_id,'inboxId',c.inbox_id,
                  'destinationRevision',d.revision,'credentialRevision',a.credential_version))`,
          [claim.message.organizationId,content.mediaId]);
        if(moved.rowCount)throw new MediaError('MEDIA_CONTEXT_CHANGED');
      }})),
      ...(content.caption ? { caption: content.caption } : {}),
    };
    if (content.voice) {
      if (claim.channel.provider !== 'META' || content.kind !== 'audio') throw new MediaError('VOICE_NOTE_TRANSPORT_UNSUPPORTED');
      validateVoiceNote(file);
    }
    if (claim.channel.provider === "BAILEYS") {
      (qrMedia20Organizations.has(claim.message.organizationId) ? validateQrMedia : validateMedia)(file);
      if (!qr) throw new MediaError("MEDIA_NOT_CONFIGURED");
      const client = await qr.resolveClient(claim.channel,claim);
      // dispatchClaim repeats validateClaim after preparation, immediately
      // before invoking this physical effect. Keep the callback send-only so
      // known policy failures are never classified as uncertain provider ACKs.
      return () => client.sendMedia(claim.contact.externalId, file);
    }
    if (!resolveMetaClient) throw new MediaError("MEDIA_NOT_CONFIGURED");
    const client = await resolveMetaClient(claim.channel);
    const id = await client.uploadMedia(file);
    return () =>
      client.sendMedia(claim.contact.externalId, {
        id,
        kind: file.kind,
        fileName: content.fileName,
        ...(content.voice ? { voice: true } : {}),
        ...(file.caption ? { caption: file.caption } : {}),
      });
  }
  const chatwoot = options ? createChatwootService(options) : undefined;
  if(chatwoot)boxRouting=createBoxRoutingService({transact,catalog:chatwoot.attendanceCatalog,teamMembers:chatwoot.attendanceTeamMembers,
    integration:async(org,channel)=>{const scope=await transact(org,tx=>resolveAttendanceScope(tx,org,channel));if(!scope)throw Error('FLOW_BOX_INTEGRATION_REQUIRED');return scope.integrationId;},
    readiness:createHandoffReadiness({transact,catalog:chatwoot.attendanceCatalog,validateTarget:chatwoot.validateHumanDestination})});
  const centralEnvironment=options?chatwootEnvironment(options):undefined;
  const centralIngress=options&&centralEnvironment?createChatwootRuntimeIngress({transact,secrets:centralEnvironment.vault,
    enabled:automationRuntimeEnabled(environment),router:createEventRouter({transact,enabled:automationRuntimeEnabled(environment)}),
    resolveIntegration:async id=>(await pool.query<{organization_id:string}>('SELECT * FROM resolve_chatwoot_integration($1)',[id])).rows[0]?.organization_id??null,
    async readCanonical(binding,conversationId,messageId){
      const snapshot=await transact(binding.organizationId,async tx=>{
        const current=await readCentralTransportContext(tx,binding.organizationId,binding.integrationId);
        if(JSON.stringify(current.binding)!==JSON.stringify(binding))throw new Error('CENTRAL_CONTEXT_CHANGED');
        return current;
      });
      const client=centralEnvironment.client(snapshot.account);
      const bot=await client.inboxFlowBot(binding.accountId,binding.inboxId);
      if((bot?.id??null)!==snapshot.botId||snapshot.botId!==null&&(!snapshot.botCallback||bot?.outgoing_url!==snapshot.botCallback))throw new Error('CENTRAL_REMOTE_BOT_CHANGED');
      const [conversation,message]=await Promise.all([client.attendanceConversation(binding.accountId,conversationId),
        client.canonicalMessage(binding.accountId,binding.inboxId,conversationId,messageId)]);
      await transact(binding.organizationId,async tx=>{const current=await readCentralTransportContext(tx,binding.organizationId,binding.integrationId);
        if(JSON.stringify(current.binding)!==JSON.stringify(binding)||current.botId!==snapshot.botId||current.botCallback!==snapshot.botCallback)throw new Error('CENTRAL_CONTEXT_CHANGED');});
      return {conversation,message,inboxBot:bot};
    }}):undefined;
  const conversationEffects=createConversationEffectRuntime({transact,...(media?{media}:{}),...(centralEnvironment?{client:centralEnvironment.client}:{})});
  return {
    conversationEffects,
    conversationCatalog:conversationEffects.catalog,
    qr,
    fleet,
    groupAutomation,
    boxRouting,
    refreshCentralGroupCatalogs:groupCatalog?.refreshDueForCentral,
    groupPolicy,
    chatwoot,
    centralIngress,
    centralCutover:centralEnvironment?createCentralCutoverService({transact,client:centralEnvironment.client,vault:centralEnvironment.vault,callback:centralEnvironment.callback}):undefined,
    centralDispatcher:centralEnvironment?createCentralDispatcher({transact,client:centralEnvironment.client,...(media?{media}:{}),enabled:automationRuntimeEnabled(environment)}):undefined,
    flowChatwoot: options ? createFlowChatwootService({ ...options, async resolveBinding(id) {
      return (await pool.query<{ organization_id: string }>('SELECT * FROM resolve_flow_chatwoot_binding($1)', [id])).rows[0]?.organization_id;
    } }) : undefined,
    dashboardClient: options ? chatwootEnvironment(options).client : undefined,
    identity,
    takeovers: control && centralEnvironment ? createNicoTakeovers({ transact, auth: control.auth, client: centralEnvironment.client }) : undefined,
    controlService: control && options && chatwoot && identity ? createChatwootControlService({
      ...options, ...control, chatwoot, health: identity,
      ...(control.pairActionRedis ? { pairActions: createPairActionStore({ client: control.pairActionRedis, encryptionKey: options.encryptionKey }) } : {}),
    }) : undefined,
    onboarding: control && chatwoot && qr ? createOnboardingService({ transact, ...control, chatwoot, activateQr: qr.activate,
      ...(environment.HISTORY_SYNC_V2_ENABLED==='true'&&fleet?{admitHistory:createHistoryConnectionAdmission({transact,auth:control.auth,fleet,signingKey:config.qr!.signingKey,groupPausedOrganizations})}:{}) }) : undefined,
    chatwootWorker: options ? createChatwootWorker(options) : undefined,
    provisioner: options ? createChatwootProvisioner(options) : undefined,
    media,
    privateMedia,
    prepareMedia,
  };
}
