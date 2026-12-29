import {HttpCredentialPolicySchema,parseCustomAuthHeaders,matchesHttpCredentialBaseUrl} from '@jrc/contracts';
import {z} from 'zod';
import {createAutomationSafeHttp,validateAutomationTarget} from '../automation-integrations/safe-http.js';
import type {AutomationHttpEffectOptions} from '../automations/http-effect.js';
import type {JadeErpMatch,JadeIdentityErp,JadeIdentityScope} from './contracts.js';

export interface JadeErpHttpOptions {
  resolveCredential:AutomationHttpEffectOptions['resolveCredential'];
  request?:AutomationHttpEffectOptions['request'];
}
/** Configuration belongs to a reviewed server adapter. Neither endpoint nor authentication is supplied by the agent. */
export interface JadeErpProfile<Input,Result>{
  organizationId:string;
  url:string;
  credentialId:string;
  credentialRevision:number;
  method?:'GET'|'POST';
  provider?:'BTV'|'KSYS';
  authMode?:'CUSTOM_AUTH';
  bemteviCredentialId?:string;
  bemteviCredentialRevision?:number;
  query?:(input:Input)=>Record<string,string>;
  maxResponseBytes?:number;
  encode(input:Input):Record<string,unknown>;
  decode(response:unknown):Result|null;
}
export interface JadeIdentityAdapterOptions extends JadeErpHttpOptions {
  profile(org:string,operation:'IDENTIFY'|'VERIFY'):Promise<JadeErpProfile<{sender:string;document?:string},JadeErpMatch>|null>;
}
function text(value:unknown){
  return typeof value==='string'&&value.trim()&&!/[\r\n]/.test(value)?value:null;
}

const ksysOrigin='https://api.ksys.net.br';
export const ksysHelpdeskBase=ksysOrigin+'/php-helpdesk';
export function isKsysHost(destination:URL){
  return destination.hostname.replace(/\.+$/,'')==='api.ksys.net.br';
}
const ksysOriginPolicy=z.tuple([z.literal(ksysOrigin)]);
const ksysBearer=z.strictObject({
  type:z.literal('BEARER'),revision:z.int().positive(),
  secret:z.strictObject({token:z.string().max(4096).regex(/^[A-Za-z0-9._~+/-]+=*$/)}),
  metadata:z.object({allowedOrigins:ksysOriginPolicy,baseUrl:z.string().optional()}),
});
const ksysCustomAuth=z.strictObject({
  type:z.literal('HTTP_HEADER'),revision:z.int().positive(),secret:z.unknown(),
  metadata:z.object({allowedOrigins:ksysOriginPolicy,customAuth:z.literal(true),baseUrl:z.string().optional()}),
});

// Fixed server-side policy. Never accept a second header name or origin from the Flow.
function ksysHeaders<Input,Result>(org:string,profile:JadeErpProfile<Input,Result>,options:JadeErpHttpOptions){
  const {credentialId,credentialRevision,bemteviCredentialId:selectorId,bemteviCredentialRevision:selectorRevision}=profile;
  if(profile.provider!=='KSYS')return null;
  const allowed=profile.method==='GET'?[ksysHelpdeskBase+'/clientes.php',ksysHelpdeskBase+'/tickets.php']:
    profile.method==='POST'?[ksysHelpdeskBase+'/criar_solicitacao.php']:[];
  if(!allowed.includes(profile.url))return null;
  // Resolve at dispatch, including the first lookup after a delayed reservation.
  if(profile.authMode==='CUSTOM_AUTH'){
    if(selectorId!==undefined||selectorRevision!==undefined)return null;
    return async()=>{
      try{
        const credential=ksysCustomAuth.parse(await options.resolveCredential(org,credentialId));
        if(credential.revision!==credentialRevision||(credential.metadata.baseUrl!==undefined&&
          !matchesHttpCredentialBaseUrl(credential.metadata.baseUrl,profile.url)))return null;
        return parseCustomAuthHeaders(credential.secret,credential.metadata.allowedOrigins);
      }catch{return null;}
    };
  }
  if(profile.authMode!==undefined||!selectorId||!z.uuid().safeParse(selectorId).success
    ||credentialId.toLowerCase()===selectorId.toLowerCase()||!z.int().positive().safeParse(selectorRevision).success)return null;
  return async()=>{
    try{
      const [api,selector]=await Promise.all([credentialId,selectorId].map(async id=>
        ksysBearer.parse(await options.resolveCredential(org,id))));
      if(!api||!selector||api.revision!==credentialRevision||selector.revision!==selectorRevision||
        api.secret.token===selector.secret.token||[api,selector].some(row=>row.metadata.baseUrl!==undefined&&
          !matchesHttpCredentialBaseUrl(row.metadata.baseUrl,profile.url)))return null;
      return {authorization:'Bearer '+api.secret.token,'authorization-bemtevi':'Bearer '+selector.secret.token};
    }catch{return null;}
  };
}

