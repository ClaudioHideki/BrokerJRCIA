import { z } from 'zod';
import { destination, PartnerCheckUnavailable } from './meta-partner-transport.js';
import type { MetaPartnerTransportInput, MetaPartnerTransportProof } from './meta-partner-transport.js';

const batchReply = z.array(z.object({ code: z.number().int(), body: z.string() })).length(4);
const permissions = z.object({data: z.array(z.object({permission:z.string(),status:z.string()}))});
const numbers = z.object({data: z.array(z.object({id:z.string(),status:z.string()}))});
const routing = z.object({roles:z.array(z.string()),is_standby:z.literal(false)});
const expectedRoles = ['customer_service','marketing','ctwa','utility','escalation'];
const limit = 65_536;
type Send = (url:string,init:RequestInit)=>Promise<Response>;

const temporaryStatus = (status:number) => status===429 || (status>=500 && status<600);
const networkCodes = new Set([
  'ECONNRESET','ECONNREFUSED','ETIMEDOUT','EAI_AGAIN','EHOSTUNREACH','ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET',
]);
function temporaryNetworkError(error:unknown) {
  if (error instanceof DOMException && error.name==='TimeoutError') return true;
  if (!(error instanceof Error)) return false;
  // Node fetch wraps socket failures in TypeError. Do not classify a generic
  // fetch rejection, a redirect, TLS validation or a malformed reply as transient.
  return [error,error.cause].some(e=>e instanceof Error && 'code' in e &&
    typeof e.code==='string' && networkCodes.has(e.code));
}

async function boundedBatch(response:Response) {
  if (!response.body || !response.ok || Number(response.headers.get('content-length'))>limit) {
    void response.body?.cancel().catch(()=>{});
    if (temporaryStatus(response.status)) throw new PartnerCheckUnavailable();
    throw new Error();
  }
  const reader=response.body.getReader();
  const buffer=new Uint8Array(limit);
  let offset=0;
  try {
    for (let chunks=0;chunks<256;chunks++) {
      const {done,value}=await reader.read();
      if (done) {
        const raw=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,offset));
        return batchReply.parse(JSON.parse(raw)).map(row=>{
          if (temporaryStatus(row.code)) return undefined;
          if (row.code!==200) throw new Error();
          return JSON.parse(row.body) as unknown;
        });
      }
      if (offset+value.byteLength>limit) throw new Error();
      buffer.set(value,offset);
      offset+=value.byteLength;
    }
    throw new Error();
  } finally {
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

// The app identified by the bearer must own the routing roles. Enrollment and
// management of templates by a different app do not authorize service replies.
async function readPartnerTransport(
  input:MetaPartnerTransportInput, send:Send=globalThis.fetch,
):Promise<MetaPartnerTransportProof> {
  const {graphVersion,phoneNumberId,wabaId,appId,accessToken}=input;
  try {
    if (!/^v\d{1,3}\.\d{1,2}$/u.test(graphVersion) ||
        ![phoneNumberId,wabaId,appId].every(id=>/^[1-9]\d{4,63}$/u.test(id)) ||
        !/^[!-~]{16,4096}$/u.test(accessToken)) throw new Error();
    const batch=[
      'app?fields=id','me/permissions',
      wabaId+'/phone_numbers?fields=id,status&limit=100',phoneNumberId+'/routing_roles',
    ].map(relative_url=>({method:'GET',relative_url}));
    const response=await send('https://graph.facebook.com/'+graphVersion+'/',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Authorization:'Bearer '+accessToken},
      body:new URLSearchParams({batch:JSON.stringify(batch)}),
    });
    const results=await boundedBatch(response);
    const [app,grants,phones,roles]=results;
    // A definitive mismatch in any successful read takes precedence over a
    // simultaneous outage. Only the 429/5xx rows are marked as undefined.
    if (app!==undefined && z.object({id:z.string()}).parse(app).id!==appId) throw new Error();
    if (grants!==undefined) {
      const scopes=permissions.parse(grants).data;
      for (const scope of ['whatsapp_business_messaging','whatsapp_business_management']) {
        const matches=scopes.filter(row=>row.permission===scope);
        if (matches.length!==1||matches[0]?.status!=='granted') throw new Error();
      }
    }
    if (phones!==undefined) {
      const registered=numbers.parse(phones).data.filter(p=>p.id===phoneNumberId);
      if (registered.length!==1||registered[0]?.status!=='CONNECTED') throw new Error();
    }
    if (roles===undefined) throw new PartnerCheckUnavailable();
    const actual=routing.parse(roles).roles;
    const responsible=actual.length===expectedRoles.length && expectedRoles.every(role=>actual.includes(role));
    if (results.includes(undefined)) {
      if (!responsible) throw new Error();
      throw new PartnerCheckUnavailable();
    }
    return {appId,wabaId,phoneNumberId,messaging:true,responsible,expiresAtMs:Date.now()+60_000};
  } catch (error) {
    // Never propagate Graph's body, request headers, token or identity to application logs.
    if (error instanceof PartnerCheckUnavailable || temporaryNetworkError(error)) throw new PartnerCheckUnavailable();
    throw new Error('META_PARTNER_TRANSPORT_UNVERIFIED');
  }
}

export async function verifyPartnerTransport(input:MetaPartnerTransportInput,send?:Send) {
  const proof=await readPartnerTransport(input,send);
  if (!proof.responsible) throw new Error('META_PARTNER_TRANSPORT_UNVERIFIED');
  return proof;
}

type Identity = Pick<MetaPartnerTransportInput,'organizationId'|'channelId'|'wabaId'|'phoneNumberId'>;
export function partnerMode(env:NodeJS.ProcessEnv, identity:Identity) {
  const d=destination(env.META_PARTNER_SCOPE);
  const mode=env.META_PARTNER_MODE;
  if (d && (mode==='VERIFY'||mode==='LIVE') && d.organizationId===identity.organizationId &&
      d.channelId===identity.channelId && d.wabaId===identity.wabaId &&
      d.phoneNumberId===identity.phoneNumberId) return mode;
}

// Do not change the account grant, switch routing or persist external errors on refresh.
export async function inspectPartnerTransport(env:NodeJS.ProcessEnv, identity:Identity, send?:Send) {
  const mode=partnerMode(env,identity);
  if (!mode) return;
  const scope=destination(env.META_PARTNER_TRANSPORT_SCOPE);
  const {META_PARTNER_TRANSPORT_APP_ID:appId,META_PARTNER_TRANSPORT_TOKEN:accessToken,
    META_GRAPH_VERSION:graphVersion}=env;
  if (!scope || !accessToken || !appId || !graphVersion || env.META_PARTNER_TRANSPORT_SCOPE!==env.META_PARTNER_SCOPE ||
      appId===env.META_APP_ID || [env.META_PARTNER_APP_SECRET,env.META_PARTNER_VERIFY_TOKEN,
        env.META_APP_SECRET,env.META_WEBHOOK_VERIFY_TOKEN].includes(accessToken)) return 'NEEDS_ACCESS' as const;
  try {
    const proof=await readPartnerTransport({...scope,appId,accessToken,graphVersion},send);
    return proof.responsible ? mode : 'NEEDS_ROUTING' as const;
  } catch { return 'UNVERIFIED' as const; }
}
