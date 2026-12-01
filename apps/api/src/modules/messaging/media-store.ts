import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  MediaError,
  MAX_QR_MEDIA_BYTES,
  MAX_MEDIA_BYTES,
  safeMediaName,
  validateMedia,
  validateQrMedia,
  validateUploadMedia,
  type BinaryMedia,
  type MediaKind,
} from "@jrc/providers";
import type {
  TenantTransaction,
  OrganizationTransaction,
} from "../../db/tenant-transaction.js";
import { createIntegrationSecrets } from "../integrations/secrets.js";
import type { DurablePrivateMediaStore, PrivateMediaReadControl } from "./durable-private-media.js";
const descriptor = z.discriminatedUnion("source", [
  z.object({source:z.literal('UPLOAD'),descriptor:z.union([
    z.strictObject({rootAutomationId:z.uuid(),idempotencyKey:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/u)}),
    z.strictObject({uploadKind:z.literal('PARTNER'),apiKeyId:z.uuid(),idempotencyKey:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/u),requestHash:z.string().regex(/^[a-f0-9]{64}$/u),mimeType:z.string().min(1),byteSize:z.number().int().positive().max(16*1024*1024)}),
    z.strictObject({uploadKind:z.literal('HISTORY'),referenceId:z.uuid(),runId:z.uuid(),captureScopeKey:z.string().regex(/^[a-f0-9]{64}$/u),
      sha256:z.string().regex(/^[a-f0-9]{64}$/u),mimeType:z.string().min(1),byteSize:z.number().int().positive().max(16*1024*1024)}),
  ])}),
  z.object({
    source: z.literal("QR"),
    descriptor: z.strictObject({ messageId: z.string().min(1).max(256),inboundNotice:z.literal(true).optional(),declaredBytes:z.number().int().positive().optional(),
      lastDownload:z.strictObject({requested:z.boolean(),elapsedMs:z.number().int().nonnegative(),decodedBytes:z.number().int().nonnegative(),
        responseBytes:z.number().int().nonnegative().optional()}).optional() }),
  }),
  z.object({
    source: z.literal("META"),
    descriptor: z.strictObject({
      mediaId: z.string().regex(/^[1-9]\d{4,63}$/),
    }),
  }),
  z.object({
    source: z.literal("CHATWOOT"),
    descriptor: z.union([z.strictObject({integrationId:z.uuid(),conversationId:z.number().int().positive(),messageId:z.number().int().positive(),attachmentId:z.number().int().positive()}),
      z.strictObject({integrationId:z.uuid(),conversationId:z.number().int().positive(),messageId:z.number().int().positive(),attachmentId:z.number().int().positive(),
        groupReply:z.literal(true),destinationRevision:z.number().int().positive(),credentialRevision:z.number().int().positive()}),
      z.strictObject({integrationId:z.uuid(),conversationId:z.number().int().positive(),messageId:z.number().int().positive(),attachmentId:z.number().int().positive(),
        humanReplyProof:z.string().regex(/^[a-f0-9]{64}$/u),recipientProof:z.string().regex(/^[a-f0-9]{64}$/u),
        accountId:z.number().int().positive(),inboxId:z.number().int().positive(),
        destinationRevision:z.number().int().positive(),credentialRevision:z.number().int().positive()})]),
  }),
]);
export interface MediaAsset {
  id: string;
  organization_id: string;
  channel_id: string;
  source: "QR" | "META" | "CHATWOOT" | "UPLOAD";
  source_key: string;
  kind: MediaKind;
  file_name: string;
  descriptor: Record<string, unknown>;
  status: string;
  attempts: number;
  lease_token: string;
  last_error: string | null;
  channel_provider?: string;
}
/** Bound reply sources may never be fetched from a replacement destination. */
export function assertChatwootMediaSnapshot(asset:Pick<MediaAsset,'source'|'descriptor'>,current:{destinationRevision:number|undefined;credentialRevision:number;accountId?:number;inboxId?:number}){
  const {descriptor:d}=asset, human=typeof d.humanReplyProof==='string';
  if(asset.source==='CHATWOOT'&&(d.groupReply===true||human)&&
    (d.destinationRevision!==current.destinationRevision||d.credentialRevision!==current.credentialRevision||
      human&&(d.accountId!==current.accountId||d.inboxId!==current.inboxId)))throw new MediaError('MEDIA_CONTEXT_CHANGED');
}
export interface MediaRegistration {
  source: MediaAsset["source"];
  sourceKey: string;
  kind: MediaKind;
  fileName: string;
  descriptor: Record<string, unknown>;
}
export async function registerPendingMedia(
  tx: TenantTransaction,
  org: string,
  channel: string,
  input: MediaRegistration,
  capturedReferenceId?: string,
): Promise<string> {
  const parsed = descriptor.parse(input);
  const sourceKey = z.string().min(1).max(512).parse(input.sourceKey);
  const kind = z
    .enum(["image", "audio", "video", "document", "sticker"])
    .parse(input.kind);
  const row = (
    await tx.query<{ id: string }>(
      `INSERT INTO messaging_media(id,organization_id,channel_id,source,source_key,kind,file_name,descriptor) VALUES(COALESCE($8::uuid,gen_random_uuid()),$1,$2,$3,$4,$5,$6,$7::jsonb)
 ON CONFLICT(organization_id,channel_id,source,source_key) DO UPDATE SET source_key=messaging_media.source_key RETURNING id`,
      [
        org,
        channel,
        parsed.source,
        sourceKey,
        kind,
        safeMediaName(input.fileName),
        JSON.stringify(parsed.descriptor),
        capturedReferenceId ?? null,
      ],
    )
  ).rows[0];
  return row!.id;
}
export interface MediaStoreOptions {
  encryptionKey: string;
  maxStorageBytes?: number;
  groupPausedOrganizations?: ReadonlySet<string>;
  qrMedia20Organizations?: ReadonlySet<string>;
  transact<T>(org: string, op: OrganizationTransaction<T>): Promise<T>;
  download(asset: MediaAsset): Promise<BinaryMedia>;
  /** Trusted server port; use the same logical quota as this facade. */
  privateStore?: Pick<DurablePrivateMediaStore, "stage" | "dispatchPut" | "runOnce" | "read">;
}
export type MediaUploadIdentity = {rootAutomationId:string;idempotencyKey:string} | {
  uploadKind:'PARTNER';apiKeyId:string;idempotencyKey:string;sha256:string;requestHash:string;
};
export type HistoryMediaUploadIdentity={uploadKind:'HISTORY';referenceId:string;runId:string;captureScopeKey:string;sha256:string};
/** Bind replay to validated content and metadata in this tenant/channel/key. */
export function partnerMediaUploadRequestHash(org:string,channel:string,apiKeyId:string,input:BinaryMedia):string {
  return createHash('sha256').update(JSON.stringify(['partner-media-upload-v1',org,channel,apiKeyId,
    createHash('sha256').update(input.bytes).digest('hex'),input.mimeType,input.kind,safeMediaName(input.fileName)])).digest('hex');
}
export function createMediaStore(options: MediaStoreOptions) {
  const vault = createIntegrationSecrets(options.encryptionKey),
    tx = options.transact,
    privateStore = options.privateStore;
  const maximum = z
    .number()
    .int()
    .positive()
    .max(1_099_511_627_776)
    .parse(options.maxStorageBytes ?? 1_073_741_824);
  const store = {
    async writeHistoryUpload(org:string,channel:string,identity:HistoryMediaUploadIdentity,input:BinaryMedia,
      control:PrivateMediaReadControl&{authorize:NonNullable<PrivateMediaReadControl['authorize']>}):Promise<string>{
      if(typeof control?.authorize!=='function')throw new MediaError('MEDIA_UPLOAD_AUTHORITY_REQUIRED');
      return store.writeUpload(org,channel,identity,input,control);
    },
    async writeUpload(org:string,channel:string,identity:MediaUploadIdentity|HistoryMediaUploadIdentity,input:BinaryMedia,control?:PrivateMediaReadControl):Promise<string>{
      const file={...input,bytes:new Uint8Array(input.bytes),fileName:safeMediaName(input.fileName)};
      const history='uploadKind' in identity&&identity.uploadKind==='HISTORY';
      if(history)validateMedia(file);else validateUploadMedia(file);
      const sha256=createHash('sha256').update(file.bytes).digest('hex');
      const partner='uploadKind' in identity&&identity.uploadKind==='PARTNER';
      if(history&&(typeof control?.authorize!=='function'||identity.sha256!==sha256))throw new MediaError('MEDIA_UPLOAD_IDEMPOTENCY_CONFLICT');
      if(partner&&(identity.sha256!==sha256||identity.requestHash!==partnerMediaUploadRequestHash(org,channel,identity.apiKeyId,file)))throw new MediaError('MEDIA_UPLOAD_IDEMPOTENCY_CONFLICT');
      const sourceKey=history?`history:${identity.captureScopeKey}:${identity.runId}:${identity.referenceId}`:partner?`partner:${identity.apiKeyId}:${identity.idempotencyKey}`:
        'rootAutomationId' in identity?`${identity.rootAutomationId}:${identity.idempotencyKey}`:'';
      const uploadDescriptor=partner||history?{...identity,sha256,mimeType:file.mimeType,byteSize:file.bytes.byteLength}:{...identity,sha256};descriptor.parse({source:'UPLOAD',descriptor:uploadDescriptor});
      const id=await tx(org,async t=>{
        await control?.authorize?.(t);
        if(!(await t.query<{open:boolean}>('select media_private_channel_open($1,$2) as open',[org,channel])).rows[0]?.open)throw new MediaError('RESOURCE_DELETING');
        const id=await registerPendingMedia(t,org,channel,{source:'UPLOAD',sourceKey,kind:file.kind,fileName:file.fileName,descriptor:uploadDescriptor},history?identity.referenceId:undefined);
        const existing=(await t.query<MediaAsset>('select * from messaging_media where organization_id=$1 and id=$2',[org,id])).rows[0];
        if(!existing||existing.descriptor.sha256!==sha256||existing.kind!==file.kind||existing.file_name!==file.fileName
          ||partner&&(existing.descriptor.uploadKind!=='PARTNER'||existing.descriptor.apiKeyId!==identity.apiKeyId||existing.descriptor.idempotencyKey!==identity.idempotencyKey||existing.descriptor.requestHash!==identity.requestHash)
          ||history&&(id!==identity.referenceId||existing.descriptor.uploadKind!=='HISTORY'||existing.descriptor.runId!==identity.runId||existing.descriptor.captureScopeKey!==identity.captureScopeKey))throw new MediaError('MEDIA_UPLOAD_IDEMPOTENCY_CONFLICT');
        return id;
      });
      if(privateStore){
        const ready=await tx(org,async t=>{await control?.authorize?.(t);return (await t.query<{status:string;sha256:string;mime_type:string}>('select status,sha256,mime_type from messaging_media where organization_id=$1 and id=$2',[org,id])).rows[0];});
        if(ready?.status==='READY'){if(ready.sha256!==sha256||ready.mime_type!==file.mimeType)throw new MediaError('MEDIA_UPLOAD_IDEMPOTENCY_CONFLICT');return id;}
        const staged=await privateStore.stage(org,id,file,{...(control?.authorize?{authorize:control.authorize}:{})});await privateStore.dispatchPut(org,staged.objectId);
        await tx(org,async t=>{await control?.authorize?.(t);});return id;
      }
      await tx(org,async t=>{
        await control?.authorize?.(t);
        if(!(await t.query<{open:boolean}>('select media_private_channel_open($1,$2) as open',[org,channel])).rows[0]?.open)throw new MediaError('RESOURCE_DELETING');
        await t.query("select pg_advisory_xact_lock(hashtextextended('media-storage:'||$1,0))",[org]);
        const existing=(await t.query<{status:string;sha256:string;mime_type:string}>('select status,sha256,mime_type from messaging_media where organization_id=$1 and id=$2 for update',[org,id])).rows[0];
        if(existing?.status==='READY'){if(existing.sha256!==sha256||existing.mime_type!==file.mimeType)throw new MediaError('MEDIA_UPLOAD_IDEMPOTENCY_CONFLICT');return;}
        const used=Number((await t.query<{bytes:string}>(`select coalesce((select sum(byte_size) from messaging_media where organization_id=$1 and storage_backend='INLINE_V1'),0)+coalesce((select sum(reserved_bytes) from media_private_objects where organization_id=$1),0) as bytes`,[org])).rows[0]!.bytes);
        if(used+file.bytes.byteLength>maximum)throw new MediaError('MEDIA_STORAGE_LIMIT');
        const encrypted=vault.encrypt(`${org}:media:${id}`,Buffer.from(file.bytes).toString('base64'));
        await t.query(`update messaging_media set encrypted_data=$3,byte_size=$4,sha256=$5,mime_type=$6,status='READY',last_error=NULL,updated_at=now() where organization_id=$1 and id=$2 and source='UPLOAD' and status='PENDING'`,[org,id,encrypted,file.bytes.byteLength,sha256,file.mimeType]);
      });return id;
    },
    async read(org: string, id: string, control?: PrivateMediaReadControl): Promise<BinaryMedia> {
      if (privateStore) return privateStore.read(org, id, control);
      const row = await tx(
        org,
        async (t) => {
          await control?.authorize?.(t);
          return (
            await t.query<
              MediaAsset & {
                encrypted_data: string;
                mime_type: string;
                sha256: string;
                storage_backend: string;
                private_object_id: string | null;
              }
            >(
              "SELECT * FROM messaging_media WHERE organization_id=$1 AND id=$2",
              [org, id],
            )
          ).rows[0];
        },
      );
      if (!row) throw new MediaError("MEDIA_NOT_FOUND");
      if (row.storage_backend === "PRIVATE_OBJECT" || row.private_object_id)
        throw new MediaError("MEDIA_OBJECT_BACKEND_UNAVAILABLE", true);
      if (row.status !== "READY")
        throw new MediaError(
          row.status === "FAILED"
            ? (row.last_error ?? "MEDIA_DOWNLOAD_FAILED")
            : "MEDIA_NOT_READY",
          row.status !== "FAILED",
        );
      const bytes = new Uint8Array(
        Buffer.from(
          vault.decrypt(`${org}:media:${id}`, row.encrypted_data),
          "base64",
        ),
      );
      if (createHash("sha256").update(bytes).digest("hex") !== row.sha256)
        throw new MediaError("MEDIA_INTEGRITY_FAILED");
      if (control?.authorize) await tx(org, async t => { await control.authorize!(t); });
      return {
        bytes,
        mimeType: row.mime_type,
        fileName: row.file_name,
        kind: row.kind,
      };
    },
    async runOnce(org: string): Promise<void> {
      // Inspect/dispatch one durable private operation, then independently
      // service a pending download. UNKNOWN/MISSING does not starve ingress.
      await privateStore?.runOnce(org);
      const individualDownloads = options.groupPausedOrganizations?.has(org)
        ? " AND NOT ((source='QR' AND source_key LIKE 'group:%') OR (source='CHATWOOT' AND descriptor @> jsonb_build_object('groupReply',true)))"
        : "";

      const asset = await tx(org, async (t) => {
        if (privateStore && !(await t.query<{ active: boolean }>("SELECT tenant_is_active($1) AS active", [org])).rows[0]!.active) return;
        await t.query(
          `UPDATE messaging_media SET status='PENDING',lease_token=NULL,lease_expires_at=NULL WHERE organization_id=$1 AND storage_backend='INLINE_V1' AND private_object_id IS NULL AND status='DOWNLOADING' AND lease_expires_at<now()${individualDownloads}`,
          [org],
        );
        const candidate = (
          await t.query<{ id: string }>(
            `SELECT id FROM messaging_media WHERE organization_id=$1 AND storage_backend='INLINE_V1' AND private_object_id IS NULL AND status='PENDING' AND source<>'UPLOAD' AND available_at<=now()${individualDownloads} ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1`,
            [org],
          )
        ).rows[0];
        if (!candidate) return;
        return (
          await t.query<MediaAsset>(
            "UPDATE messaging_media SET status='DOWNLOADING',attempts=attempts+1,lease_token=$3,lease_expires_at=now()+interval '2 minutes',updated_at=now() WHERE organization_id=$1 AND id=$2 RETURNING *, (SELECT c.provider FROM messaging_channels c WHERE c.organization_id=messaging_media.organization_id AND c.id=messaging_media.channel_id) AS channel_provider",
            [org, candidate.id, randomUUID()],
          )
        ).rows[0];
      });
      if (!asset) return;
      const measure=asset.source==='QR'&&asset.descriptor.inboundNotice===true;
      const started=performance.now();
      const measured:{requested:boolean;elapsedMs:number;decodedBytes:number;responseBytes?:number}={requested:false,elapsedMs:0,decodedBytes:0};
      try {
        descriptor.parse(asset);
        const declared = asset.source==='QR' ? asset.descriptor.declaredBytes : undefined;
        const largeQr = options.qrMedia20Organizations?.has(org) === true &&
          (asset.source==='QR' || asset.source==='CHATWOOT' && asset.channel_provider==='BAILEYS');
        if(typeof declared==='number' && declared>(largeQr ? MAX_QR_MEDIA_BYTES : MAX_MEDIA_BYTES))throw new MediaError('MEDIA_SIZE_LIMIT');
        measured.requested=true;
        const file = await options.download(asset);
        measured.elapsedMs=Math.round(performance.now()-started);
        measured.decodedBytes=file.bytes.byteLength;
        if(file.downloadResponseBytes!==undefined)measured.responseBytes=file.downloadResponseBytes;
        (largeQr ? validateQrMedia : validateMedia)(file);
        if(typeof declared==='number' && file.bytes.byteLength!==declared)throw new MediaError('MEDIA_LENGTH_MISMATCH',true);
        if(measure)await tx(org,t=>t.query(`UPDATE messaging_media SET descriptor=jsonb_set(descriptor,'{lastDownload}',$4::jsonb)
          WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='DOWNLOADING'`,[org,asset.id,asset.lease_token,JSON.stringify(measured)]));
        if (privateStore) {
          const staged = await privateStore.stage(org, asset.id, file, { downloadLeaseToken: asset.lease_token, qr:largeQr });
          await privateStore.dispatchPut(org, staged.objectId);
          return;
        }
        const encrypted = vault.encrypt(
          `${org}:media:${asset.id}`,
          Buffer.from(file.bytes).toString("base64"),
        );
        await tx(org, async (t) => {
          await t.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('media-storage:'||$1,0))",
            [org],
          );
          const used = Number(
            (
              await t.query<{ bytes: string }>(
                `SELECT coalesce((SELECT sum(byte_size) FROM messaging_media WHERE organization_id=$1 AND storage_backend='INLINE_V1'),0)
                 +coalesce((SELECT sum(reserved_bytes) FROM media_private_objects WHERE organization_id=$1),0) AS bytes`,
                [org],
              )
            ).rows[0]!.bytes,
          );
          if (used + file.bytes.length > maximum)
            throw new MediaError("MEDIA_STORAGE_LIMIT");
          await t.query(
            `UPDATE messaging_media SET encrypted_data=$4,byte_size=$5,sha256=$6,mime_type=$7,kind=$8,file_name=$9,status='READY',lease_token=NULL,lease_expires_at=NULL,last_error=NULL,updated_at=now()
       WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='DOWNLOADING'`,
            [
              org,
              asset.id,
              asset.lease_token,
              encrypted,
              file.bytes.length,
              createHash("sha256").update(file.bytes).digest("hex"),
              file.mimeType,
              file.kind,
              safeMediaName(file.fileName),
            ],
          );
        });
      } catch (error) {
        if(!measured.elapsedMs && measured.requested)measured.elapsedMs=Math.round(performance.now()-started);
        if(error instanceof MediaError && error.downloadResponseBytes!==undefined)measured.responseBytes=error.downloadResponseBytes;
        if(error instanceof MediaError && error.decodedDownloadBytes!==undefined)measured.decodedBytes=error.decodedDownloadBytes;
        const retry =
          (!(error instanceof MediaError) || error.retrySafe) &&
          asset.attempts < 6;
        const code =
          error instanceof MediaError ? error.code : "MEDIA_DOWNLOAD_FAILED";
        await tx(org, (t) =>
          t.query(
            `UPDATE messaging_media SET status=$4,last_error=$5,lease_token=NULL,lease_expires_at=NULL,available_at=now()+($6*interval '1 second'),updated_at=now(),
              descriptor=CASE WHEN $7::jsonb IS NULL THEN descriptor ELSE jsonb_set(descriptor,'{lastDownload}',$7::jsonb) END
     WHERE organization_id=$1 AND id=$2 AND lease_token=$3 AND status='DOWNLOADING' AND storage_backend='INLINE_V1' AND private_object_id IS NULL`,
            [
              org,
              asset.id,
              asset.lease_token,
              retry ? "PENDING" : "FAILED",
              code,
              Math.min(300, 5 * 2 ** asset.attempts),
              measure?JSON.stringify(measured):null,
            ],
          ),
        );
      }
    },
    async retry(org: string, id: string) {
      await tx(org, (t) =>
        t.query(
          "UPDATE messaging_media SET status='PENDING',attempts=0,last_error=NULL,available_at=now(),updated_at=now() WHERE organization_id=$1 AND id=$2 AND status='FAILED' AND storage_backend='INLINE_V1' AND private_object_id IS NULL",
          [org, id],
        ),
      );
    },
  };
  return store;
}
export type MediaStore = ReturnType<typeof createMediaStore>;
