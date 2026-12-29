import {createHmac,timingSafeEqual} from 'node:crypto';
import {parseInputCapture} from '@jrc/contracts';
import {z} from 'zod';
import type {JadeIdentityScope} from './contracts.js';

// Only internal ERP keys. Reject ambiguous Brazilian phone and document formats.
const code=z.string().regex(/^[1-9][0-9]{0,14}$/).refine(value=>
  !/^(?:55)?[0-9]{10,11}$/.test(value)&&!parseInputCapture('cnpj',value).valid);
const fields=z.strictObject({
  organizationId:z.uuid(),channelId:z.uuid(),conversationId:z.uuid(),executionId:z.uuid(),
  purpose:z.enum(['SUPPORT','BILLING']),btv:code,ksys:code.optional(),
  billingAuthorized:z.boolean(),verifiedAt:z.int().positive(),
});
type Grant=z.infer<typeof fields>;
const hasRequiredCodes=(grant:Grant)=>grant.purpose!=='SUPPORT'||!!grant.ksys;
const inputSchema=fields.refine(hasRequiredCodes);
const signedSchema=fields.extend({signature:z.string().regex(/^[A-Za-z0-9_-]{43}$/)}).refine(hasRequiredCodes);
const grants=z.array(signedSchema).min(1).max(100);
const sign=(g:Grant,secret:Buffer)=>createHmac('sha256',secret).update(JSON.stringify([
  'jade.core-grant.v1',g.organizationId,g.channelId,g.conversationId,g.executionId,g.purpose,
  g.btv,g.ksys??null,g.billingAuthorized,g.verifiedAt,
])).digest('base64url');

/** Trusted authenticated issuer only, after checking the registration and the requested operation. */
export function signCoreGrant(input:Grant,secret:Buffer){
  if(!Buffer.isBuffer(secret)||secret.length<32)throw Error('JADE_GRANT_KEY_INVALID');
  const parsed=inputSchema.safeParse(input);
  if(!parsed.success)throw Error('JADE_GRANT_INVALID');
  return {...parsed.data,signature:sign(parsed.data,secret)};
}

export function resolveCoreGrant(options:{raw:string;secret:Buffer;scope:JadeIdentityScope;now?:()=>number})
  :{btv:string;customerRef:string;billingAuthorized:boolean}|null{
  const {raw,secret,scope,now=Date.now}=options;
  if(!Buffer.isBuffer(secret)||secret.length<32||typeof raw!=='string'||raw.length>65536)return null;
  try{
    const batch=grants.parse(JSON.parse(raw));
    let match:Grant|undefined;
    for(const grant of batch){
      if(!timingSafeEqual(Buffer.from(grant.signature),Buffer.from(sign(grant,secret))))return null;
      if(grant.organizationId!==scope.organizationId||grant.channelId!==scope.channelId||
        grant.conversationId!==scope.conversationId||grant.executionId!==scope.executionId||grant.purpose!==scope.purpose)continue;
      if(match)return null;
      match=grant;
    }
    if(!match||match.purpose==='BILLING'&&!match.billingAuthorized)return null;
    const age=now()-match.verifiedAt;
    if(!Number.isSafeInteger(age)||age<0||age>=600000)return null;
    const customerRef=match.purpose==='SUPPORT'?match.ksys:match.btv;
    return customerRef?{btv:match.btv,customerRef,billingAuthorized:match.billingAuthorized}:null;
  }catch{return null;}
}
