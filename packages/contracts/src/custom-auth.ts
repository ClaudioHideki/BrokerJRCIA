import {HttpAllowedOriginSchema} from './automation-http-query.js';

const ksysOrigin='https://api.ksys.net.br';
const bearer=/^Bearer ([A-Za-z0-9._~+/-]+=*)$/iu;
const authName=/^(?:authorization-bemtevi|(?:[a-z0-9]+[-_])*(?:auth|authorization|(?:api|app|client|access|session|subscription)?(?:token|key|secret)|signature|credential|password|(?:client|tenant|company|app|account|organization|user)[-_]?id)(?:[-_]\d+)?)$/u;
const reserved=/^(?:(?:x-)?(?:forwarded|real-|original-|rewrite-|proxy-|http-|content-|request-|trace-|correlation-|idempotency-|internal-|amzn-|envoy-|remote-|ssl-|method-|host-|client-ip)|sec-|access-control-)/u;
function authHeaderName(key:string){
 const name=key.toLowerCase();
 return /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u.test(key)&&!reserved.test(name)&&authName.test(name);
}
export function isHttpCredentialHeaderName(key:string):boolean{
 return authHeaderName(key)&&key.toLowerCase()!=='authorization-bemtevi';
}
function fail():never{throw new Error('CUSTOM_AUTH_INVALID');}
function object(value:unknown):value is Record<string,unknown>{
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
}

/** Only secret authentication headers. No expressions, URLs, payloads or transport options. */
export function parseCustomAuthHeaders(secret:unknown,origins:readonly string[]):Record<string,string>{
 if(!Array.isArray(origins)||origins.length!==1||!HttpAllowedOriginSchema.safeParse(origins[0]).success)fail();
 const origin=origins[0] as string;
 const host=new URL(origin).hostname;
 if(host.endsWith('.')||host==='api.ksys.net.br'&&origin!==ksysOrigin)fail();
 if(!object(secret)||Object.keys(secret).length!==1||!Object.hasOwn(secret,'headers')||!object(secret.headers))fail();
 const entries=Object.entries(secret.headers);
 if(!entries.length||entries.length>12)fail();
 const headers:Record<string,string>={};
 let bytes=0;
 for(const [key,value] of entries){
  const name=key.toLowerCase();
  if(!authHeaderName(key)||
     Object.hasOwn(headers,name)||typeof value!=='string'||value.length>8192||!/^[ -~]+$/u.test(value)||
     value.trim()!==value||value.includes('{{')||value.includes('}}'))fail();
  bytes+=name.length+value.length+4;
  if(bytes>12288)fail();
  headers[name]=value;
 }
 if(origin===ksysOrigin){
  const api=bearer.exec(headers.authorization??'')?.[1];
  const company=bearer.exec(headers['authorization-bemtevi']??'')?.[1];
  if(entries.length!==2||!api||!company||api===company||api.length>4096||company.length>4096)fail();
  headers.authorization='Bearer '+api;
  headers['authorization-bemtevi']='Bearer '+company;
 }else if(Object.hasOwn(headers,'authorization-bemtevi'))fail();
 return headers;
}

/** Detect duplicate keys before the form submits the parsed secret, including escaped spellings. */
export function parseCustomAuthJson(raw:string,origins:readonly string[]):Record<string,string>{
 if(typeof raw!=='string'||raw.length>32768)fail();
 let secret:unknown;
 try{secret=JSON.parse(raw);}catch{fail();}
 const headers=parseCustomAuthHeaders(secret,origins);
 // With this exact two-level schema there is one separator per key outside quoted strings.
 const separators=raw.replace(/"(?:[^"\\]|\\.)*"/gu,'').split(':').length-1;
 if(separators!==Object.keys(headers).length+1)fail();
 return headers;
}
