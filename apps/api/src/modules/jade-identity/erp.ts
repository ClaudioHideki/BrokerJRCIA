import {HttpCredentialPolicySchema} from '@jrc/contracts';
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
  provider?:'BTV';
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
export function createJadeErpHttp(options:JadeErpHttpOptions){
  const request=options.request??createAutomationSafeHttp({});
  return async function prepare<Input,Result>(org:string,profile:JadeErpProfile<Input,Result>|null,input:Input,idempotencyKey?:string){
    if(!profile||profile.organizationId!==org||!z.uuid().safeParse(profile.credentialId).success
      ||!Number.isSafeInteger(profile.credentialRevision)||profile.credentialRevision<1)return null;
    const credential=await options.resolveCredential(org,profile.credentialId);
    if(credential.revision!==profile.credentialRevision)return null;
    const {allowedOrigins}=HttpCredentialPolicySchema.parse({allowedOrigins:credential.metadata?.allowedOrigins});
    const destination=validateAutomationTarget(profile.url,allowedOrigins);
    if(destination.search||/[?#{}]/.test(profile.url))return null;

    const headers:Record<string,string>={accept:'application/json','content-type':'application/json'};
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
      const response=await request({method,url:destination.href,headers,...(body?{body}:{}),allowedOrigins,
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
