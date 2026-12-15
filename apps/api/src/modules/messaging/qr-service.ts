import {recordPhysicalAcknowledgment} from '../evolution-fleet/dispatch-trace.js';
import {lockAttendanceChannel} from '../attendance/repository.js';
import {inboundNoticesEnabled} from './inbound-notices.js';
import {admitOriginReceipt,assertOriginFactPersisted,type OriginReceiptInput} from './origin-receipt.js';
import {persistConnectionFact, type QrConnectionDiagnostic} from './qr-connection-order.js';
import {persistQrContactEvent} from './qr-contact-persistence.js';
import type {EvolutionFleetRuntime,EngineSnapshot} from '../evolution-fleet/runtime.js';
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { EvolutionMessagingClient } from "@jrc/providers";
import type {
  OrganizationTransaction,
  TenantTransaction,
} from "../../db/tenant-transaction.js";
import { createPostgresMessagingRepository } from "./repository.js";
import { normalizeQrEvent,normalizeQrHistoryEvent,qrPhone,type QrContactEvent } from "./qr-events.js";
import {observeQrIdentityScope,resolveQrIdentityEvents,recoverQrIdentityEvents} from './qr-identity.js';
import type { MessagingChannel,MessageState,OutboxClaim } from "./types.js";
import { requireActiveOrganization } from "../tenancy/operational-limits.js";
import type { ChatwootHealth } from '../integrations/chatwoot-health.js';
import type { createWhatsAppGroupEvents } from '../whatsapp-groups/events.js';
import type { createGroupAutomationRuntime } from '../whatsapp-groups/automation-runtime.js';

const error = (code: string, status = 422) =>
  Object.assign(new Error(code), { code, status });
