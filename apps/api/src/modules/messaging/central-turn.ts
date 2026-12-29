import {z} from 'zod';

export function centralTurnTenants(raw:string|undefined):ReadonlySet<string>{
 const parsed=z.array(z.uuid()).min(1).max(200).safeParse(raw?.split(',').map(value=>value.trim().toLowerCase()));
 return new Set(parsed.success?parsed.data:[]);
}

type PairScope={organizationId:string;channelId:string;automationId:string;version:number};
export type CentralTurnMode=AbortSignal|{scope:PairScope;signal:AbortSignal};
export type CentralContinuation={scope:PairScope;after:string};
type Confirmed=PairScope&{status:'CONFIRMED';attemptId:string};

// FLOW_CENTRAL_PAIR_SCOPE is one org/channel/automation/version, never a tenant-wide wildcard.
// A scoped opt-in takes precedence over an older, broader burst for that organization.
export function centralTurnPolicy(environment:NodeJS.ProcessEnv,watch:boolean){
 const tenants=centralTurnTenants(environment.FLOW_CENTRAL_BURST_ORGS);
 const parsed=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.int().max(2147483647))])
  .safeParse(environment.FLOW_CENTRAL_PAIR_SCOPE?.toLowerCase().split('/'));
 const scope=parsed.success?{organizationId:parsed.data[0],channelId:parsed.data[1],automationId:parsed.data[2],version:parsed.data[3]}:undefined;
 return (org:string,signal:AbortSignal):CentralTurnMode|undefined=>{
  if(!watch)return undefined;
  if(scope?.organizationId===org)return {scope,signal};
  return tenants.has(org)?signal:undefined;
 };
}

// A second claim requires the previous outbound to have its canonical receipt.
// A timeout, rejection or uncertain acknowledgement yields immediately. Budget
// limits starting more work, never cancels a POST that may already have landed.
export async function centralTurn(
 next:(continuation?:CentralContinuation)=>Promise<boolean|'CONFIRMED'|Confirmed>,
 interactive?:CentralTurnMode,
 now:()=>number=()=>performance.now(),
):Promise<boolean>{
 if(!interactive)return Boolean(await next());
 if('scope' in interactive){
  const {scope,signal}=interactive;
  if(signal.aborted)return false;
  const result=await next();
  // One extra claim, pinned to the exact confirmed attempt. Never fall back to
  // an unrestricted claim when the matching menu is missing or not ready.
  if(!signal.aborted&&typeof result==='object'&&result.status==='CONFIRMED'&&
   result.organizationId===scope.organizationId&&result.channelId===scope.channelId&&
   result.automationId===scope.automationId&&result.version===scope.version)
    await next({scope,after:result.attemptId});
  return Boolean(result);
 }
 const end=now()+900;
 let processed=false;
 for(let i=0;i<4&&!interactive.aborted;i++){
   if(i>0&&now()>=end)break;
   const result=await next();
   if(!result)break;
   processed=true;
   if(result!=='CONFIRMED'&&!(typeof result==='object'&&result.status==='CONFIRMED'))break;
 }
 return processed;
}
