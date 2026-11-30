import { z } from "zod";
import { ChatwootDestinationSchema } from './destinations.js';
export const IntegrationStateSchema = z.enum([
  "PENDING",
  "READY",
  "FAILED",
  "UNKNOWN",
  "DISABLED",
]);
export const IntegrationConnectionSchema = z.object({
  id: z.uuid(),
  channelId: z.uuid(),
  inboxId: z.number().int().positive().nullable(),
  name: z.string(),
  status: IntegrationStateSchema,
  lastError: z.string().nullable(),
  webhookUrl: z.url(),
});
export const ChatwootStatusSchema = z.object({
  configured: z.boolean(),
  baseUrl: z.url().nullable(),
  managedBaseUrl: z.url().nullable().optional(),
  destination: ChatwootDestinationSchema.nullable().optional(),
  externalDestinationsEnabled: z.boolean().optional(),
  controlEnabled: z.boolean().optional(),
  embedEnabled: z.boolean().optional(),
  provisioningAvailable: z.boolean(),
  provisioning: z
    .object({
      stage: z.enum(["ACCOUNT", "USER", "ACCESS", "VERIFY", "DONE"]),
      state: z.enum(["PENDING", "RUNNING", "FAILED", "UNKNOWN", "READY"]),
      lastError: z.string().nullable(),
    })
    .nullable()
    .optional(),
  account: z
    .object({
      accountId: z.number().int().positive().nullable(),
      status: IntegrationStateSchema,
      lastError: z.string().nullable(),
      hasCredential: z.boolean(),
      credentialVersion: z.number().int().positive().optional(),
      compatibility: z.enum(['SUPPORTED', 'UNSUPPORTED', 'UNVERIFIED']).optional(),
    })
    .nullable(),
  connections: z.array(IntegrationConnectionSchema),
  jobs: z.record(z.string(), z.number().int().nonnegative()),
});
export const BindChatwootAccountSchema = z.strictObject({
  accountId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  token: z
    .string()
    .min(8)
    .max(4096)
    .regex(/^[^\r\n]+$/u),
});
const connectionDestination = z.strictObject({
  organizationId: z.uuid(),
  accountId: z.number().int().positive(),
  destinationRevision: z.number().int().positive(),
  credentialVersion: z.number().int().positive(),
});
export type ChatwootConnectionDestination = z.infer<typeof connectionDestination>;
export const ConnectChatwootSchema = z
  .strictObject({
    channelId: z.uuid().optional(),
    instanceId: z.uuid().optional(),
    inboxId: z.number().int().positive().optional(),
    expectedDestination: connectionDestination.optional(),
    name: z.string().trim().min(1).max(120),
    replaceExistingWebhook: z.boolean().optional(),
  })
  .refine(
    (v) => Boolean(v.channelId) !== Boolean(v.instanceId),
    "Choose one connection",
  );
export const IntegrationDeliveryIssueCodeSchema = z.enum([
  'CHATWOOT_ATTENDANCE_POLICY_REQUIRES_CONFIGURATION', 'GROUP_CENTRAL_SCOPE_CHANGED',
  'CHATWOOT_INVALID_RESPONSE', 'CHATWOOT_REQUEST_REJECTED', 'MEDIA_DOWNLOAD_FAILED',
  'MEDIA_TYPE_UNSUPPORTED', 'CHATWOOT_OUTCOME_UNKNOWN', 'OTHER',
  'CHATWOOT_HISTORY_UNSUPPORTED','CHATWOOT_HISTORY_UNAVAILABLE',
]);
export const IntegrationDeliverySummarySchema = z.object({data:z.array(z.object({
  status:z.enum(['FAILED','UNKNOWN']),code:IntegrationDeliveryIssueCodeSchema,
  total:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  firstSeenAt:z.iso.datetime(),lastSeenAt:z.iso.datetime(),
}))});
export const IntegrationFailureDiagnosticSchema = z.strictObject({
  version:z.literal(1),
  phase:z.enum(['TRANSPORT','HTTP_STATUS','RESPONSE_BODY','UNKNOWN']),
  method:z.enum(['GET','POST','PATCH']).nullable(),
  httpStatus:z.number().int().min(100).max(599).nullable(),
  attempt:z.number().int().min(1).max(2147483647),
  settlement:z.enum(['RETRY_SCHEDULED','FAILED','UNKNOWN']),
  failedAt:z.iso.datetime(),
});
export const IntegrationJobsQuerySchema = z.strictObject({
  searchId: z.uuid().describe('Exact Broker job or message ID.').optional(),
});
export const IntegrationJobsSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      integrationId: z.uuid(),
      kind: z.enum(["CHATWOOT_REPLY", "MIRROR_MESSAGE"]),
      historical:z.boolean().optional(),
      status: z.enum(["PENDING", "HISTORY_PENDING", "RUNNING", "SUCCEEDED", "FAILED", "UNKNOWN"]),
      attempts: z.number().int().nonnegative(),
      lastError: z.string().nullable(),
      // Optional for clients talking to a server predating migration 0080.
      // Null means there is no trustworthy structured observation for this job.
      failureDiagnostic:IntegrationFailureDiagnosticSchema.nullable().optional(),
      operation: z.enum([
        'CREATE_CONTACT','LINK_CONTACT','CREATE_CONVERSATION','SEND_MESSAGE','IMPORT_HISTORY','UPDATE_STATUS',
        'GROUP_FIND_CONTACT','GROUP_CREATE_CONTACT','GROUP_LINK_CONTACT','GROUP_INBOX_POLICY',
        'GROUP_EXECUTOR_POLICY','GROUP_CREATE_CONVERSATION','GROUP_READ_CONVERSATION',
        'GROUP_SEND_MESSAGE','GROUP_UPDATE_STATUS',
      ]).nullable().optional(),
      messageId: z.uuid().nullable(),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});
export type ChatwootStatus = z.infer<typeof ChatwootStatusSchema>;
export const ReconcileIntegrationJobSchema = z.strictObject({
  reason: z.string().trim().min(5).max(500),
  remoteId: z
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER - 1)
    .optional(),
});
export type IntegrationJob = z.infer<
  typeof IntegrationJobsSchema
>["data"][number];
