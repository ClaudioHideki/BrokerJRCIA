import { createHmac, randomUUID } from "node:crypto";
import {
  WhatsAppFlowConfig,
  whatsAppFlowPreview,
  type WhatsAppFlowResponse,
} from "@jrc/contracts";
import type { TenantTransaction } from "../../db/tenant-transaction.js";
import { createMetaFlowReceiver } from "./flow-replies.js";

type Asset = {
  organizationId: string;
  wabaId: string;
  flowId: string;
  status: "PUBLISHED" | "DRAFT";
  screens: string[];
};
type Input = {
  organizationId: string;
  inboxId: string;
  sender: string;
  nodeId: string;
  config: unknown;
};
type Resume = (
  tx: TenantTransaction,
  org: string,
  channel: string,
  event: WhatsAppFlowResponse,
) => Promise<void>;

// Inject the server-side catalogue, never accept asset attestations from the browser.
export function createMetaFlowStore(
  secret: Buffer,
  lookup: (org: string, waba: string, flow: string) => Promise<Asset | null>,
  resume: Resume,
) {
  if (secret.length < 32) throw Error("FLOW_KEY_INVALID");
  const digest = (...parts: string[]) =>
    createHmac("sha256", secret).update(JSON.stringify(parts)).digest("hex");
  const subject = (org: string, channel: string, sender: string) =>
    digest("sender", org, channel, sender);
  const token = (org: string, id: string) => digest("flow", org, id);
  return {
    async prepare(tx: TenantTransaction, input: Input) {
      const { organizationId: org, inboxId, sender, nodeId } = input;
      const config = WhatsAppFlowConfig.parse(input.config);
      if (!/^\d{5,15}$/.test(sender) || !nodeId.trim() || nodeId.length > 100)
        throw Error("FLOW_TARGET_INVALID");
      const account = (
        await tx.query<{
          channel_id: string;
          waba_id: string;
          phone_number_id: string;
        }>(
          `
   SELECT m.channel_id,m.waba_id,m.phone_number_id FROM meta_connections m JOIN meta_inboxes i
   ON i.organization_id=m.organization_id AND i.connection_id=m.id
   WHERE m.organization_id=$1 AND i.id=$2 AND m.id=$3 AND m.status='READY'
   AND (m.token_expires_at IS NULL OR m.token_expires_at>now()) FOR UPDATE OF m`,
          [org, inboxId, config.connectionId],
        )
      ).rows[0];
      if (!account) throw Error("FLOW_ACCOUNT_UNAVAILABLE");
      const asset = await lookup(org, account.waba_id, config.flowId);
      if (
        !asset ||
        asset.organizationId !== org ||
        asset.wabaId !== account.waba_id ||
        asset.flowId !== config.flowId ||
        asset.status !== "PUBLISHED" ||
        !asset.screens.includes(config.screen)
      )
        throw Error("FLOW_ASSET_UNAVAILABLE");
      const key = subject(org, account.channel_id, sender),
        waitId = randomUUID();
      await tx.query(
        "DELETE FROM meta_flow_waits WHERE organization_id=$1 AND connection_id=$2 AND sender_hash=$3 AND receipt_hash IS NULL AND deadline<=clock_timestamp()",
        [org, config.connectionId, key],
      );
      const inserted = await tx.query(
        `INSERT INTO meta_flow_waits(id,organization_id,connection_id,sender_hash,node_id,response_field,deadline)
  VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+make_interval(secs=>$7)) ON CONFLICT DO NOTHING`,
        [
          waitId,
          org,
          config.connectionId,
          key,
          nodeId,
          config.responseField,
          config.timeoutSeconds,
        ],
      );
      if (!inserted.rowCount) throw Error("FLOW_ALREADY_WAITING");
      const preview = whatsAppFlowPreview(config)!;
      return {
        waitId,
        phoneNumberId: account.phone_number_id,
        payload: {
          messaging_product: "whatsapp",
          to: sender,
          type: "interactive",
          interactive: {
            ...preview,
            action: {
              ...preview.action,
              parameters: {
                ...preview.action.parameters,
                flow_token: token(org, waitId),
              },
            },
          },
        },
      };
    },
    receive: createMetaFlowReceiver({
      async lockCurrent(tx, scope) {
        const { organizationId: org, channelId: channel, sender } = scope;
        const row = (
          await tx.query<{
            id: string;
            node_id: string;
            response_field: string;
            deadline: Date;
          }>(
            `
   SELECT w.id,w.node_id,w.response_field,w.deadline FROM meta_flow_waits w JOIN meta_connections m
    ON w.organization_id=m.organization_id AND w.connection_id=m.id
   WHERE w.organization_id=$1 AND m.channel_id=$2 AND w.sender_hash=$3 AND w.receipt_hash IS NULL
    AND w.deadline>clock_timestamp() AND m.status='READY' FOR UPDATE OF w`,
            [org, channel, subject(org, channel, sender)],
          )
        ).rows[0];
        return row
          ? {
              ...scope,
              waitId: row.id,
              nodeId: row.node_id,
              field: row.response_field,
              deadlineAt: row.deadline.getTime(),
              token: token(org, row.id),
            }
          : null;
      },
      async consumeOnce(
        tx,
        { organizationId: org, channelId, messageId, event },
      ) {
        const result = await tx.query(
          `UPDATE meta_flow_waits w SET receipt_hash=$3
   WHERE w.organization_id=$1 AND w.id=$2 AND w.receipt_hash IS NULL AND w.deadline>clock_timestamp()
   AND NOT EXISTS(SELECT 1 FROM meta_flow_waits p WHERE p.organization_id=$1 AND p.connection_id=w.connection_id AND p.receipt_hash=$3)`,
          [org, event.waitId, digest("receipt", org, channelId, messageId)],
        );
        if (result.rowCount) await resume(tx, org, channelId, event);
      },
    }),
  };
}
