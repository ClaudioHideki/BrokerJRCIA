import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import type {JadeIdentityErp,JadeIdentityScope,JadeErpMatch} from './contracts.js';

const code=z.string().regex(/^[1-9][0-9]{0,14}$/);
const signature=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const fields=z.strictObject({organizationId:z.uuid(),btv:code,ksys:code.optional(),verifiedAt:z.number().int().positive(),
 billingAuthorized:z.boolean()});
const source=fields.extend({sender:z.string().regex(/^[1-9][0-9]{7,14}$/)});
const row=fields.extend({senderHash:signature,signature});
const rows=z.array(row).min(1).max(100);
const mac=(secret:Buffer,...values:unknown[])=>createHmac('sha256',secret).update(JSON.stringify(['jade.directory.v1',...values])).digest('base64url');
const phoneKey=(secret:Buffer,organizationId:string,sender:string)=>mac(secret,'sender',organizationId,sender);
const sign=(secret:Buffer,r:Omit<z.infer<typeof row>,'signature'>)=>mac(secret,'binding',r.organizationId,r.senderHash,
 r.btv,r.ksys??null,r.billingAuthorized,r.verifiedAt);

// For a controlled pilot with a trusted, recent ERP snapshot. This function
// must only be called by the authorized ERP exporter, never by a chat or Flow.
export function signCoreBinding(input:z.infer<typeof source>,secret:Buffer){
 if(secret.length<32)throw Error('JADE_DIRECTORY_KEY_INVALID');
 const {sender,...values}=source.parse(input);
 const record={...values,senderHash:phoneKey(secret,values.organizationId,sender)};
 return {...record,signature:sign(secret,record)};
}
export function createCoreDirectory(options:{raw:string;organizationId:string;secret:Buffer;now?:()=>number;
 check:(sender:string,document:string)=>Promise<JadeErpMatch|null>}):JadeIdentityErp{
 const {organizationId,secret,check,now=Date.now}=options;
 function resolve(scope:JadeIdentityScope){
   if(scope.organizationId!==organizationId||secret.length<32||options.raw.length>65536)return null;
   try{
     const key=phoneKey(secret,organizationId,scope.sender);
     const candidates=rows.parse(JSON.parse(options.raw)).filter(r=>r.organizationId===organizationId&&r.senderHash===key);
     const item=candidates[0];
     if(!item||candidates.length!==1||!timingSafeEqual(Buffer.from(item.signature),Buffer.from(sign(secret,item))))return null;
     const age=now()-item.verifiedAt;
     if(age<0||age>=3600000||scope.purpose==='BILLING'&&!item.billingAuthorized)return null;
     const customerRef=scope.purpose==='SUPPORT'?item.ksys:item.btv;
     if(!customerRef)return null;
     return {btv:item.btv,match:{organizationId,sender:scope.sender,customerRef,billingAuthorized:item.billingAuthorized}};
   }catch{return null;}
 }
 return {
  async identify(scope){return resolve(scope)?.match??null;},
  async verify(scope,document){
    const binding=resolve(scope);
    if(!binding)return null;
    const response=await check(scope.sender,document);
    if(!response||response.sender!==scope.sender||response.organizationId!==organizationId||
      response.customerRef!==binding.btv||response.document!==document||!resolve(scope)||
      (scope.purpose==='BILLING'&&response.billingAuthorized!==true))return null;
    return {...binding.match,document,billingAuthorized:response.billingAuthorized&&binding.match.billingAuthorized};
  },
 };
}
