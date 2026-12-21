import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {PreviewTimeSchema,HttpQueryNodeConfigSchema,walkGroupedDraft,readGroupedRule,type GroupPost,type GroupOutcome} from '@jrc/contracts';
import {AutomationError} from './errors.js';
import type {DefinitionRow} from './repository.js';
import {createAutomationHttpEffectDispatcher} from './http-effect.js';
import {AutomationHttpError} from '../automation-integrations/safe-http.js';

export const GroupedInputSchema=z.strictObject({
 diagrams:z.array(z.strictObject({id:z.uuid(),revision:z.number().int().positive()})).min(1).max(32)
  .refine(items=>new Set(items.map(i=>i.id)).size===items.length),
 agentsOnline:z.boolean().optional(),localTime:PreviewTimeSchema.optional(),idleMinutes:z.int().min(0).max(1440).optional(),
 start:z.strictObject({diagramId:z.uuid(),nodeId:z.string().min(1).max(250)}).optional(),
 answers:z.array(z.string().trim().min(1).max(100)).max(80),
 hours:z.boolean(),outcome:z.enum(['ok','error','timeout','unknown'])
});
export type GroupedInput=z.infer<typeof GroupedInputSchema>;

// Production bindings use the ordinary HTTP node, its tenant credential and the outbox.
// The preview never resolves a live credential or opens a socket.
export function forwardContactConfig(binding:{url:string;credentialId:string;credentialRevision:number}){
 return HttpQueryNodeConfigSchema.parse({
  url:binding.url,credentialId:binding.credentialId,credentialRevision:binding.credentialRevision,
  httpConfigVersion:2,method:'POST',requestProfile:'FORWARD_CONTACT',headers:{},
  bodyJson:JSON.stringify({destination:'{{destino}}',contact:'{{contact}}'}),
  queryParameters:{},target:'forwardResult',timeoutMs:8000,retryAttempts:0,maxResponseBytes:8192
 });
}

export async function previewPost(org:string,post:GroupPost,mode:GroupOutcome):Promise<GroupOutcome>{
 const origin='https://preview.invalid';
 const config=forwardContactConfig({url:origin+'/forward/'+post.service,credentialId:randomUUID(),credentialRevision:1});
 const dispatcher=createAutomationHttpEffectDispatcher({
  resolveCredential:async(tenant,id)=>{
   if(tenant!==org||id!==config.credentialId)throw new AutomationError('AUTOMATION_NOT_FOUND',404);
   return {type:'BEARER',secret:{token:'synthetic'},revision:1,metadata:{allowedOrigins:[origin]}};
  },
  request:async request=>{
   if(request.method!=='POST'||request.url!==config.url||request.retryAttempts!==0||
    request.body!==JSON.stringify({destination:post.destination,contact:post.contact}))
    throw new AutomationError('AUTOMATION_HTTP_BODY_INVALID');
   if(mode==='unknown'||mode==='timeout')throw new AutomationHttpError('AUTOMATION_HTTP_TIMEOUT',mode==='unknown');
   return {status:mode==='ok'?200:503,headers:{},outcome:mode==='ok'?'success':'server_error',body:'{}',bytes:2};
  },
  audit:async()=>{}
 });
 const result=await dispatcher.dispatch({id:randomUUID(),organizationId:org,executionId:randomUUID(),channelId:randomUUID(),
  nodeId:post.nodeId,kind:'IO_HTTP',conversationId:null,attempts:1,ordinal:0,leaseToken:randomUUID(),
  payload:{...config,nodeType:'http',runtimeStateVersion:2,variables:{destino:post.destination,contact:post.contact}}});
 if(result.kind==='UNKNOWN')return 'unknown';
 if(result.kind==='FAILED'&&result.error==='AUTOMATION_HTTP_TIMEOUT')return 'timeout';
 if(result.kind==='SENT'&&result.resumePayload?.outcome==='success')return 'ok';
 return 'error';
}

export async function previewGroupedDraft(org:string,id:string,input:GroupedInput,rows:DefinitionRow[]){
 if(rows.length!==input.diagrams.length||id!==rows[0]?.id)throw new AutomationError('AUTOMATION_PREVIEW_INVALID');
 const sheets=rows.map((row,i)=>{
  const ref=input.diagrams[i]!;
  if(row.organizationId!==org||ref.id!==row.id||row.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_NOT_FOUND',404);
  if(row.draftRevision!==ref.revision)throw new AutomationError('AUTOMATION_PREVIEW_STALE',409);
  const {nodes,edges}=row.draftGraph;
  const roots=nodes.filter(n=>n.type==='start');
  const root=roots[0];
  if(roots.length!==1||!root||!readGroupedRule(root.data))throw new AutomationError('AUTOMATION_PREVIEW_INVALID');
  return {root:root.id,nodes,edges};
 });
 const linked=new Set([sheets[0]!.root]);
 const byRoot=new Map(sheets.map(s=>[s.root,s]));
 for(const root of linked){
  const sheet=byRoot.get(root);
  if(!sheet)throw new AutomationError('AUTOMATION_PREVIEW_INCOMPLETE');
  for(const node of sheet.nodes){
   if(readGroupedRule(node.data)?.op!=='group')continue;
   if(node.data.sourceGroup!==root||linked.has(node.id))throw new AutomationError('AUTOMATION_PREVIEW_INVALID');
   linked.add(node.id);
  }
 }
 if(linked.size!==sheets.length||byRoot.size!==linked.size)throw new AutomationError('AUTOMATION_PREVIEW_INVALID');
 let start:[string,string]|undefined;
 if(input.start){
  const {diagramId,nodeId}=input.start;
  const sheet=sheets[rows.findIndex(r=>r.id===diagramId)];
  if(!sheet||sheet.nodes.filter(node=>node.id===nodeId).length!==1)throw new AutomationError('AUTOMATION_PREVIEW_INVALID');
  start=[sheet.root,nodeId];
 }
 const runner=walkGroupedDraft(sheets,input.answers,{hours:input.hours,agentsOnline:input.agentsOnline,localTime:input.localTime,idleMinutes:input.idleMinutes,...(start?{start}:{})});
 const requests=[];
 let step=runner.next();
 while(!step.done){
  if(requests.length>=12)throw new AutomationError('AUTOMATION_PREVIEW_LIMIT');
  const {nodeId,service}=step.value;
  const outcome=await previewPost(org,step.value,input.outcome);
  requests.push({nodeId,service,outcome});
  step=runner.next(outcome);
 }
 const result={...step.value,requests};
 if(Buffer.byteLength(JSON.stringify(result))>256*1024)throw new AutomationError('AUTOMATION_PREVIEW_LIMIT');
 return result;
}
