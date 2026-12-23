import {z} from 'zod';

// Post-authentication rehearsal. The server must resolve all scope fields,
// verify the source and consume the session secret BEFORE this boundary.
// Nothing in the callback body can supply that proof or select a recipient.
const id=z.string().min(1).max(180).refine(s=>s.trim()===s);
const fields=z.strictObject({
 organizationId:id,inboxId:id,profileId:id,conversationId:id,sessionId:id,requestId:id
});
const text=z.string().trim().min(1).max(4096);
const messageSchema=z.strictObject({id,id_message:id,message:text,type:z.literal('Text'),agent_name:text.optional()});
const statusSchema=z.strictObject({id,id_message:id,status:z.enum(['sent','delivered','read','failed'])});
const finishSchema=z.strictObject({id,message:text.optional()});
const rank={sent:1,delivered:2,read:3};
export function createCallbackLab(identity,clientIds){
 const scope=fields.parse(identity);
 const client=new Set(z.array(id).max(500).parse(clientIds));
 const seen=new Map(),receipts=new Map();
 const blocked=Object.freeze({kind:'BLOCKED'});
 let closed=false;
 return {
  review(operation,auth,body){
   if(auth?.authenticated!==true||auth.sessionVerified!==true||
    Object.entries(scope).some(([k,v])=>auth[k]!==v)||body?.id!==scope.conversationId)return blocked;
   if(operation==='finalize'){
    if(!finishSchema.safeParse(body).success)return blocked;
    if(closed)return {kind:'DUPLICATE'};
    closed=true;
    return {kind:'RESUME_ONCE'};
   }
   if(closed)return blocked;
   if(operation==='message'){
    const data=messageSchema.safeParse(body).data;
    if(!data||client.has(data.id_message))return blocked;
    const key=data.id_message;
    if(seen.has(key))return {kind:seen.get(key)===data.message?'DUPLICATE':'RECONCILE'};
    if(seen.size>=500)return {kind:'RECONCILE'};
    seen.set(key,data.message);
    return {kind:'PREVIEW_TEXT',messageId:key,message:data.message};
   }
   if(operation!=='status')return blocked;
   const data=statusSchema.safeParse(body).data;
   if(!data||!client.has(data.id_message))return blocked;
   const key=data.id_message,prior=receipts.get(key);
   if(prior===data.status)return {kind:'DUPLICATE'};
   if(prior){
    if(prior==='failed'||data.status==='failed')return {kind:'RECONCILE'};
    if(rank[prior]>rank[data.status])return {kind:'STALE'};
   }
   receipts.set(key,data.status);
   return {kind:'PREVIEW_STATUS',messageId:key,status:data.status};
  }
 };
}
