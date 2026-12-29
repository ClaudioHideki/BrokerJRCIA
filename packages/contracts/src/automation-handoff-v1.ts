import { z } from 'zod';
import type {AttendanceCatalog} from './attendance-catalog.js';
import { humanTargetSchema } from './attendance-v1.js';
import { AutomationLocalHandoffConfigV2Schema } from './attendance-destination-v2.js';
import {IntakeHandoffTemplateSchema,IntakeHandoffCaptureSchema} from './automation-domain-command.js';
import {RouteHandoffV3Schema} from './automation-box-routing.js';

const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const remoteId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** References observed in the authorized catalog. The server must resolve and revalidate them. */
export const AutomationHandoffConfigV1Schema = z.strictObject({
  handoffVersion: z.literal(1),
  destination: z.strictObject({
    integrationId: z.uuid(), destinationRevision: revision,
    accountId: remoteId, inboxId: remoteId, credentialRevision: revision,
  }),
  // Chatwoot ignores team_id when assignee_id is present. Select one unambiguous target.
  target: humanTargetSchema.refine(target => (target.teamId === null) !== (target.agentId === null),
    'Selecione somente um time ou um agente.'),
  intake:IntakeHandoffTemplateSchema.optional(),
});
export const AutomationHandoffDispatchV1Schema=AutomationHandoffConfigV1Schema.omit({intake:true}).extend({intakeRequest:IntakeHandoffCaptureSchema.optional()});
export type AutomationHandoffConfigV1 = z.infer<typeof AutomationHandoffConfigV1Schema>;
// Explicit central queue. A missing/cleared V1 assignee must never become a queue.
export const AutomationInboxQueueV4Schema=z.strictObject({
  handoffVersion:z.literal(4),
  destination:AutomationHandoffConfigV1Schema.shape.destination,
  target:z.strictObject({kind:z.literal('INBOX_QUEUE')}),
});
export const AutomationCentralDispatchSchema=z.union([AutomationHandoffDispatchV1Schema,AutomationInboxQueueV4Schema]);
export const AutomationHandoffConfigSchema=z.union([AutomationHandoffConfigV1Schema,AutomationLocalHandoffConfigV2Schema,AutomationInboxQueueV4Schema]);
export function hasInboxQueueMembers(catalog:AttendanceCatalog):boolean {
  return catalog.capabilities.agents==='SUPPORTED'&&catalog.capabilities.inboxMembership==='SUPPORTED'&&
    catalog.agents.some(agent=>agent.inboxMember===true);
}

export function hasNativeHandoffConfig(data: Record<string, unknown>): boolean {
  return ['handoffVersion', 'destination', 'target'].some(key => Object.hasOwn(data, key));
}
/** Keep unversioned historical nodes readable; partial upgrades must never fall back to legacy. */
export const CompatibleAutomationHandoffConfigSchema = z.record(z.string(), z.unknown()).superRefine((data, context) => {
  if (!hasNativeHandoffConfig(data)) return;
  const parsed = (data.handoffVersion===4?AutomationInboxQueueV4Schema:data.handoffVersion===3?RouteHandoffV3Schema:data.handoffVersion===2?AutomationLocalHandoffConfigV2Schema:AutomationHandoffConfigV1Schema).safeParse(data);
  if (!parsed.success) for (const issue of parsed.error.issues) context.addIssue({code:'custom',path:issue.path,message:issue.message});
});