export function createJadeErpHttp(options:JadeErpHttpOptions){
  const request=options.request??createAutomationSafeHttp({});
  return async function prepare<Input,Result>(org:string,profile:JadeErpProfile<Input,Result>|null,input:Input,idempotencyKey?:string){
    if(!profile||profile.organizationId!==org||!z.uuid().safeParse(profile.credentialId).success
      ||!Number.isSafeInteger(profile.credentialRevision)||profile.credentialRevision<1)return null;
    let destination:URL;
    try{destination=validateAutomationTarget(profile.url);}catch{return null;}
    if(destination.search||/[?#{}]/.test(profile.url))return null;
    const official=isKsysHost(destination);
    const loadPair=official?ksysHeaders(org,profile,options):null;
    if(official&&!loadPair||!official&&(profile.authMode!==undefined||profile.bemteviCredentialId!==undefined||profile.bemteviCredentialRevision!==undefined))return null;
    let allowedOrigins=[ksysOrigin];
    const headers:Record<string,string>={accept:'application/json','content-type':'application/json'};
    if(!loadPair){
      const credential=await options.resolveCredential(org,profile.credentialId);
      if(credential.revision!==profile.credentialRevision)return null;
      allowedOrigins=HttpCredentialPolicySchema.parse({allowedOrigins:credential.metadata?.allowedOrigins}).allowedOrigins;
      const base=credential.metadata?.baseUrl;
      if(!allowedOrigins.includes(destination.origin)||(base!==undefined&&
          (typeof base!=='string'||!matchesHttpCredentialBaseUrl(base,profile.url))))return null;
      const {secret}=credential;
      if(credential.type==='BEARER'&&text(secret.token))headers.authorization='Bearer '+secret.token;
      else if(credential.type==='BASIC'&&text(secret.username)&&text(secret.password)){
        headers.authorization='Basic '+Buffer.from(String(secret.username)+':'+String(secret.password)).toString('base64');
      }else if(credential.type==='HTTP_HEADER'&&text(secret.name)&&text(secret.value)){
        const name=String(secret.name).toLowerCase();
        // This server-owned BTV profile uses the same credential header as the JRC connector.
        const btvHeader=profile.provider==='BTV'&&name==='token'&&/^[!-~]{1,256}$/.test(String(secret.value));
        if(!btvHeader&&!/^(?:x-[a-z0-9_-]+|authorization|api-key)$/.test(name))return null;
        headers[name]=String(secret.value);
      }else return null;
    }
    if(idempotencyKey)headers['idempotency-key']=idempotencyKey;
    const method=profile.method??'POST';
    const maxResponseBytes=profile.maxResponseBytes??32768;
    if(!Number.isInteger(maxResponseBytes)||maxResponseBytes<1||maxResponseBytes>262144)return null;
    let body:string|undefined;
    if(method==='GET'){
      if(!profile.query||idempotencyKey)return null;
      const params=Object.entries(profile.query(input));
      if(params.length>20)return null;
      for(const [key,value] of params){
        if(!/^[a-z][a-z0-9_]{0,47}$/i.test(key)||typeof value!=='string'||/[\r\n]/.test(value))return null;
        destination.searchParams.set(key,value);
      }
      if(destination.href.length>2048)return null;
    }else{
      if(method!=='POST'||profile.query)return null;
      body=JSON.stringify(profile.encode(input));
      if(!body||Buffer.byteLength(body)>16*1024)return null;
    }
    return async()=>{
      const pair=loadPair?await loadPair():{};
      if(!pair)return null;
      const response=await request({method,url:destination.href,headers:{...headers,...pair},...(body?{body}:{}),allowedOrigins,
        retryAttempts:0,redirectLimit:0,timeoutMs:5000,maxResponseBytes});
      if(response.outcome!=='success'||response.status<200||response.status>=300||Buffer.byteLength(response.body)>maxResponseBytes)return null;
      return profile.decode(JSON.parse(response.body));
    };
  };
}

export function createJadeErpIdentityAdapter(options:JadeIdentityAdapterOptions):JadeIdentityErp{
  const prepare=createJadeErpHttp(options);
  async function read(scope:JadeIdentityScope,document?:string){
    try{
      const profile=await options.profile(scope.organizationId,document===undefined?'IDENTIFY':'VERIFY');
      const dispatch=await prepare(scope.organizationId,profile,
        document===undefined?{sender:scope.sender}:{sender:scope.sender,document});
      return dispatch?await dispatch():null;
    }catch{return null}
  }
  return {identify:scope=>read(scope),verify:(scope,document)=>read(scope,document)};
}
