import type {RedisEvalClient} from '../auth/rate-limit/redis-store.js';
import {parseInputCapture} from '@jrc/contracts';
import type {JadeIdentityErp,JadeIdentityScope,JadeErpMatch} from './contracts.js';
import {resolveCoreGrant} from './core-grants.js';

export type ReadCoreGrants=(scope:JadeIdentityScope)=>Promise<string>;
export function createCoreDirectory(options:{organizationId:string;secret:Buffer;readGrants?:ReadCoreGrants;
 check:(sender:string,document:string)=>Promise<JadeErpMatch|null>}):JadeIdentityErp{
 const {organizationId,secret,check}=options;
 async function grant(scope:JadeIdentityScope){
   if(scope.organizationId!==organizationId||secret.length!==32||!options.readGrants)return null;
   try{return resolveCoreGrant({scope,secret,raw:await options.readGrants(scope)});}catch{return null;}
 }
 return {
  documentType:'CNPJ',
  // Called again before protected operations. No lookup by telephone.
  async identify(scope){
    const access=await grant(scope);
    if(!access)return null;
    return {organizationId,sender:scope.sender,customerRef:access.customerRef,billingAuthorized:access.billingAuthorized};
  },
  async verify(scope,input){
    if(scope.organizationId!==organizationId)return null;
    const parsed=parseInputCapture('cnpj',input);
    if(!parsed.valid)return null;
    const document=String(parsed.value);
    const response=await check(scope.sender,document);
    if(!response||response.sender!==scope.sender||response.organizationId!==organizationId||response.document!==document)return null;
    const permission=await grant(scope);
    if(!permission||response.customerRef!==permission.btv||
       (scope.purpose==='BILLING'&&(!response.billingAuthorized||!permission.billingAuthorized))){
      // Deliberately cannot create an actionable identity result.
      return {...response,companyOnly:true,billingAuthorized:false};
    }
    return {...response,customerRef:permission.customerRef,billingAuthorized:response.billingAuthorized&&permission.billingAuthorized};
  },
 };
}

// Private read-only port. The issuer is a trusted, authenticated service,
// never a Flow node or a value supplied by the WhatsApp contact.
export function redisCoreGrants(redis:RedisEvalClient):ReadCoreGrants{
 return async scope=>{
   const key=['jrc','jade','grant','v1',scope.organizationId,scope.channelId,scope.conversationId,scope.executionId,scope.purpose].join(':');
   let timer:ReturnType<typeof setTimeout>|undefined;
   try{
     const value=await Promise.race([
       redis.eval("local ttl=redis.call('PTTL',KEYS[1]); if ttl<=0 or ttl>600000 or redis.call('STRLEN',KEYS[1])>65536 then return nil end; return redis.call('GET',KEYS[1])",
          {keys:[key],arguments:[]}),
       new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),800);}),
     ]);
     return typeof value==='string'&&value.length<=65536?value:'';
   }catch{return '';}finally{clearTimeout(timer);}
 };
}
