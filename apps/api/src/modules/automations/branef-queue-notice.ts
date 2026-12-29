import {humanNotice,queueText} from './branef-hours.js';
import {z} from 'zod';
import type {RuntimeEffect} from './types.js';

const intakeTeam=z.object({
  handoffVersion:z.literal(1),
  destination:z.object({integrationId:z.uuid(),accountId:z.int().positive(),inboxId:z.int().positive()}),
  target:z.object({teamId:z.int().positive(),agentId:z.null().optional()}),
  intakeRequest:z.object({input:z.record(z.string(),z.unknown()),capture_error:z.never().optional()}),
});

// Persist in the same turn as the handoff. The native handoff checks delivery
// of all preceding texts before it pauses the bot and assigns the team.
export function withQueueNotice(org:string,channel:string,effects:RuntimeEffect[],scope:string|undefined,now=new Date()):RuntimeEffect[]{
  const last=effects.at(-1);
  if(!scope||last?.kind!=='HANDOFF')return effects;
  const parsed=intakeTeam.safeParse(last.payload);
  if(!parsed.success||!Object.keys(parsed.data.intakeRequest.input).length)return effects;
  const {integrationId,accountId,inboxId}=parsed.data.destination;
  if(scope!==[org,channel,integrationId,accountId,inboxId].join('/'))return effects;
  const prior=effects.at(-2);
  if(prior?.kind==='SEND_TEXT'&&prior.nodeId===last.nodeId)return effects;
  const notice:RuntimeEffect={nodeId:last.nodeId,ordinal:last.ordinal,kind:'SEND_TEXT',
    payload:{text:accountId===3&&inboxId===13?humanNotice(parsed.data.intakeRequest.input,now):queueText}};
  return [...effects.slice(0,-1),notice,{...last,ordinal:last.ordinal+1}];
}
