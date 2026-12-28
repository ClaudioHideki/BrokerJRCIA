import {z} from 'zod';

export function centralTurnTenants(raw:string|undefined):ReadonlySet<string>{
 const parsed=z.array(z.uuid()).min(1).max(200).safeParse(raw?.split(',').map(value=>value.trim().toLowerCase()));
 return new Set(parsed.success?parsed.data:[]);
}

// A second claim requires the previous outbound to have its canonical receipt.
// A timeout, rejection or uncertain acknowledgement yields immediately. Budget
// limits starting more work, never cancels a POST that may already have landed.
export async function centralTurn(
 next:()=>Promise<boolean|'CONFIRMED'>,
 interactive?:AbortSignal,
 now:()=>number=()=>performance.now(),
):Promise<boolean>{
 if(!interactive)return Boolean(await next());
 const end=now()+900;
 let processed=false;
 for(let i=0;i<4&&!interactive.aborted;i++){
   if(i>0&&now()>=end)break;
   const result=await next();
   if(!result)break;
   processed=true;
   if(result!=='CONFIRMED')break;
 }
 return processed;
}
