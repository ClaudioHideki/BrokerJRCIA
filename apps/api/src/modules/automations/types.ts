import type { AutomationGraphV1,AutomationInputMedia,BoxDirectorySnapshot } from '@jrc/contracts';

export type ExecutionStatus = 'QUEUED'|'RUNNING'|'WAITING'|'HANDOFF'|'COMPLETED'|'FAILED'|'CANCELED'|'UNKNOWN';
export interface RuntimeFrame { automationId:string; version:number; returnNodeId:string; deadlineAt?:number; outputSchema?:Record<string,unknown>;
  child?:{nodeId:string;automationId:string;version:number;correlationId:string;input:Record<string,unknown>} }
export interface RuntimeState {
  lastInputFormat?: 'audio'|'text';
  /** Native Jade only. Isolated from Flow variables and cleared before identification or handoff. */
  jadeQuestions?: {current:string;previous?:string};
  /** Missing means the historical string representation; new sessions use version 2. */
  runtimeStateVersion?:1|2;
  automationId:string; version:number; nodeId:string|null; variables:Record<string,RuntimeJson>; steps:number;
  stack:RuntimeFrame[]; waiting?:{kind:'EVENT'|'DELAY'|'IO';nodeId:string;wakeAt?:number;waitId?:string;deadlineAt?:number;invalidAttempts?:number;inputConfigVersion?:3};
  menuTrail?:{automationId:string;version:number;nodeId:string;stack:RuntimeFrame[];variables:RuntimeState['variables']}[];
  boxDirectory?:BoxDirectorySnapshot;
  boxSelection?:{routeKey:string;agentId:number;language:'pt'|'en';menuNodeId:string};
}
export type RuntimeJson = null | boolean | number | string | RuntimeJson[] | { [key:string]:RuntimeJson };
export interface RuntimeEffect { nodeId:string; ordinal:number; kind:'SEND_TEXT'|'HANDOFF'|'IO_HTTP'|'IO_SQL'|'IO_CODE'|'IO_AI'|'IO_CONVERSATION'|'SEND_MEDIA'; payload:Record<string,unknown> }
export interface RuntimeTrace { nodeId:string; type:string; label:string; input:Record<string,unknown>; output:Record<string,unknown> }
export interface RuntimeResult {
  flowWait?:import('@jrc/contracts').WhatsAppFlowWait;
  status:'WAITING'|'HANDOFF'|'COMPLETED'; state:RuntimeState; effects:RuntimeEffect[]; trace:RuntimeTrace[];
  wait?:{kind:'EVENT'|'DELAY'|'IO';nodeId:string;wakeAt?:Date;waitId?:string;deadlineAt?:Date};
}
export interface PublishedAutomation { automationId:string; version:number; graph:AutomationGraphV1; runtimeStateVersion?:1|2 }
export interface RuntimeInput { text:string; eventType:'MESSAGE'|'RESUME'|'TIMER'; now:Date; payload?:Record<string,unknown>;
  /** Server prepared directory, never reconstructed from the public payload. */
  boxDirectory?:BoxDirectorySnapshot;
  /** Internal canonical reference or an explicit pure-simulation fixture; never a URL. */
  media?:AutomationInputMedia;
  /** In-memory worker result bound to a verified Meta attachment. Never taken from a public payload. */
  jadeVoice?:{messageId:string;mediaId:string;text:string|null};
  /** Internal simulation reconstruction only; public schemas never accept this callback. */
  flowSimulation?:true;
  flowResponse?:import('@jrc/contracts').WhatsAppFlowResponse;
  effectWaitId?:(scope:{automationId:string;version:number;nodeId:string;step:number})=>string;
  /** Internal only: constructed from the locked wait/server admission, never an external payload. */
  inputWait?:{waitId:string;admittedAt?:number}; }

export interface AutomationSummary {
  schemaVersion:1; id:string; organizationId:string; name:string; description?:string; lifecycleStatus:'DRAFT'|'PUBLISHED'|'ARCHIVED';
  draft:{revision:number;graph:AutomationGraphV1}; activeVersion:number|null; updatedAt:string;
}
