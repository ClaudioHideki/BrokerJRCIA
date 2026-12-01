import type { AutomationGraphV1,AutomationInputMedia,BoxDirectorySnapshot } from '@jrc/contracts';

export type ExecutionStatus = 'QUEUED'|'RUNNING'|'WAITING'|'HANDOFF'|'COMPLETED'|'FAILED'|'CANCELED'|'UNKNOWN';
export interface RuntimeFrame { automationId:string; version:number; returnNodeId:string; deadlineAt?:number; outputSchema?:Record<string,unknown>;
  child?:{nodeId:string;automationId:string;version:number;correlationId:string;input:Record<string,unknown>} }
export interface RuntimeState {
  uraEpisode?:{id:string;lastInteractionAt:number;announced:boolean;configurationId:number;configurationRevision:number;settling?:boolean};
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
  status:'WAITING'|'HANDOFF'|'COMPLETED'; state:RuntimeState; effects:RuntimeEffect[]; trace:RuntimeTrace[];
  wait?:{kind:'EVENT'|'DELAY'|'IO';nodeId:string;wakeAt?:Date;waitId?:string;deadlineAt?:Date};
}
export interface PublishedAutomation { automationId:string; version:number; graph:AutomationGraphV1; runtimeStateVersion?:1|2 }
export interface RuntimeInput { text:string; eventType:'MESSAGE'|'RESUME'|'TIMER'; now:Date; payload?:Record<string,unknown>;
  /** Server-only. The worker provides a persisted execution and first ingress timestamp in the explicitly scoped test. */
  uraEpisode?:{id:string;startedAt:number;channelId:string;configurationId:number;configurationRevision:number};
  /** Server prepared directory, never reconstructed from the public payload. */
  boxDirectory?:BoxDirectorySnapshot;
  /** Internal canonical reference or an explicit pure-simulation fixture; never a URL. */
  media?:AutomationInputMedia;
  /** Internal simulation reconstruction only; public schemas never accept this callback. */
  effectWaitId?:(scope:{automationId:string;version:number;nodeId:string;step:number})=>string;
  /** Internal only: constructed from the locked wait/server admission, never an external payload. */
  inputWait?:{waitId:string;admittedAt?:number}; }

export interface AutomationSummary {
  schemaVersion:1; id:string; organizationId:string; name:string; lifecycleStatus:'DRAFT'|'PUBLISHED'|'ARCHIVED';
  draft:{revision:number;graph:AutomationGraphV1}; activeVersion:number|null; updatedAt:string;
}
