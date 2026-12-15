import { z } from "zod";
import type { MessageContent } from "./types.js";
import type { MediaRegistration } from "./media-store.js";
import { safeMediaName } from "@jrc/providers";
import { contactCardArrival } from './inbound-notices.js';
import { normalizeQrGroupEvents, type QrGroupEvent } from './qr-group-events.js';

export type QrContactEvent = ({
      kind: "message" | "outbound";
      arrivalNotice?: 'CONTACT_CARD';
      upstreamMessageId: string;
      externalId: string;
      displayName: string | null;
      content: MessageContent;
      occurredAt: Date;
    } | {
      kind: "media" | "outbound-media";
      upstreamMessageId: string;
      externalId: string;
      displayName: string | null;
      media: MediaRegistration;
      caption: string;
      occurredAt: Date;
    }) & {lid?:string;recoveredIdentity?:boolean;historical?:boolean;historicalState?:'SENT'|'DELIVERED'|'READ'|'FAILED'};
type WithoutPhone<T> = T extends unknown ? Omit<T,'externalId'> : never;
export type QrUnresolvedContactEvent=WithoutPhone<QrContactEvent>;
export interface QrConnectionEvent {
  kind: 'connection';
  state: 'CONNECTED' | 'DISCONNECTED';
  identity?: string;
  observedAt?: Date;
  disconnect?: { providerCode: number; reason: string };
}

const disconnectReasons = new Map([
  [401, 'LOGGED_OUT'],
  [403, 'FORBIDDEN'],
  [408, 'TRANSPORT_LOSS_OR_TIMEOUT'],
  [411, 'MULTIDEVICE_MISMATCH'],
  [428, 'TRANSPORT_CLOSED'],
  [440, 'SESSION_REPLACED'],
  [500, 'BAD_SESSION'],
  [503, 'PROVIDER_UNAVAILABLE'],
  [515, 'RESTART_REQUIRED'],
]);

export type QrEvent =
  | QrContactEvent
  | {kind:'identity-pending';lid:string;event:QrUnresolvedContactEvent}
  | QrGroupEvent
  | {kind:'group-text';mixedSenderKey?:true;groupJid:string;upstreamMessageId:string;fromMe:boolean;participantJid:string|null;
      participantJidAlt:string|null;content:{type:'TEXT';text:string};occurredAt:Date}
  | {kind:'group-media';mixedSenderKey?:true;groupJid:string;upstreamMessageId:string;fromMe:boolean;participantJid:string|null;
      participantJidAlt:string|null;media:MediaRegistration;caption:string;occurredAt:Date}
  | {kind:'group-status';physicalPeer?:string;groupJid:string;upstreamMessageId:string;state:'SENT'|'DELIVERED'|'READ'|'FAILED'}
  | QrConnectionEvent
  | {
      kind: "status";
      physicalPeer?:string;
      upstreamMessageId: string;
      state: "SENT" | "DELIVERED" | "READ" | "FAILED";
    };
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const id = z.string().min(1).max(256);
const text = z.string().min(1).max(4096);
function declaredFileBytes(raw:unknown):number|undefined {
  let size:unknown=raw;
  if(typeof raw==='string' && /^\d{1,16}$/u.test(raw))size=Number(raw);
  else if(raw && typeof raw==='object'){
    const {low,high}=object(raw);
    if(typeof low!=='number'||!Number.isInteger(low)||low < -2147483648||low>4294967295 ||
       typeof high!=='number'||!Number.isInteger(high)||high<0||high>2097151)return;
    size=high*4294967296+(low>>>0);
  }
  return typeof size==='number'&&Number.isSafeInteger(size)&&size>0?size:undefined;
}
const groupJid=z.string().max(128).regex(/^\d+(?:-\d+)?@g\.us$/u);
const participantJid=z.string().max(128).regex(/^(?:[1-9]\d{6,14}(?::\d+)?@s\.whatsapp\.net|\d+(?::\d+)?@lid)$/u);
export function qrPhone(jid: unknown): string | undefined {
  if (typeof jid !== "string") return;
  return /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/u.exec(jid)?.[1];
}
function lidAddress(jid:unknown):string|undefined{
  return typeof jid==='string' && /^\d{1,30}(?::\d{1,10})?@lid$/u.test(jid)?jid.replace(/:\d+(?=@)/u,''):undefined;
}
/** Separate, bounded history path. Never infer history from the age of a live event.
 * Full-history subscriptions remain opt-in work for the paginated importer.
 * Unsupported history rejects the batch rather than acknowledging discarded facts.
 */