export interface QrConnectionObservation extends QrConnectionDiagnostic {
  committedAt: string;
}
export interface QrServiceOptions {
  fleet?: EvolutionFleetRuntime;
  traceOrganizations?:ReadonlySet<string>;
  baseUrl: string;
  apiKey: string;
  webhookOrigin: string;
  signingKey: string;
  identity?: ChatwootHealth | undefined;
  groupPausedOrganizations?: ReadonlySet<string>;
  autoHistoryPausedOrganizations?: ReadonlySet<string>;
  qrMedia20Organizations?: ReadonlySet<string>;
  groups?: ReturnType<typeof createWhatsAppGroupEvents> | undefined;
  groupAutomation?: Pick<ReturnType<typeof createGroupAutomationRuntime>, 'ingestWithinTransaction'> | undefined;
  onConnectionObserved?(observation: QrConnectionObservation): void | Promise<void>;
  transact<T>(org: string, operation: OrganizationTransaction<T>): Promise<T>;
  resolveChannel(
    id: string,
  ): Promise<{ organizationId: string; instanceId: string } | undefined>;
}
export async function ensureQrChannel(
  tx: TenantTransaction,
  org: string,
  instanceId: string,
): Promise<MessagingChannel> {
  await requireActiveOrganization(tx, org);
  const instance = (
    await tx.query<{ id: string; provider_account_id: string }>(
      `SELECT i.id,i.provider_account_id FROM instances i JOIN provider_accounts p
       ON p.organization_id=i.organization_id AND p.id=i.provider_account_id
     WHERE i.organization_id=$1 AND i.id=$2 AND p.provider='BAILEYS' AND i.status NOT IN ('PROVISIONING','PROVISIONING_FAILED') FOR UPDATE OF i`,
      [org, instanceId],
    )
  ).rows[0];
  if (!instance) throw error("QR_INSTANCE_NOT_FOUND", 404);
  await tx.query(
    `INSERT INTO messaging_channels(organization_id,provider_account_id,provider,instance_id,credential_reference)
    VALUES($1,$2,'BAILEYS',$3,'qr-engine') ON CONFLICT(organization_id,instance_id) WHERE instance_id IS NOT NULL DO NOTHING`,
    [org, instance.provider_account_id, instance.id],
  );
  const result = await tx.query<{ id: string }>(
    "SELECT id FROM messaging_channels WHERE organization_id=$1 AND instance_id=$2",
    [org, instanceId],
  );
  return (await createPostgresMessagingRepository().findChannel(
    tx,
    org,
    result.rows[0]!.id,
  ))!;
}
export function createQrMessagingService(options: QrServiceOptions) {
  // Share only an outstanding read. Every caller authenticates independently
  // and verifies the binding again inside its own transaction.
  const lookups = new Map<string, ReturnType<QrServiceOptions["resolveChannel"]>>();
  function resolveReceiptChannel(id: string) {
    const current = lookups.get(id);
    if (current) return current;
    const lookup = options.resolveChannel(id).finally(() => lookups.delete(id));
    lookups.set(id, lookup);
    return lookup;
  }

  // Receipt admission already takes an exclusive channel row lock. Queue
  // locally before checking out a connection, so one hot channel cannot
  // occupy the entire pool. PostgreSQL remains authoritative across replicas.
  const admissions = new Map<string,{tail:Promise<void>;depth:number}>();
  async function admitSerially<T>(scope:string,run:()=>Promise<T>):Promise<T>{
    const lane=admissions.get(scope)??{tail:Promise.resolve(),depth:0};
    if(lane.depth>=64)throw error('QR_ADMISSION_BUSY',503);
    const previous=lane.tail;
    let release!:()=>void;
    lane.tail=new Promise<void>(resolve=>{release=resolve});
    lane.depth++;
    admissions.set(scope,lane);
    try{
      await previous;
      return await run();
    }finally{
      if(--lane.depth===0)admissions.delete(scope);
      release();
    }
  }
  const groupIngressCustodyScopes = new Map<string, { revision:string; fingerprint:string; afterSeconds:number }>();
  const configuredScopes = (process.env.QR_GROUP_INGRESS_CUSTODY_SCOPES ?? '').trim();
  for (const entry of configuredScopes ? configuredScopes.split(',') : []) {
    const fields = entry.trim().split('/');
    const [org, channel, revision, fingerprint, cutoff] = fields;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
    const scope = org + '/' + channel;
    if(fields.length !== 5 || !org || !uuid.test(org) || !channel || !uuid.test(channel) ||
       !revision || !/^[1-9]\d{0,18}$/u.test(revision) || !fingerprint || !/^[0-9a-f]{64}$/u.test(fingerprint) ||
       !cutoff || !/^[1-9]\d{0,11}$/u.test(cutoff) || groupIngressCustodyScopes.has(scope)) {
      throw error('QR_GROUP_INGRESS_SCOPE_INVALID',500);
    }
    groupIngressCustodyScopes.set(scope,{ revision,fingerprint,afterSeconds:Number(cutoff) });
  }
  if (options.signingKey.length < 32) throw error("INVALID_QR_SIGNING_KEY");
  const repository = createPostgresMessagingRepository();
  const bindingFingerprint=(engine?:EngineSnapshot)=>createHmac('sha256',options.signingKey).update(JSON.stringify(engine
    ? ['qr-engine:v1',engine.engineId,engine.generation,engine.destinationFingerprint,engine.traditional]
    : ['qr-engine:v1',new URL(options.baseUrl).origin])).digest('hex');
  const secret = (org: string, channel: string) =>
    createHmac("sha256", options.signingKey)
      .update(`qr-webhook\0${org}\0${channel}`)
      .digest("base64url");
  async function instance(channel: MessagingChannel) {
    if (channel.provider !== "BAILEYS" || !channel.instanceId)
      throw error("QR_INSTANCE_NOT_FOUND", 404);
    return options.transact(channel.organizationId, async (tx) => {
      const row = (
        await tx.query<{ upstream_instance_key: string; status: string }>(
          "SELECT upstream_instance_key,status FROM instances WHERE organization_id=$1 AND id=$2 AND provider_account_id=$3",
          [
            channel.organizationId,
            channel.instanceId,
            channel.providerAccountId,
          ],
        )
      ).rows[0];
      if (!row) throw error("QR_INSTANCE_NOT_FOUND", 404);
      return row;
    });
  }
  return {
    async runIdentityOnce(org:string){
      const due=await options.transact(org,async tx=>(await tx.query<{channel_id:string;upstream_instance_key:string}>(`SELECT p.channel_id,i.upstream_instance_key
        FROM qr_identity_pending_events p JOIN qr_identity_scopes s ON s.organization_id=p.organization_id AND s.channel_id=p.channel_id AND s.scope_id=p.scope_id
        JOIN qr_contact_aliases a ON a.organization_id=p.organization_id AND a.channel_id=p.channel_id AND a.scope_id=p.scope_id AND a.lid=p.lid AND a.status='CONFIRMED'
        JOIN messaging_channels c ON c.organization_id=p.organization_id AND c.id=p.channel_id AND c.instance_id=s.instance_id
        JOIN instances i ON i.organization_id=c.organization_id AND i.id=c.instance_id AND i.upstream_instance_key=s.upstream_instance_key
        JOIN organizations o ON o.id=p.organization_id AND o.status='ACTIVE'
        WHERE p.organization_id=$1 AND p.status='WAITING' AND c.deleting_at IS NULL AND i.archived_at IS NULL AND i.status='CONNECTED'
        ORDER BY p.occurred_at,p.provider_message_id LIMIT 1`,[org])).rows[0]);
      if(!due)return{processed:0};
      const engine=await options.fleet?.capture(org,due.upstream_instance_key);
      return options.transact(org,async tx=>{
        await lockAttendanceChannel(tx,org,due.channel_id);await requireActiveOrganization(tx,org);
        if(engine)await options.fleet!.assert(engine,tx,true);
        const channel=await repository.findChannel(tx,org,due.channel_id);if(!channel||channel.provider!=='BAILEYS'||!channel.instanceId)return{processed:0};
        const fingerprint=bindingFingerprint(engine);
        const previous=(await tx.query<{binding_fingerprint:string}>('SELECT binding_fingerprint FROM qr_identity_scopes WHERE organization_id=$1 AND channel_id=$2',[org,channel.id])).rows[0];
        if(previous&&previous.binding_fingerprint!==fingerprint){
          await observeQrIdentityScope(tx,{organizationId:org,channelId:channel.id,instanceId:channel.instanceId,instanceKey:due.upstream_instance_key,
            signingKey:options.signingKey,bindingFingerprint:fingerprint},undefined,true);
          return{processed:0};
        }
        const recovered=await recoverQrIdentityEvents(tx,{organizationId:org,channelId:channel.id,bindingFingerprint:fingerprint});
        for(const event of recovered)await persistQrContactEvent(tx,channel,event);
        return{processed:recovered.length};
      });
    },
    async captureBinding(channel:MessagingChannel){
      if(!options.fleet)return undefined;
      const info=await instance(channel),snapshot=await options.fleet.capture(channel.organizationId,info.upstream_instance_key);
      return{assert:(tx:TenantTransaction)=>options.fleet!.assert(snapshot,tx,true)};
    },
    async activate(org: string, instanceId: string) {
      const channel = await options.transact(org, (tx) =>
        ensureQrChannel(tx, org, instanceId),
      );
      const info = await instance(channel);
      const client = options.fleet ? await options.fleet.messaging(org,info.upstream_instance_key) : new EvolutionMessagingClient({
        baseUrl: options.baseUrl,
        apiKey: options.apiKey,
        instanceKey: info.upstream_instance_key,
      });
      const webhookUrl = new URL(
        `/v1/webhooks/whatsapp/${channel.id}`,
        options.webhookOrigin,
      ).toString();
      const authority=options.fleet?await options.fleet.webhook(org,info.upstream_instance_key,channel.id):undefined;
      await client.configureWebhook(webhookUrl, authority?.token??secret(org, channel.id));
      if(authority)await options.transact(org,tx=>authority.assert(tx));
      return {
        id: channel.id,
        provider: "BAILEYS" as const,
        ownerRevision: channel.ownerRevision ?? 0,
        botPublicId: channel.botPublicId,
      };
    },
    async resolveClient(channel: MessagingChannel,claim?:OutboxClaim) {
      await options.identity?.refreshForDispatch(channel.organizationId, channel.id);
      const info = await instance(channel);
      if (info.status !== "CONNECTED") throw error("QR_CHANNEL_DISCONNECTED");
      return options.fleet ? options.fleet.messaging(channel.organizationId,info.upstream_instance_key,claim?{kind:'QR_DISPATCH',messageId:claim.message.id,leaseToken:claim.leaseToken}:undefined) : new EvolutionMessagingClient({
        baseUrl: options.baseUrl,
        apiKey: options.apiKey,
        instanceKey: info.upstream_instance_key,
      });
    },
    async downloadMedia(channel: MessagingChannel, messageId: string, inboundNotice = false) {
      const info = await instance(channel);
      return (options.fleet ? await options.fleet.messaging(channel.organizationId,info.upstream_instance_key) : new EvolutionMessagingClient({
        baseUrl: options.baseUrl,
        apiKey: options.apiKey,
        instanceKey: info.upstream_instance_key,
      })).downloadMedia(messageId,inboundNotice && inboundNoticesEnabled(channel.organizationId,channel.id),
        options.qrMedia20Organizations?.has(channel.organizationId) === true);
    },
    async ingest(
      channelId: string,
      authorization: string | undefined,
      payload: unknown,
      originReceipt?: OriginReceiptInput,
    ) {
      const receivedAt = Date.now();
      const binding = await (originReceipt ? resolveReceiptChannel(channelId) : options.resolveChannel(channelId));
      if (!binding) throw error("QR_WEBHOOK_UNAUTHORIZED", 401);
      const authority=options.fleet?await options.transact(binding.organizationId,async tx=>{
        const row=(await tx.query<{upstream_instance_key:string}>('SELECT upstream_instance_key FROM instances WHERE organization_id=$1 AND id=$2',[binding.organizationId,binding.instanceId])).rows[0];
        if(!row)throw error('QR_WEBHOOK_UNAUTHORIZED',401);return row;
      }).then(async row=>{
        const snapshot=await options.fleet!.capture(binding.organizationId,row.upstream_instance_key);
        return{...await options.fleet!.webhook(binding.organizationId,row.upstream_instance_key,channelId),snapshot};
      }):undefined;
      const expected = Buffer.from(
        `Bearer ${authority?.token??secret(binding.organizationId, channelId)}`,
      );
      const received = Buffer.from(authorization ?? "");
      if (
        expected.length !== received.length ||
        !timingSafeEqual(expected, received)
      )
        throw error("QR_WEBHOOK_UNAUTHORIZED", 401);
      const persist = () => options.transact(binding.organizationId, async (tx) => {
        const envelope=payload&&typeof payload==='object'?payload as Record<string,unknown>:{};
        // Fleet authority asserts take an instance SHARE lock too. Serialize connection facts first,
        // after channel-token authentication but before any helper can acquire that shared lock.
        if (String(envelope.event).toLowerCase().replace(/_/gu,'.') === 'connection.update') {
          await tx.query(`SELECT id FROM instances WHERE organization_id=$1 AND id=$2 FOR UPDATE`,
            [binding.organizationId, binding.instanceId]);
        }
        await authority?.assert(tx);
        if(authority?.snapshot)await options.fleet!.assert(authority.snapshot,tx);
        const channel = await repository.findChannel(
          tx,
          binding.organizationId,
          channelId,
        );
        const row = (
          await tx.query<{ upstream_instance_key: string }>(
            "SELECT upstream_instance_key FROM instances WHERE organization_id=$1 AND id=$2",
            [binding.organizationId, binding.instanceId],
          )
        ).rows[0];
        if (!channel || !row || channel.instanceId !== binding.instanceId)
          throw error("QR_WEBHOOK_UNAUTHORIZED", 401);
        const historical=String(envelope.event).toLowerCase().replace(/_/gu,'.')==='messages.set';
        if (historical && options.autoHistoryPausedOrganizations?.has(binding.organizationId)) {
          if (originReceipt) throw error('QR_HISTORY_OPERATIONS_PAUSED',409);
          return {status:'accepted' as const, connection:undefined};
        }
        const groupCustody = groupIngressCustodyScopes.get(binding.organizationId + '/' + channelId);
        let events=historical?normalizeQrHistoryEvent(payload,row.upstream_instance_key):normalizeQrEvent(payload,row.upstream_instance_key,Boolean(groupCustody),
          !originReceipt && inboundNoticesEnabled(binding.organizationId,channelId));
        const groupOperationsPaused = options.groupPausedOrganizations?.has(binding.organizationId);
        if (groupOperationsPaused) events = events.filter(event => event.kind !== 'group' && event.kind !== 'group-text' && event.kind !== 'group-media');
        if(authority?.reconciliationOnly&&events.some(event=>!['status','group-status'].includes(event.kind)))throw error('EVOLUTION_ENGINE_DISABLED',409);
        // Receipt and message/projection effects are committed together. A duplicate does not rerun bots or observers.
        if(originReceipt){
          // Match lifecycle's instance-before-channel order before the receipt trigger takes SHARE.
          // Outgoing effects need NO KEY UPDATE; acquiring it here avoids a concurrent lock upgrade.
          await lockAttendanceChannel(tx,binding.organizationId,channelId);
          const receipt=await admitOriginReceipt(tx,{organizationId:binding.organizationId,channelId,instanceId:binding.instanceId,
            bindingFingerprint:bindingFingerprint(authority?.snapshot)},originReceipt,payload);
          if(receipt==='duplicate')return {status:receipt,connection:undefined};
        }
        // A stale connection must never reach identity, group or attendance observers.
        // Take the instance lock before lockAttendanceChannel takes its instance SHARE.
        const orderedEvents: typeof events = [];
        let connection: QrConnectionDiagnostic | undefined;
        for (const event of events) {
          if (event.kind === 'connection') {
            const diagnostic: QrConnectionDiagnostic = {
              provider:'EVOLUTION_BAILEYS', channelId, instanceId:binding.instanceId,
              engineId:authority?.snapshot.engineId ?? null, generation:authority?.snapshot.generation ?? null,
              state:event.state,
              reason:event.state === 'DISCONNECTED' ? event.disconnect?.reason ?? 'UNKNOWN' : null,
              providerCode:event.disconnect?.providerCode ?? null,
              sourceOccurredAt:event.observedAt?.toISOString() ?? null,
              receivedAt:new Date(receivedAt).toISOString(),
            };
            if (!await persistConnectionFact(tx, {
              diagnostic,
              organizationId: binding.organizationId, instanceId: binding.instanceId,
              fingerprint: bindingFingerprint(authority?.snapshot), state: event.state,
              ...(event.observedAt ? { observedAt: event.observedAt } : {}),
            })) continue;
            connection = diagnostic;
          }
          orderedEvents.push(event);
        }
        events = orderedEvents;
        let ownerPhone=qrPhone(envelope.sender);
        if(originReceipt?.sourceIdentity){
          const source=originReceipt.sourceIdentity;
          await tx.query('SELECT history_source_assert($1)',[source.sessionId]);
          const identity=(await tx.query<{scope_id:string;owner_fingerprint:string}>(`SELECT q.scope_id,q.owner_fingerprint FROM qr_identity_scopes q
            JOIN history_source_sessions s ON s.organization_id=q.organization_id AND s.channel_id=q.channel_id AND s.instance_id=q.instance_id
            WHERE s.id=$1 AND s.state='ACTIVE' AND q.organization_id=$2 AND q.channel_id=$3 AND q.instance_id=$4
              AND q.upstream_instance_key=$5 AND q.binding_fingerprint=$6 AND s.owner_proof IS NOT NULL FOR SHARE OF q,s`,
            [source.sessionId,binding.organizationId,channelId,binding.instanceId,row.upstream_instance_key,bindingFingerprint(authority?.snapshot)])).rows[0];
          const expected=createHmac('sha256',options.signingKey).update(`qr-identity:v1:${binding.organizationId}:${channelId}:${row.upstream_instance_key}:${source.ownerPhone}`).digest('hex');
          if(identity?.scope_id!==source.identityScopeId||identity.owner_fingerprint!==expected)throw error('HISTORY_SYNC_SCOPE_CHANGED',409);
          ownerPhone=source.ownerPhone;
        }
        // Acquire the exclusive lock before any per-message read lock in a mixed batch.
        // Otherwise two incoming/outgoing batches could both try to upgrade a SHARE lock.
        if(historical||ownerPhone||events.some(event=>['connection','group','group-text','group-media','group-status','outbound','outbound-media','status','identity-pending'].includes(event.kind)||'lid' in event&&event.lid)) {
          await lockAttendanceChannel(tx,binding.organizationId,channelId);
          const current = (await tx.query<{ upstream_instance_key: string }>(`SELECT i.upstream_instance_key FROM messaging_channels c
            JOIN instances i ON i.organization_id=c.organization_id AND i.id=c.instance_id
            WHERE c.organization_id=$1 AND c.id=$2 AND c.instance_id=$3 AND i.archived_at IS NULL`,
            [binding.organizationId,channelId,binding.instanceId])).rows[0];
          if (!current || current.upstream_instance_key !== row.upstream_instance_key)
            throw error('QR_WEBHOOK_UNAUTHORIZED',401);
        }
        const identityInput={organizationId:binding.organizationId,channelId,instanceId:binding.instanceId,
          instanceKey:row.upstream_instance_key,signingKey:options.signingKey,bindingFingerprint:bindingFingerprint(authority?.snapshot)};
        for(const event of events)if(event.kind==='connection'&&event.state==='CONNECTED')
          await observeQrIdentityScope(tx,identityInput,event.identity,true);
        events=await resolveQrIdentityEvents(tx,identityInput,events,ownerPhone);
        const groupEvents=events.filter(event=>event.kind==='group');
        if(groupEvents.length)await options.groups?.ingest(tx,binding.organizationId,channelId,groupEvents);
        for (const event of events) {
          if(event.kind==='group')continue;
          if((event.kind==='status'||event.kind==='group-status')&&event.physicalPeer&&ownerPhone&&authority?.authenticatedSnapshot
              &&options.traceOrganizations?.has(binding.organizationId)){
            await recordPhysicalAcknowledgment(tx,authority.authenticatedSnapshot,channelId,
              {kind:event.kind==='group-status'?'GROUP':'INDIVIDUAL',value:event.physicalPeer},ownerPhone,
              options.signingKey,event.upstreamMessageId,event.state);
          }
          if(event.kind==='group-text'||event.kind==='group-media'||event.kind==='group-status') {
            // A group JID and its participant are never converted to a contact/phone.
            // Persist the authenticated fact in this transaction before acknowledging it.
            if(!options.groupAutomation) throw error('GROUP_RUNTIME_UNAVAILABLE',503);
            const custody = groupCustody && event.kind !== 'group-status' && event.mixedSenderKey
              ? [{...groupCustody, ownerPhone:qrPhone(envelope.sender)}] as const : [] as const;
            const result = await options.groupAutomation.ingestWithinTransaction(tx,binding.organizationId,channelId,event,...custody);
            if(result?.reason === 'GROUP_INGRESS_CUSTODY_CHANGED')throw error(result.reason,409);
            if(groupCustody && event.kind !== 'group-status' && !event.fromMe && result.reason === 'GROUP_IDENTITY_REQUIRED'){
              throw error('GROUP_IDENTITY_REQUIRED',503);
            }
            if(originReceipt&&event.kind!=='group-status')await assertOriginFactPersisted(tx,{organizationId:binding.organizationId,channelId},event,originReceipt.projectionVersion);
            continue;
          }
          if (event.kind === "connection") {
            await options.groups?.observeConnection(tx,binding.organizationId,channelId,{connected:event.state==='CONNECTED',phone:event.identity??null});
            await options.identity?.observe(tx, binding.organizationId, channelId, { connected: event.state === 'CONNECTED', phone: event.identity ?? null });
            continue;
          }
          if (event.kind === "status") {
            await repository.recordStatusEvent(tx, {
              organizationId: binding.organizationId,
              channelId,
              upstreamMessageId: event.upstreamMessageId,
              state: event.state,
            });
            continue;
          }
          if(event.kind==='identity-pending')throw error('QR_IDENTITY_UNEXPECTED');
          await persistQrContactEvent(tx,channel,event,originReceipt ? "locked-for-receipt" : undefined);
          if(originReceipt)await assertOriginFactPersisted(tx,{organizationId:binding.organizationId,channelId},event,originReceipt.projectionVersion);
        }
        return {status:'accepted' as const, connection};
      });
      const outcome = originReceipt
        ? await admitSerially(binding.organizationId+'/'+channelId.toLowerCase(),persist)
        : await persist();
      const connection = outcome.connection;
      if (connection && options.onConnectionObserved) {
        try {
          void Promise.resolve(options.onConnectionObserved({
            ...connection, committedAt:new Date().toISOString(),
          })).catch(() => {});
        } catch { /* Telemetry cannot change the already committed result. */ }
      }
      if(originReceipt)return{status:outcome.status,sourceEventId:originReceipt.sourceEventId,durablyAccepted:true as const};
    },
  };
}
