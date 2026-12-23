import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {createAutomationSafeHttp,validateAutomationTarget} from '../automation-integrations/safe-http.js';
import {createHandoffStatusReview,createN8nFlowReview} from './n8n-flow-review.js';

type Draft = {
  organizationId:string;id:string;lifecycleStatus:string;activeVersion:number|null;
  draftGraph:{nodes:readonly {id:string;type:string;data:Record<string,unknown>}[]};
};
const point=z.strictObject({
  enabled:z.literal(false),alias:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
  operation:z.enum(['AGENT','CONFIRM','CANCEL'])
});
const result=z.object({
  ok:z.literal(true),suite:z.literal('FLOW_HML_V1'),run:z.uuid(),
  results:z.array(z.object({
    tenant_id:z.string(),conversation_id:z.string(),message_id:z.string()
  }).passthrough()).max(32)
});
type Options={origin:string;url:string;send?:ReturnType<typeof createAutomationSafeHttp>};
type LabResult={kind:'BLOCKED'|'DUPLICATE'|'UNKNOWN'|'REJECTED'}|
  {kind:'VERIFIED';responses:string[]};

// Operator-only contract probe. This never handles a conversation, resolves a
// production webhook, or passes the graph (even its labels) to the test server.
export function createN8nFlowLab({origin,url,send=createAutomationSafeHttp({})}:Options){
  let dispatched=false;
  return async(rows:readonly Draft[]):Promise<LabResult>=>{
    if(dispatched)return {kind:'DUPLICATE'};
    const blocked={kind:'BLOCKED'} as const;
    try{
      const target=validateAutomationTarget(url,[origin]);
      if(target.href!==url||target.search||!/^\/webhook-test\/broker-flow-hml-[a-f0-9-]{36}$/.test(target.pathname)||
         !z.uuid().safeParse(target.pathname.slice(-36)).success)return blocked;
    }catch{return blocked}
    const tenants=new Map<string,string>(),seen=new Set<string>();
    const events=[];
    for(const row of rows){
      if(!row.organizationId||!row.id||row.lifecycleStatus!=='DRAFT'||row.activeVersion!==null)return blocked;
      if(!tenants.has(row.organizationId))tenants.set(row.organizationId,'lab-'+(tenants.size+1));
      for(const node of row.draftGraph.nodes){
        if(node.data.n8nReview===undefined)continue;
        const ref=point.safeParse(node.data.n8nReview);
        const key=JSON.stringify([row.organizationId,row.id,node.id]);
        if(!ref.success||!node.id||node.type!=='unsupported'||node.data.sourceType!=='APIV2'||
           !z.strictObject({op:z.literal('blocked')}).safeParse(node.data.trial).success||
           seen.has(key)||events.length>=32)return blocked;
        seen.add(key);
        const i:number=events.length;
        events.push({tenant_id:tenants.get(row.organizationId)!,message_id:'turn-'+i,
          conversation_id:'session-'+i,operation:ref.data.operation,environment:'HML',
          mensagem:'TESTE SINTETICO',evento:'TEST',origem:'BROKER_HML'});
      }
    }
    if(!events.length||tenants.size>99)return blocked;
    const run=randomUUID();
    dispatched=true;
    const rejected={kind:'REJECTED'} as const;
    try{
      const res=await send({url,allowedOrigins:[origin],method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({suite:'FLOW_HML_V1',run,events}),timeoutMs:10000,retryAttempts:0,
        maxResponseBytes:32768,redirectLimit:0});
      if(res.status!==200||res.outcome!=='success'||res.bytes>32768)return rejected;
      const parsed=result.safeParse(JSON.parse(res.body));
      if(!parsed.success||parsed.data.run!==run||parsed.data.results.length!==events.length)return rejected;
      const responses:string[]=[];
      for(const [i,e] of events.entries()){
        const r=parsed.data.results[i]!;
        if(r.tenant_id!==e.tenant_id||r.message_id!==e.message_id||r.conversation_id!==e.conversation_id)return rejected;
        // Simulate the internal decision with fictitious identities only.
        const scope={organizationId:e.tenant_id,inboxId:'lab',workflowId:'lab',profileId:'lab',
          conversationId:e.conversation_id,messageId:e.message_id,authenticated:true};
        if(e.operation==='AGENT'){
          const plan=createN8nFlowReview({...scope,owner:'BOT'},[]).review(r);
          if(plan.kind!=='REPLY'||plan.messages.length!==1||plan.messages[0]!=='OK HML')return rejected;
          responses.push(plan.kind);
        }else{
          const requestId='request-'+i;
          if(r.handoff_request_id!==requestId||typeof r.status!=='string'||
             r.status!==(e.operation==='CONFIRM'?'CONFIRMED':'CANCELLED'))return rejected;
          const pending={...scope,owner:'PENDING' as const,sessionId:e.conversation_id,requestId};
          const outcome=createHandoffStatusReview(pending).receive({...pending,status:r.status});
          if(outcome!==(e.operation==='CONFIRM'?'HUMAN_ACTIVE':'BOT_ACTIVE'))return rejected;
          responses.push(outcome);
        }
      }
      return {kind:'VERIFIED',responses};
    }catch{return {kind:'UNKNOWN'}}
  };
}