export function normalizeQrHistoryEvent(payload:unknown,expectedInstance:string):Array<QrContactEvent|Extract<QrEvent,{kind:'identity-pending'}>>{
  const envelope=object(payload);
  if(envelope.instance!==expectedInstance)throw new Error('QR_INSTANCE_MISMATCH');
  if(String(envelope.event).toLowerCase().replace(/_/gu,'.')!=='messages.set')throw new Error('QR_HISTORY_EVENT_INVALID');
  if(!Array.isArray(envelope.data))throw new Error('QR_HISTORY_EVENT_INVALID');
  if(envelope.data.length>100)throw new Error('QR_HISTORY_BATCH_LIMIT');
  for(const item of envelope.data){
    const key=object(object(item).key);
    if(typeof key.fromMe!=='boolean'||typeof key.remoteJid!=='string')throw new Error('QR_HISTORY_EVENT_INVALID');
    if(/@(g\.us|broadcast|newsletter)$/u.test(key.remoteJid))throw new Error('QR_HISTORY_CONTENT_UNSUPPORTED');
  }
  const events=normalizeQrEvent({...envelope,event:'messages.upsert'},expectedInstance);
  const history=events.map(event=>{
    if(event.kind==='identity-pending'){
      if(event.event.kind!=='message'&&event.event.kind!=='outbound')throw new Error('QR_HISTORY_CONTENT_UNSUPPORTED');
      return{...event,event:{...event.event,historical:true}};
    }
    if(event.kind!=='message'&&event.kind!=='outbound')throw new Error('QR_HISTORY_CONTENT_UNSUPPORTED');
    return{...event,historical:true};
  });
  const value=(event:typeof history[number])=>event.kind==='identity-pending'?event.event:event;
  return history.sort((a,b)=>value(a).occurredAt.getTime()-value(b).occurredAt.getTime()||value(a).upstreamMessageId.localeCompare(value(b).upstreamMessageId));
}
/** Inputs are authenticated by the route; tenant and instance are resolved from stored bindings. */
export function normalizeQrEvent(
  payload: unknown,
  expectedInstance: string,
  acceptMixedGroupInbound = false,
  acceptInboundNotices = false,
): QrEvent[] {
  const envelope = object(payload);
  if (envelope.instance !== expectedInstance)
    throw new Error("QR_INSTANCE_MISMATCH");
  const event = String(envelope.event).toLowerCase().replace(/_/gu, ".");
  if (['groups.upsert', 'groups.update', 'group.participants.update', 'group-participants.update'].includes(event))
    return normalizeQrGroupEvents(payload, expectedInstance);
  if (event === "connection.update") {
    const data = object(envelope.data), state = data.state, identity = qrPhone(data.wuid);
    let observedAt: Date | undefined;
    if (Object.hasOwn(envelope, 'date_time')) {
      const parsed = z.iso.datetime({ offset: true }).safeParse(envelope.date_time);
      // Evolution's pinned source may label local time as Z. Compare this clock only within its binding.
      if (!parsed.success || !Number.isFinite(Date.parse(parsed.data)))
        throw new Error('QR_CONNECTION_TIMESTAMP_INVALID');
      observedAt = new Date(parsed.data);
    }
    const clock = observedAt ? { observedAt } : {};
    const code = data.statusReason;
    // The pinned Evolution emits a numeric reason and uses 200 when one is missing.
    const disconnect = typeof code === 'number' && Number.isInteger(code) && code >= 400 && code <= 599
      ? {disconnect:{providerCode:code,reason:disconnectReasons.get(code) ?? 'UNKNOWN'}} : {};
    return state === "open"
      ? [{ kind: "connection", state: "CONNECTED", ...(identity ? { identity } : {}), ...clock }]
      : state === "close"
        ? [{ kind: "connection", state: "DISCONNECTED", ...clock, ...disconnect }]
        : [];
  }
  if (!["messages.upsert", "messages.update"].includes(event)) return [];
  const items = Array.isArray(envelope.data) ? envelope.data : [envelope.data];
  if (items.length > 100) throw new Error("QR_EVENT_INVALID");
  try {
    return items.flatMap((item): QrEvent[] => {
      const data = object(item);
      const key = object(data.key);
      if (event === "messages.update") {
        const status = data.status ?? object(data.update).status;
        const states: Record<string, "SENT" | "DELIVERED" | "READ" | "FAILED"> =
          {
            SERVER_ACK: "SENT",
            DELIVERY_ACK: "DELIVERED",
            READ: "READ",
            PLAYED: "READ",
            ERROR: "FAILED",
            "0": "FAILED",
            "2": "SENT",
            "3": "DELIVERED",
            "4": "READ",
            "5": "READ",
          };
        const state = states[String(status)];
        const destination=data.remoteJid??key.remoteJid;
        // Only the native key itself may establish direction, peer and physical ID.
        const exact=key.fromMe===true && typeof key.id==='string' && (data.keyId===undefined || data.keyId===key.id)
          && typeof key.remoteJid==='string' && (data.remoteJid===undefined || data.remoteJid===key.remoteJid);
        const pn=qrPhone(key.remoteJid);
        const peer=exact && (key.remoteJidAlt===undefined || (pn&&qrPhone(key.remoteJidAlt)===pn))
          ? (pn ?? (typeof key.remoteJid==='string'&&key.remoteJid.endsWith('@g.us')?key.remoteJid:undefined)) : undefined;
        const evidence=peer?{physicalPeer:peer}:{};
        if(state && typeof destination==='string' && destination.endsWith('@g.us'))
          return [{kind:'group-status',...evidence,groupJid:groupJid.parse(destination),upstreamMessageId:id.parse(data.keyId??key.id),state}];
        return state
          ? [
              {
                kind: "status",...evidence,
                upstreamMessageId: id.parse(data.keyId ?? key.id),
                state,
              },
            ]
          : [];
      }
      if(typeof key.remoteJid==='string' && key.remoteJid.endsWith('@g.us')) {
        const group=groupJid.parse(key.remoteJid);
        if(typeof key.fromMe!=='boolean')return [];
        const author=key.participant===undefined || key.participant===null ? null : participantJid.parse(key.participant);
        const alt=key.participantAlt===undefined || key.participantAlt===null ? null : participantJid.parse(key.participantAlt);
        if(!key.fromMe && !author)throw new Error('QR_EVENT_INVALID');
        const seconds=z.coerce.number().int().positive().max(253402300799).parse(data.messageTimestamp),occurredAt=new Date(seconds*1000);
        if(occurredAt.getTime()>Date.now()+300000)throw new Error('QR_EVENT_INVALID');
        let message=object(data.message);
        for(let i=0;i<3;i++) {
          const wrapped=object(message.ephemeralMessage??message.viewOnceMessage??message.viewOnceMessageV2??message.documentWithCaptionMessage);
          if(!wrapped.message)break;message=object(wrapped.message);
        }
        if(message.protocolMessage||message.reactionMessage)return [];
        if(message.senderKeyDistributionMessage && (!acceptMixedGroupInbound || key.fromMe))return [];
        const mixed = message.senderKeyDistributionMessage ? { mixedSenderKey:true as const } : {};
        const body=message.conversation??object(message.extendedTextMessage).text;
        if(body===undefined){
          const kind=(['image','audio','video','document','sticker'] as const).find(value=>message[value+'Message']);
          if(!kind)return[];
          const raw=object(message[kind+'Message']),messageId=id.parse(key.id);
          return[{kind:'group-media',...mixed,groupJid:group,upstreamMessageId:messageId,fromMe:key.fromMe,participantJid:author,participantJidAlt:alt,
            occurredAt,caption:typeof raw.caption==='string'?raw.caption.slice(0,1024):'',
            media:{source:'QR',sourceKey:`group:${group}:${messageId}`,kind,fileName:safeMediaName(typeof raw.fileName==='string'?raw.fileName:kind),descriptor:{messageId}}}];
        }
        return [{kind:'group-text',...mixed,groupJid:group,upstreamMessageId:id.parse(key.id),fromMe:key.fromMe,
          participantJid:author,participantJidAlt:alt,content:{type:'TEXT',text:text.parse(body)},occurredAt}];
      }
      if (
        typeof key.remoteJid !== "string" ||
        /@(g\.us|broadcast|newsletter)$/u.test(key.remoteJid)
      )
        return [];
      const externalId = qrPhone(key.remoteJid) ?? qrPhone(key.remoteJidAlt);
      const lid=lidAddress(key.remoteJid)??lidAddress(key.remoteJidAlt);
      if (!externalId&&!lid) throw new Error("QR_EVENT_INVALID");
      const contactEvent=(value:QrUnresolvedContactEvent):QrEvent=>externalId
        ? {...value,externalId,...(lid?{lid}:{})} as QrContactEvent
        : {kind:'identity-pending',lid:lid!,event:value};
      const seconds = z.coerce
        .number()
        .int()
        .positive()
        .max(253402300799)
        .parse(data.messageTimestamp);
      const occurredAt = new Date(seconds * 1000);
      if (occurredAt.getTime() > Date.now() + 300_000)
        throw new Error("QR_EVENT_INVALID");
      let message = object(data.message);
      for (let i = 0; i < 3; i++) {
        const wrapped = object(
          message.ephemeralMessage ??
            message.viewOnceMessage ??
            message.viewOnceMessageV2 ??
            message.documentWithCaptionMessage,
        );
        if (!wrapped.message) break;
        message = object(wrapped.message);
      }
      if (
        message.protocolMessage ||
        message.reactionMessage ||
        message.senderKeyDistributionMessage
      )
        return [];
      const body =
        message.conversation ?? object(message.extendedTextMessage).text;
      if (body === undefined) {
        if(acceptInboundNotices && key.fromMe === false && typeof object(message.contactMessage).vcard === 'string' &&
          Object.keys(message).every(field=>field==='contactMessage'||field==='messageContextInfo')) {
          return [contactEvent({kind:'message',arrivalNotice:'CONTACT_CARD',upstreamMessageId:id.parse(key.id),
            displayName:typeof data.pushName==='string'?data.pushName.slice(0,256):null,occurredAt,
            content:{type:'TEXT',text:contactCardArrival}})];
        }
        const kind = (
          ["image", "audio", "video", "document", "sticker"] as const
        ).find((value) => message[value + "Message"]);
        if (kind) {
          const media = object(message[kind + "Message"]);
          const declaredBytes = acceptInboundNotices && key.fromMe===false ? declaredFileBytes(media.fileLength) : undefined;
          return [
            contactEvent({
              kind: key.fromMe === true ? "outbound-media" : "media",
              upstreamMessageId: id.parse(key.id),
              displayName:
                key.fromMe !== true && typeof data.pushName === "string"
                  ? data.pushName.slice(0, 256)
                  : null,
              occurredAt,
              caption:
                typeof media.caption === "string"
                  ? media.caption.slice(0, 1024)
                  : "",
              media: {
                source: "QR",
                sourceKey: id.parse(key.id),
                kind,
                fileName: safeMediaName(
                  typeof media.fileName === "string" ? media.fileName : kind,
                ),
                descriptor: { messageId: id.parse(key.id),...(acceptInboundNotices && key.fromMe===false?{inboundNotice:true}:{}),
                  ...(declaredBytes===undefined?{}:{declaredBytes}) },
              },
            }),
          ];
        }
      }
      if (body === undefined) throw new Error("QR_CONTENT_UNSUPPORTED");
      return [
        contactEvent({
          kind: key.fromMe === true ? "outbound" : "message",
          upstreamMessageId: id.parse(key.id),
          displayName:
            key.fromMe !== true && typeof data.pushName === "string"
              ? data.pushName.slice(0, 256)
              : null,
          content: { type: "TEXT", text: text.parse(body) },
          occurredAt,
        }),
      ];
    });
  } catch (error) {
    if (error instanceof Error && error.message === "QR_CONTENT_UNSUPPORTED")
      throw error;
    throw new Error("QR_EVENT_INVALID");
  }
}
