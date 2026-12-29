import {projectHttpResponse} from './http-projection.js';
import { AutomationHttpError, type AutomationHttpRequest, type AutomationHttpResponse } from '../automation-integrations/safe-http.js';
import type { CredentialType } from '../automation-integrations/credentials.js';
import type { OutboxRow } from './repository.js';
import type { ExternalEffectDispatcher } from './service.js';
import {validateRequestProfile} from './http-request-profile.js';
import { renderAutomationIoPayload } from './io-payload.js';
import {HttpQueryNodeConfigSchema,parseCustomAuthHeaders} from '@jrc/contracts';
import {assertHttpCredentialPolicy} from './http-query-policy.js';
import type {N8nAgentGuard} from './n8n-agent-guard.js';

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === 'string' ? value : '';

// Response bodies and headers can become Flow state. Reject credential echoes before
// projection, logging or resuming, including JSON escapes and stripped Bearer values.
function rejectAuthEcho(auth:Record<string,string>,response:AutomationHttpResponse,password?:string){
  // A numeric routing ID is not an access token. It often appears inside dates
  // and content lengths. Reject a reflected header by name, not a substring.
  const secrets=Object.entries(auth)
    .filter(([name,value])=>!/(?:tenant|company|app|account|organization|user|client)[-_]?id$/u.test(name)||!/^\d+$/u.test(value))
    .map(([,value])=>value.replace(/^(?:Bearer|Basic)\s+/iu,''));
  if(password)secrets.push(password);
  const check=(value:string)=>{
    if(secrets.some(secret=>value.includes(secret)))throw new AutomationHttpError('AUTOMATION_HTTP_RESPONSE_INVALID',true);
  };
  for(const [key,value] of Object.entries(response.headers)){
    if(Object.hasOwn(auth,key.toLowerCase()))throw new AutomationHttpError('AUTOMATION_HTTP_RESPONSE_INVALID',true);
    check(key);
    check(value);
  }
  check(response.body);
  if(response.body.includes('\\')||secrets.length!==Object.keys(auth).length){
    try{
      JSON.parse(response.body,(key,value:unknown)=>{
        if(Object.hasOwn(auth,key.toLowerCase()))throw new AutomationHttpError('AUTOMATION_HTTP_RESPONSE_INVALID',true);
        check(key);
        if(typeof value==='string')check(value);
        return value;
      });
    }catch(error){
      // A plain text response may also contain backslashes.
      if(!(error instanceof SyntaxError))throw new AutomationHttpError('AUTOMATION_HTTP_RESPONSE_INVALID',true);
    }
  }
}
export interface AutomationHttpEffectOptions {
  agentGuard?: N8nAgentGuard;
  request(input: AutomationHttpRequest): Promise<AutomationHttpResponse>;
  resolveCredential(org: string, id: string): Promise<{ type: CredentialType; secret: Record<string, unknown>;metadata?:Record<string,unknown>;revision?:number }>;
  audit(item: OutboxRow, outcome: string, started: number, credentialId?: string, detail?: Record<string, unknown>): Promise<void>;
}
export function createAutomationHttpEffectDispatcher(options: AutomationHttpEffectOptions): ExternalEffectDispatcher {
  return { dispatch: async item => {
    const started = Date.now(); let credentialId: string | undefined, method = text(item.payload.method) || 'GET';
    let phase: 'prepare' | 'request' | 'audit' = 'prepare';
    let guarded = item.payload.requestProfile==='N8N_AGENT_HML' || options.agentGuard?.reserved(item.payload.credentialId);
    try {
      const queryConfig=item.payload.httpConfigVersion===undefined?null:HttpQueryNodeConfigSchema.parse(Object.fromEntries(Object.entries(item.payload).filter(([key])=>!['variables','runtimeStateVersion','nodeType'].includes(key))));
      // Render values after parsing JSON so quotes in customer text cannot alter the document.
      const writing=queryConfig?.httpConfigVersion===2;
      const payload = renderAutomationIoPayload(writing?{...item.payload,bodyJson:undefined,body:JSON.parse(queryConfig.bodyJson)}:item.payload);
      guarded ||= options.agentGuard?.reserved(payload.credentialId);
      if(guarded && (!writing || queryConfig.requestProfile!=='N8N_AGENT_HML'||!options.agentGuard))
        throw new Error('AUTOMATION_AGENT_BLOCKED');
      const originalBody=payload.body;
      if(writing){
        if(queryConfig.requestProfile)validateRequestProfile(queryConfig.requestProfile,payload.body);
        payload.bodyJson=JSON.stringify(payload.body);
        delete payload.body;
      }
      method = text(payload.method) || 'GET';
      credentialId = text(payload.credentialId) || undefined;
      const resolved = credentialId ? await options.resolveCredential(item.organizationId, credentialId) : null;
      let queryPolicy:string[]|undefined,url=text(payload.url);
      if(queryConfig){
        queryPolicy=assertHttpCredentialPolicy(item.organizationId,queryConfig,resolved?{id:queryConfig.credentialId,organizationId:item.organizationId,type:resolved.type,status:'ACTIVE',revision:resolved.revision??0,allowedOrigins:resolved.metadata?.allowedOrigins,customAuth:resolved.metadata?.customAuth,baseUrl:resolved.metadata?.baseUrl}:null);
        const rendered=guarded?queryConfig:HttpQueryNodeConfigSchema.parse(Object.fromEntries(Object.entries(payload).filter(([key])=>!['variables','runtimeStateVersion','nodeType'].includes(key))));
        const destination=new URL(queryConfig.url);for(const [name,value]of Object.entries(rendered.queryParameters))destination.searchParams.set(name,value);url=destination.href;
      }
      if(!queryConfig&&resolved?.metadata?.baseUrl!==undefined)throw new Error('AUTOMATION_HTTP_CREDENTIAL_INVALID');
      const headers = { ...object(payload.headers) } as Record<string, string>;
      if(writing){
        headers['content-type']='application/json';
        headers.accept='application/json';
        if(resolved?.type==='HTTP_HEADER'&&Object.hasOwn(headers,text(resolved.secret.name).toLowerCase()))throw new Error('AUTOMATION_HTTP_HEADER_CONFLICT');
        payload.body=payload.bodyJson;
      }
      let customHeaders:Record<string,string>|undefined;
      if(resolved?.metadata?.customAuth===true){
        // Unversioned historical nodes do not pin a revision or enforce an origin.
        if(!queryPolicy||resolved.type!=='HTTP_HEADER')throw new Error('AUTOMATION_HTTP_CREDENTIAL_INVALID');
        customHeaders=parseCustomAuthHeaders(resolved.secret,queryPolicy);
        if(Object.keys(headers).some(name=>Object.hasOwn(customHeaders!,name.toLowerCase())))
          throw new Error('AUTOMATION_HTTP_HEADER_CONFLICT');
        Object.assign(headers,customHeaders);
      }else if (resolved) {
        const secret = resolved.secret;
        if(resolved.type==='HTTP_HEADER'&&Object.hasOwn(secret,'headers'))throw new Error('AUTOMATION_HTTP_CREDENTIAL_INVALID');
        if(queryConfig){
          const required=resolved.type==='BEARER'?['token']:resolved.type==='BASIC'?['username','password']:['name','value'];
          if(required.some(key=>!text(secret[key]).trim()))throw new Error('AUTOMATION_HTTP_CREDENTIAL_INVALID');
        }
        if (resolved.type === 'BEARER') headers.authorization = `Bearer ${text(secret.token)}`;
        else if (resolved.type === 'BASIC') headers.authorization = `Basic ${Buffer.from(`${text(secret.username)}:${text(secret.password)}`).toString('base64')}`;
        else if (resolved.type === 'HTTP_HEADER') headers[text(secret.name)] = text(secret.value);
        else Object.assign(headers, object(secret.headers));
        if(resolved.metadata?.baseUrl!==undefined){
          const name=resolved.type==='HTTP_HEADER'?text(secret.name):'authorization';
          customHeaders={[name.toLowerCase()]:headers[name]!};
        }
      }
      const agent=guarded&&queryConfig&&resolved?.type==='BEARER'
        ?await options.agentGuard?.prepare(item,queryConfig,originalBody):null;
      if(guarded&&!agent)throw new Error('AUTOMATION_AGENT_BLOCKED');
      if(agent){
        payload.body=JSON.stringify(agent.event);
        headers['x-request-id']=item.id;
      }
      phase = 'request';
      const response = await options.request({ method: method as AutomationHttpRequest['method'],
        url, headers, ...(payload.body === undefined ? {} : { body: typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body) }),
        timeoutMs: Number(payload.timeoutMs ?? 15000), retryAttempts: Number(payload.retryAttempts ?? 0),
        ...(queryConfig?{allowedOrigins:queryPolicy!,redirectLimit:0,maxResponseBytes:queryConfig.maxResponseBytes}:{}) });
      if(customHeaders)rejectAuthEcho(customHeaders,response,resolved?.type==='BASIC'?text(resolved.secret.password):undefined);
      if(queryConfig?.responseMode==='selected'){
        const review=agent?.review(response);
        if(agent&&(!review||review.status!==200||!['REPLY','END','GROUP','HANDOFF'].includes(review.fields.kind))){
          phase='audit';
          await options.audit(item,'unknown',started,credentialId,{status:'incomplete'});
          return {kind:'UNKNOWN',error:'AUTOMATION_AGENT_UNCONFIRMED'};
        }
        const source=review?{status:review.status,body:JSON.stringify(review.fields)}:response;
        const output=response.outcome==='success'?projectHttpResponse(source,queryConfig.responseFields):null;
        if(agent&&!output)throw Error('AUTOMATION_AGENT_UNCONFIRMED');
        const uncertain=writing&&!output&&(response.outcome==='success'||response.status>=500||response.status===408);
        phase='audit';
        await options.audit(item,output?'success':uncertain?'unknown':'error',started,credentialId,{status:output?'completed':'incomplete'});
        if(uncertain)return {kind:'UNKNOWN',error:'AUTOMATION_HTTP_CONFIRMATION_REQUIRED'};
        return {kind:'SENT',...(agent?{commit:agent.commit}:{}),remoteReference:'io:'+item.id,resumePayload:output?{outcome:'success',output}:
          {outcome:response.outcome==='success'?'unknown':response.outcome,output:{status:response.status}}};
      }
      phase = 'audit';
      await options.audit(item, response.outcome, started, credentialId, { status: 'completed' });
      return { kind: 'SENT', remoteReference: `io:${item.id}`, resumePayload: { outcome: response.outcome,
        output: { status: response.status, headers: response.headers, body: response.body } } };
    } catch (error) {
      const code = error instanceof AutomationHttpError ? error.code : phase === 'prepare' ? 'AUTOMATION_HTTP_PREPARATION_FAILED' : phase === 'audit' ? 'AUTOMATION_HTTP_AUDIT_FAILED' : 'AUTOMATION_HTTP_TRANSPORT_FAILED';
      const uncertain = phase === 'audit' || (phase === 'request' && method !== 'GET' && (!(error instanceof AutomationHttpError) || error.dispatched));
      const outcome = uncertain ? 'unknown' : code === 'AUTOMATION_HTTP_TIMEOUT' ? 'timeout' : 'unknown';
      // Audit errors must also preserve the claimed UNKNOWN barrier, never trigger a blind replay.
      if (phase !== 'audit') try { await options.audit(item, outcome, started, credentialId, { error: code }); }
      catch { return { kind: 'UNKNOWN', error: 'AUTOMATION_HTTP_AUDIT_FAILED' }; }
      if (guarded) return {kind:'UNKNOWN',error:phase==='prepare'?'AUTOMATION_AGENT_BLOCKED':'AUTOMATION_AGENT_UNCONFIRMED'};
      if (uncertain) return { kind: 'UNKNOWN', error: code };
      return { kind: 'FAILED', error: code, resumePayload: { outcome, output: { error: code } } };
    }
  } };
}
