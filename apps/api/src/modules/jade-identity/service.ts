import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {parseInputCapture} from '@jrc/contracts';
import {z} from 'zod';
import {JADE_IDENTITY_PATH,JadeIdentityBindingSchema,type JadeChallenge,type JadeErpMatch,
  type JadeIdentityBinding,type JadeIdentityErp,type JadeIdentityResult,type JadeIdentityScope,type JadeIdentityStore} from './contracts.js';

const lifetimeMs=10*60*1000;
const opaque=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const senderSchema=z.string().regex(/^[1-9][0-9]{7,14}$/);
const signedToken=z.tuple([z.uuid(),opaque,opaque]);
const issueScope=JadeIdentityBindingSchema.extend({sender:senderSchema});
const submission=z.strictObject({token:z.string().max(160),document:z.string().max(24)});

function normalizeDocument(value:unknown):string|null{
  if(typeof value!=='string'||value.length>24)return null;
  const cpf=parseInputCapture('cpf',value);
  const parsed=cpf.valid?cpf:parseInputCapture('cnpj',value);
  return parsed.valid?String(parsed.value):null;
}

function authorized(scope:JadeIdentityScope,match:JadeErpMatch|null):match is JadeErpMatch{
  return !!match && match.organizationId===scope.organizationId && match.sender===scope.sender
    && (scope.purpose==='SUPPORT'||match.billingAuthorized===true)
    && typeof match.customerRef==='string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(match.customerRef)
    && match.customerRef!==scope.sender && normalizeDocument(match.customerRef)===null;
}

export interface JadeIdentityOptions {
  publicOrigin:string;
  secret:Buffer;
  erp:JadeIdentityErp;
  store:JadeIdentityStore;
  now?:()=>Date;
}

export function createJadeIdentityService({publicOrigin,secret,erp,store,now=()=>new Date()}:JadeIdentityOptions){
  const company=erp.documentType==='CNPJ';
  const origin=new URL(publicOrigin);
  if(origin.protocol!=='https:'||origin.origin!==publicOrigin||secret.length<32)throw new Error('JADE_IDENTITY_CONFIGURATION_INVALID');
  const mac=(domain:string,...values:unknown[])=>createHmac('sha256',secret)
    .update(JSON.stringify(['jade.identity.v1',domain,...values])).digest('base64url');
  const senderHash=(binding:JadeIdentityBinding,sender:string,digest:string,expires:Date)=>
    mac('scope',JadeIdentityBindingSchema.parse(binding),sender,digest,expires.toISOString());

  async function issue(input:JadeIdentityScope){
    const parsed=issueScope.safeParse(input);
    if(!parsed.success)return null;
    const scope=parsed.data;
    const {sender,...binding}=scope;
    if(await store.resolveSender(binding)!==sender)return null;
    const match=company?null:await erp.identify({...scope});
    if(!company&&!authorized(scope,match))return null;
    const nonce=randomBytes(32).toString('base64url');
    const token=[scope.organizationId,nonce,mac('link',scope.organizationId,nonce)].join('.');
    const expiresAt=new Date(now().getTime()+lifetimeMs);
    const tokenHash=mac('token',token);
    const row:JadeChallenge={binding,tokenHash,expiresAt,senderHash:senderHash(binding,sender,tokenHash,expiresAt),
      customerHash:company?mac('cnpj-challenge',tokenHash):mac('customer',tokenHash,match!.customerRef)};
    if(!await store.save(row,sender))return null;
    // The fragment stays in the recipient browser, outside GET, proxies and referrers.
    return {url:publicOrigin+JADE_IDENTITY_PATH+'#'+token,expiresAt};
  }

  async function submit(input:{token:string;document:string}){
    const parsed=submission.safeParse(input);
    if(!parsed.success)return false;
    const pieces=signedToken.safeParse(parsed.data.token.split('.'));
    if(!pieces.success)return false;
    const [org,nonce,signature]=pieces.data;
    if(!timingSafeEqual(Buffer.from(signature),Buffer.from(mac('link',org,nonce))))return false;
    const tokenHash=mac('token',parsed.data.token);
    // Commit the claim before contacting the ERP. A duplicate or uncertain request cannot retry it.
    const row=await store.claim(org,tokenHash);
    if(!row||row.tokenHash!==tokenHash||row.binding.organizationId!==org||row.expiresAt<=now())return false;
    const sender=await store.resolveSender(row.binding);
    if(!sender||senderHash(row.binding,sender,tokenHash,row.expiresAt)!==row.senderHash)return false;
    const scope={...row.binding,sender};
    const document=normalizeDocument(parsed.data.document);
    let result:JadeIdentityResult={verified:false};
    if(document&&(!company||parseInputCapture('cnpj',document).valid)){
      const match=await erp.verify({...scope},document).catch(()=>null);
      const challengeOk=!!match&&row.customerHash===(company?mac('cnpj-challenge',tokenHash):mac('customer',tokenHash,match.customerRef));
      if(company&&challengeOk&&match?.companyOnly&&match.sender===sender&&match.organizationId===org
        &&normalizeDocument(match.document)===document){
        result={verified:false,companyIdentified:true,recognizedContact:match.recognizedContact===true};
      }else if(challengeOk&&authorized(scope,match)&&!match.companyOnly&&normalizeDocument(match.document)===document){
        result={verified:true,customerRef:match.customerRef};
      }
    }
    if(row.expiresAt<=now())return false;
    return await store.complete(row,result,sender)&&(result.verified||result.companyIdentified===true);
  }
  return {publicOrigin,documentType:company?'CNPJ' as const:'CPF_CNPJ' as const,
    issue:(scope:JadeIdentityScope)=>issue(scope).catch(()=>null),
    submit:(input:{token:string;document:string})=>submit(input).catch(()=>false),
  };
}
export type JadeIdentityService=ReturnType<typeof createJadeIdentityService>;
