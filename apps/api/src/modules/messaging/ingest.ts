import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { OrganizationTransaction } from "../../db/tenant-transaction.js";
import type { MessagingRepository } from "./repository.js";
import { registerPendingMedia } from "./media-store.js";
import type { MessageContent } from "./types.js";
import { safeMediaName } from "@jrc/providers";
import {findChatCsatReplyConversation} from '../integrations/chatwoot-chat-csat.js';

const incomingBase = z.object({
  id: z.string().min(1).max(256),
  from: z.string().regex(/^[1-9]\d{7,14}$/),
  timestamp: z.string().regex(/^\d{1,12}$/),
});
const mediaSchema = z.object({
  id: z.string().regex(/^[1-9]\d{4,63}$/),
  caption: z.string().max(1024).optional(),
  filename: z.string().max(256).optional(),
});
const replySchema = z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(1024) });
const contactSchema = z.object({
  name: z.object({ formatted_name: z.string().min(1).max(512) }),
  phones: z.array(z.object({ phone: z.string().min(1).max(64) })).max(20).default([]),
});
const incomingSchema = z.discriminatedUnion("type", [
  incomingBase.extend({
    type: z.literal("text"),
    text: z.object({ body: z.string().min(1).max(4096) }),
  }),
  incomingBase.extend({ type: z.literal("image"), image: mediaSchema }),
  incomingBase.extend({ type: z.literal("audio"), audio: mediaSchema.extend({ voice: z.boolean().optional() }) }),
  incomingBase.extend({ type: z.literal("video"), video: mediaSchema }),
  incomingBase.extend({ type: z.literal("document"), document: mediaSchema }),
  incomingBase.extend({ type: z.literal("sticker"), sticker: mediaSchema }),
  incomingBase.extend({ type: z.literal("button"), button: z.object({ text: z.string().min(1).max(1024), payload: z.string().max(1024).optional() }) }),
  incomingBase.extend({ type: z.literal("interactive"), interactive: z.discriminatedUnion("type", [
    z.object({type:z.literal("nfm_reply"),nfm_reply:z.object({name:z.literal("flow"),response_json:z.string().max(16384)})}),
    z.object({ type: z.literal("button_reply"), button_reply: replySchema }),
    z.object({ type: z.literal("list_reply"), list_reply: replySchema.extend({ description: z.string().max(1024).optional() }) }),
  ]) }),
  incomingBase.extend({ type: z.literal("contacts"), contacts: z.array(contactSchema).min(1).max(20) }),
  incomingBase.extend({ type: z.literal("location"), location: z.object({
    latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
    name: z.string().max(512).optional(), address: z.string().max(1024).optional(),
  }) }),
]);
const envelopeSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        changes: z
          .array(
            z.object({
              field: z.literal("messages"),
              value: z.object({
                metadata: z.object({
                  phone_number_id: z.string().min(1).max(64),
                }),
                messages: z.array(incomingSchema).max(100).default([]),
                statuses: z
                  .array(
                    z.object({
                      id: z.string().min(1).max(256),
                      timestamp: z.string().regex(/^\d{1,12}$/),
                      status: z.enum(["sent", "delivered", "read", "played", "failed"]),
                    }),
                  )
                  .max(100)
                  .default([]),
              }),
            }),
          )
          .max(100),
      }),
    )
    .max(100),
});
export interface MetaAssetBinding {
  organizationId: string;
  channelId: string;
}
export function loadMetaAssetBindings(
  serialized: string,
): Record<string, MetaAssetBinding> {
  try {
    if (Buffer.byteLength(serialized) > 1_048_576) throw new Error();
    return z
      .record(
        z.string().regex(/^[1-9]\d{4,63}$/),
        z.strictObject({ organizationId: z.uuid(), channelId: z.uuid() }),
      )
      .parse(JSON.parse(serialized));
  } catch {
    throw new Error("INVALID_META_ASSET_BINDINGS");
  }
}
export interface MetaIngestOptions {
  partnerChannel?: string;
  flowReceiver?:import("./flow-replies.js").FlowReceiver;
  repository: MessagingRepository;
  bindings: Readonly<Record<string, MetaAssetBinding>>;
  resolveBinding?(
    phoneId: string,
    wabaId: string,
  ): Promise<MetaAssetBinding | undefined>;
  transact<T>(
    organizationId: string,
    operation: OrganizationTransaction<T>,
  ): Promise<T>;
}
/** Call only after raw-byte signature verification. Media descriptors contain IDs, never remote URLs. */
export function createMetaIngestor(options: MetaIngestOptions) {
  return async (rawPayload: unknown): Promise<void> => {
    const parsed = envelopeSchema.safeParse(rawPayload);
    if (!parsed.success) throw new Error("META_EVENT_UNSUPPORTED");
    if(!options.flowReceiver&&parsed.data.entry.some(entry=>entry.changes.some(change=>change.value.messages.some(message=>message.type==="interactive"&&message.interactive.type==="nfm_reply"))))throw new Error("META_EVENT_UNSUPPORTED");
    for (const entry of parsed.data.entry) {
      for (const change of entry.changes) {
        const phoneId = change.value.metadata.phone_number_id;
        const binding =
          (await options.resolveBinding?.(phoneId, entry.id)) ??
          (Object.hasOwn(options.bindings, phoneId)
            ? options.bindings[phoneId]
            : undefined);
        if (!binding) throw new Error("META_ASSET_NOT_BOUND");
        await options.transact(binding.organizationId, async (tx) => {
          const channel = await options.repository.findChannel(
            tx,
            binding.organizationId,
            binding.channelId,
            { lock: true },
          );
          if (
            !channel ||
            channel.phoneNumberId !== phoneId ||
            channel.wabaId !== entry.id
          )
            throw new Error("META_ASSET_NOT_BOUND");
          // A callback retry can reference a different media ID for the same WAMID.
          // Serialize only this dual-app channel. Keep the journal constraint as the final arbiter.
          const known = new Set<string>();
          const earlyCheck = Boolean(options.partnerChannel) && options.partnerChannel === binding.channelId &&
            channel.id === binding.channelId && change.value.messages.length > 0;
          if (earlyCheck) {
            await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', ['meta-ingress:' + channel.id]);
            const prior = await tx.query<{event_key:string}>(
              'SELECT event_key FROM messaging_inbox_events WHERE organization_id=$1 AND channel_id=$2 AND event_key=ANY($3::text[])',
              [binding.organizationId,channel.id,change.value.messages.map(m => 'meta:' + m.id)]);
            for (const event of prior.rows) known.add(event.event_key);
          }
          for (const message of change.value.messages) {
            if (earlyCheck) {
              if (known.has('meta:' + message.id)) continue;
              known.add('meta:' + message.id);
            }
            const occurredAt = new Date(Number(message.timestamp) * 1000);
            if (
              !Number.isFinite(occurredAt.getTime()) ||
              occurredAt.getTime() > Date.now() + 300_000
            )
              throw new Error("INVALID_META_TIMESTAMP");
            if(message.type==="interactive"&&message.interactive.type==="nfm_reply"){
              await options.flowReceiver!(tx,{organizationId:binding.organizationId,channelId:binding.channelId,sender:message.from},message.id,message.interactive);
              continue;
            }
            const contact = await options.repository.upsertContact(tx, {
              id: randomUUID(),
              organizationId: binding.organizationId,
              externalId: message.from,
              displayName: null,
              consentStatus: "UNKNOWN",
              consentUpdatedAt: null,
            });
            const survey=message.type==='text'?await findChatCsatReplyConversation(tx,{
              organizationId:binding.organizationId,channelId:channel.id,contactId:contact.id,providerMessageId:message.id,
              content:{type:'TEXT',text:message.text.body},occurredAt}):undefined;
            const conversation = survey?(await options.repository.findConversation(tx,binding.organizationId,survey))!:
              await options.repository.getOrCreateConversation(tx, {
                id: randomUUID(),
                organizationId: binding.organizationId,
                channelId: channel.id,
                contactId: contact.id,
              });
            let content: MessageContent;
            if (message.type === "text")
              content = { type: "TEXT", text: message.text.body };
            else if (message.type === "button")
              content = { type: "TEXT", text: message.button.text };
            else if (message.type === "interactive") {
              if(message.interactive.type==="nfm_reply")throw new Error("META_EVENT_UNSUPPORTED");
              const reply = message.interactive.type === "button_reply"
                ? message.interactive.button_reply : message.interactive.list_reply;
              content = { type: "TEXT", text: reply.title };
            } else if (message.type === "contacts") {
              content = { type: "TEXT", text: message.contacts.map(contact => {
                const phones = contact.phones.map(phone => phone.phone).join(", ");
                return phones ? `${contact.name.formatted_name}: ${phones}` : contact.name.formatted_name;
              }).join("\n") };
            } else if (message.type === "location") {
              const label = [message.location.name, message.location.address].filter(Boolean).join(" — ");
              content = { type: "TEXT", text: `${label ? `${label}\n` : ""}${message.location.latitude}, ${message.location.longitude}` };
            }
            else {
              const media =
                message.type === "image"
                  ? message.image
                  : message.type === "audio"
                    ? message.audio
                    : message.type === "video"
                      ? message.video
                      : message.type === "sticker"
                        ? message.sticker
                        : message.document;
              const fileName = safeMediaName(media.filename ?? message.type);
              const mediaId = await registerPendingMedia(
                tx,
                binding.organizationId,
                channel.id,
                {
                  source: "META",
                  sourceKey: media.id,
                  kind: message.type,
                  fileName,
                  descriptor: { mediaId: media.id },
                },
              );
              content = {
                type: "MEDIA",
                mediaId,
                kind: message.type,
                fileName,
                ...(message.type==='audio' && message.audio.voice ? {voice:true as const} : {}),
                ...(media.caption ? { caption: media.caption } : {}),
              };
            }
            await options.repository.recordIncoming(tx, {
              id: randomUUID(),
              organizationId: binding.organizationId,
              channelId: binding.channelId,
              conversationId: conversation.id,
              webhookEventKey: `meta:${message.id}`,
              upstreamMessageId: message.id,
              content,
              occurredAt,
              ...(survey?{scheduleBot:false}:{}),
            });
          }
          for (const status of change.value.statuses) {
            const occurredAt = new Date(Number(status.timestamp) * 1000);
            if (
              !Number.isFinite(occurredAt.getTime()) ||
              occurredAt.getTime() > Date.now() + 300_000
            )
              throw new Error("INVALID_META_TIMESTAMP");
            const states = {
              sent: "SENT",
              delivered: "DELIVERED",
              read: "READ",
              // The current status model tops out at READ. A playback receipt
              // is at least that strong and must not reject the rest of a batch.
              played: "READ",
              failed: "FAILED",
            } as const;
            await options.repository.recordStatusEvent(tx, {
              organizationId: binding.organizationId,
              channelId: binding.channelId,
              upstreamMessageId: status.id,
              state: states[status.status],
              occurredAt,
            });
          }
        });
      }
    }
  };
}
