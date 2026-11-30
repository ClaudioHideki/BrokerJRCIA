import {z} from 'zod';
import {DataVariableKeySchema} from './automation-data-v2.js';

const title=z.string().refine(value=>Boolean(value.trim())&&new TextEncoder().encode(value).byteLength<=200);
const owner=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const date=z.string().max(40).datetime({offset:true});
const dueAt=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('LITERAL'),value:date}),
 z.strictObject({kind:z.literal('VARIABLE'),variable:DataVariableKeySchema}),
]);
const shared={conversationEffectVersion:z.literal(2),operation:z.literal('domain'),channelId:z.uuid(),
 target:DataVariableKeySchema,timeoutMs:z.number().int().min(100).max(30000)};
const text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>!value.includes('\0'));
const code=z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/u);
const intakeInput=z.strictObject({system:code,location:code,reason:code,subject:code,profile:code.optional(),
 severity:z.enum(['low','medium','high','critical']).optional(),impact:text(1000).optional(),urgency:text(1000).optional(),identifier:text(30),email:text(254),
 description:text(5000).refine(value=>new TextEncoder().encode(value).byteLength<=6000)});
const intakeInputTemplate=z.strictObject({system:text(200),location:text(200),reason:text(200),subject:text(200),
 profile:text(200).optional(),severity:text(200).optional(),impact:text(1000).optional(),urgency:text(1000).optional(),
 identifier:text(200),email:text(300),description:text(6000)});
export const IntakeHandoffTemplateSchema=z.strictObject({configurationId:owner,configurationRevision:owner,input:intakeInputTemplate});
// Capture validation belongs to the JRC admission, so a bad e-mail cannot prevent human service.
export const IntakeHandoffCaptureSchema=z.strictObject({configuration_id:owner,configuration_revision:owner,
 input:z.strictObject({system:z.string().max(200),location:z.string().max(200),reason:z.string().max(200),subject:z.string().max(200),
  profile:z.string().max(200).optional(),severity:z.string().max(200).optional(),impact:z.string().max(1000).optional(),urgency:z.string().max(1000).optional(),
  identifier:z.string().max(200),email:z.string().max(300),description:z.string().max(6000)}).partial(),
 capture_error:z.enum(['intake_capture_too_large','intake_capture_invalid']).optional()});
export const IntakeHandoffRequestSchema=IntakeHandoffCaptureSchema.extend({episode_key:z.uuid()});
export type IntakeHandoffRequest=z.infer<typeof IntakeHandoffRequestSchema>;
export const DomainCommandConfigSchema=z.discriminatedUnion('command',[
 z.strictObject({...shared,command:z.literal('create_lead')}),
 z.strictObject({...shared,command:z.literal('create_task'),ownerId:owner,title,dueAt}),
 z.strictObject({...shared,command:z.literal('create_meeting'),ownerId:owner,title,dueAt}),
 z.strictObject({...shared,command:z.literal('service_desk_intake'),configurationId:owner,configurationRevision:owner,
  phase:z.enum(['qualified','handoff']),input:intakeInputTemplate}),
 z.strictObject({...shared,command:z.literal('service_desk_status')}),
 z.strictObject({...shared,command:z.literal('service_desk_ura_inactivity'),configurationId:owner,configurationRevision:owner}),
]);
export type DomainCommandConfig=z.infer<typeof DomainCommandConfigSchema>;
export const DomainCommandArgumentsSchema=z.discriminatedUnion('command',[
 z.strictObject({command:z.literal('service_desk_handoff'),phase:z.literal('handoff'),...IntakeHandoffRequestSchema.shape,
  target:z.strictObject({team_id:owner.nullable(),agent_id:owner.nullable()}).refine(v=>(v.team_id===null)!==(v.agent_id===null))}),
 z.strictObject({command:z.literal('create_lead')}),
 z.strictObject({command:z.literal('create_task'),owner_id:owner,title,due_at:date}),
 z.strictObject({command:z.literal('create_meeting'),owner_id:owner,title,due_at:date}),
 z.strictObject({command:z.literal('service_desk_intake'),configuration_id:owner,configuration_revision:owner,
  episode_key:z.uuid(),phase:z.enum(['qualified','handoff']),input:intakeInput}),
 z.strictObject({command:z.literal('service_desk_status'),episode_key:z.uuid()}),
 z.strictObject({command:z.literal('service_desk_ura_inactivity'),configuration_id:owner,configuration_revision:owner,episode_key:z.uuid(),
   mirror:z.strictObject({id:z.uuid(),admitted_at_ms:z.number().int().positive().max(Number.MAX_SAFE_INTEGER)}).optional()}),
]);
const crmResult=z.strictObject({command:z.enum(['create_lead','create_task','create_meeting']),
 resource_type:z.enum(['JrcCrm::Lead','JrcCrm::Activity']),resource_id:owner,created:z.boolean(),delivery:z.literal('NOT_APPLICABLE'),
 event:z.strictObject({id:z.uuid(),causation_id:z.uuid(),type:z.enum(['crm.lead.ready','crm.activity.created'])}),
}).refine(result=>result.command==='create_lead'
 ?result.resource_type==='JrcCrm::Lead'&&result.event.type==='crm.lead.ready'
 :result.resource_type==='JrcCrm::Activity'&&result.event.type==='crm.activity.created'&&result.created);
const stage=z.strictObject({id:z.string().regex(/^[1-9]\d*$/u).optional(),
 state:z.enum(['pending','sending','succeeded','rejected','indeterminate','not_required']),error_code:z.string().max(100).nullable().optional()});
export const IntakeDemandReceiptSchema=z.strictObject({id:z.string().regex(/^[1-9]\d*$/u),episode_key:z.uuid(),
 configuration_id:z.string().regex(/^[1-9]\d*$/u),created:z.boolean(),
 state:z.enum(['qualified','queued','sending','confirmed','partial','rejected','indeterminate','test_only']),
 remote_id:z.string().regex(/^[1-9]\d*$/u).nullable(),error_code:z.string().max(100).nullable(),
 stages:z.strictObject({ticket:stage.optional(),link:stage.optional(),assignment:stage.optional(),sla:stage.optional(),solution:stage.optional()}),
}).refine(value=>!['confirmed','partial'].includes(value.state)||value.remote_id!==null);
const intakeResult=z.strictObject({command:z.enum(['service_desk_intake','service_desk_status','service_desk_ura_inactivity']),
 resource_type:z.literal('JrcServiceDesk::IntakeDemand'),resource_id:owner,created:z.boolean(),delivery:z.literal('NOT_APPLICABLE'),
 event:z.strictObject({id:z.uuid(),causation_id:z.uuid(),type:z.literal('service_desk.intake.recorded')}),intake:IntakeDemandReceiptSchema,
}).refine(value=>String(value.resource_id)===value.intake.id&&value.created===value.intake.created);
const handoffResult=z.strictObject({command:z.literal('service_desk_handoff'),resource_type:z.literal('Conversation'),resource_id:owner,
 created:z.literal(false),delivery:z.literal('NOT_APPLICABLE'),episode_key:z.uuid(),configuration_id:z.string().regex(/^[1-9]\d*$/u),
 handoff:z.strictObject({conversation_id:owner,inbox_id:owner,team_id:owner.nullable(),agent_id:owner.nullable()}),
 intake:IntakeDemandReceiptSchema.nullable(),error_code:z.string().max(100).nullable(),
 event:z.strictObject({id:z.uuid(),causation_id:z.uuid(),type:z.literal('service_desk.handoff.recorded')})});
export const DomainCommandResultSchema=z.union([crmResult,intakeResult,handoffResult]);
