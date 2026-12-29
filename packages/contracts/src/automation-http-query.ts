import {z} from 'zod';
import {DataFieldPathSchema,DataVariableKeySchema} from './automation-data-v2.js';

export const HTTP_QUERY_MAX_RESPONSE_BYTES=32768;
const byteLength=(value:string)=>new TextEncoder().encode(value).byteLength;
function target(value:string,originOnly:boolean):boolean{
 try{const url=new URL(value),host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search||value.includes('{{')||value.includes('}}'))return false;
  if(!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||host.startsWith('[')||/^\d+(?:\.\d+){3}$/u.test(host))return false;
  return !originOnly||value===url.origin;
 }catch{return false;}
}
export const HttpAllowedOriginSchema=z.string().max(2048).refine(value=>target(value,true),'Informe apenas o origin HTTPS permitido, por exemplo https://api.empresa.com.');
// A credential stores a public HTTPS base, never a query, fragment or user information.
// Validate the raw path before URL parsing can normalize traversal or delimiters.
export function parseHttpCredentialBaseUrl(raw:string){
 const value=raw.trim();
 const match=/^https:\/\/([a-z0-9.-]+(?::[0-9]{1,5})?)((?:\/[a-z0-9._~-]+)*\/?)$/iu.exec(value);
 if(!match||value.length>2048||match[2]!.split('/').some(segment=>segment==='.'||segment==='..'))
  throw Error('CREDENTIAL_HTTP_BASE_URL_INVALID');
 const url=new URL(value);
 if(url.hostname.endsWith('.')||url.port==='0'||!HttpAllowedOriginSchema.safeParse(url.origin).success)
  throw Error('CREDENTIAL_HTTP_BASE_URL_INVALID');
 return {origin:url.origin,baseUrl:url.origin+url.pathname.replace(/\/$/u,'')};
}
export function matchesHttpCredentialBaseUrl(baseUrl:string,url:string):boolean{
 try{
  const base=parseHttpCredentialBaseUrl(baseUrl),next=parseHttpCredentialBaseUrl(url);
  return base.origin===next.origin&&(next.baseUrl===base.baseUrl||next.baseUrl.startsWith(base.baseUrl+'/'));
 }catch{return false;}
}
export const HttpCredentialBaseUrlSchema=z.string().max(2048).refine(value=>{
 try{return parseHttpCredentialBaseUrl(value).baseUrl===value;}catch{return false;}
},'Informe uma URL base HTTPS sem credenciais, parâmetros ou fragmento.');
export const HttpCredentialPolicySchema=z.strictObject({allowedOrigins:z.array(HttpAllowedOriginSchema).min(1).max(20).refine(values=>new Set(values).size===values.length,'Os destinos devem ser únicos.')});
const reserved=/authorization|cookie|token|password|senha|secret|api.?key|private.?key|credential|credencial/i;
const fieldName=DataVariableKeySchema.refine(v=>!reserved.test(v)&&!/^(?:message|contact|destino|preferenciaResposta)(?:\.|$)/i.test(v),'Escolha uma variável sem função reservada.');
export const ResponseFieldsSchema=z.array(z.strictObject({
 path:DataFieldPathSchema.refine(v=>!reserved.test(v),'Escolha um campo sem dados de acesso.'),
 target:fieldName,
})).min(1).max(16).refine(fields=>new Set(fields.map(f=>f.path)).size===fields.length&&
 new Set(fields.map(f=>f.target)).size===fields.length,'Cada campo e variável deve aparecer uma única vez.');
export type ResponseField=z.infer<typeof ResponseFieldsSchema>[number];
const getQuery=z.strictObject({
 responseMode:z.enum(['full','body','selected']).optional(),
 responseFields:ResponseFieldsSchema.optional(),
 httpConfigVersion:z.literal(1),method:z.literal('GET'),
 url:z.string().max(2048).refine(value=>target(value,false),'Use uma URL HTTPS fixa, sem credenciais, query, fragmento ou template.'),
 credentialId:z.uuid(),credentialRevision:z.number().int().positive(),
 queryParameters:z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/u),z.string().max(2048)).refine(value=>Object.keys(value).length<=20,'Use até 20 parâmetros de consulta.'),
 target:DataVariableKeySchema,timeoutMs:z.number().int().min(100).max(30000),
 maxResponseBytes:z.number().int().min(1024).max(HTTP_QUERY_MAX_RESPONSE_BYTES),retryAttempts:z.number().int().min(0).max(2),
});
function validJsonBody(value:string){
 if(byteLength(value)>32768)return false;
 try{
  const root:unknown=JSON.parse(value);
  const check=(item:unknown,depth:number):boolean=>depth<=16&&(
   typeof item==='number'?Number.isFinite(item):
   !item||typeof item!=='object'||Object.entries(item).every(([key,child])=>
    !/^(?:__proto__|constructor|prototype|password|api[_-]?key|authorization|token|secret)$/i.test(key)&&!key.includes('{{')&&check(child,depth+1)));
  return !!root&&typeof root==='object'&&!Array.isArray(root)&&check(root,0);
 }catch{return false;}
}
const writeQuery=getQuery.extend({
 forwardService:z.enum(['A','B']).optional(),contextVariable:DataVariableKeySchema.optional(),
 requestProfile:z.enum(['RECENT','OPEN','BY_ORDER','DOCUMENT','FORWARD_CONTACT','N8N_AGENT_HML']).optional(),
 httpConfigVersion:z.literal(2),method:z.enum(['POST','PUT','PATCH']),
 retryAttempts:z.literal(0),
 headers:z.strictObject({
  'accept-language':z.string().regex(/^[a-zA-Z-]{2,35}$/).optional(),
  'x-request-id':z.string().max(128).regex(/^[a-zA-Z0-9_.:{}-]+$/).optional(),
 }),
 bodyJson:z.string().max(32768).refine(validJsonBody,'Informe um objeto JSON de até 32 KiB, sem credenciais ou chaves dinâmicas.'),
}).refine(v=>v.requestProfile==='FORWARD_CONTACT'?!!v.forwardService===!!v.contextVariable:
 v.forwardService===undefined&&v.contextVariable===undefined,{path:['bodyJson'],message:'Verifique o modelo de encaminhamento.'})
 .refine(v=>!v.requestProfile||v.method==='POST',{path:['method'],message:'O perfil de consulta exige POST.'})
 .refine(v=>{
   if(v.requestProfile!=='N8N_AGENT_HML')return true;
   if(v.responseMode!=='selected'||v.responseFields?.length!==5||
      !['kind','texto','complemento','setor','grupo'].every(key=>v.responseFields?.some(field=>field.path===key))||
      Object.keys(v.headers).length||Object.keys(v.queryParameters).length)return false;
   return v.bodyJson===JSON.stringify({operacao:'AGENT',texto:'{{message}}'});
 },{path:['bodyJson'],message:'O ensaio do agente exige a mensagem original e cinco campos de resposta, sem cabeçalhos ou parâmetros extras.'});
export const HttpQueryNodeConfigSchema=z.discriminatedUnion('httpConfigVersion',[getQuery,writeQuery])
 .refine(v=>v.responseMode==='selected'
   ?!!v.responseFields&&fieldName.safeParse(v.target).success&&v.responseFields.every(f=>f.target!==v.target)
   :v.responseFields===undefined,{path:['responseFields'],message:'Selecione de 1 a 16 campos e use uma variável separada para o código HTTP.'});
export type HttpQueryNodeConfig=z.infer<typeof HttpQueryNodeConfigSchema>;
// A native ERP step has no arbitrary URL, headers, credential or payload.
export const JadeStepSchema=z.strictObject({
 jadeConfigVersion:z.literal(1),
 operation:z.enum(['ISSUE','WAIT','CHECK_TICKET','CHECK_BILLING','CREATE_TICKET','SECOND_COPY']),
 target:fieldName,
});
export function compatibleHttpQuerySchema(legacy:z.ZodType):z.ZodType{
 return z.unknown().superRefine((value,context)=>{
  const marker=value&&typeof value==='object'&&!Array.isArray(value)?(value as Record<string,unknown>).httpConfigVersion:undefined;
  const internal=value&&typeof value==='object'&&'jadeConfigVersion' in value;
  const result=(internal?JadeStepSchema:marker===undefined?legacy:HttpQueryNodeConfigSchema).safeParse(value);
  if(!result.success)for(const issue of result.error.issues)context.addIssue({...issue,path:issue.path});
 });
}
const responseBase={type:z.literal('HTTP_RESPONSE'),nodeId:z.string().min(1).max(100)};
const responseBody=z.string().refine(value=>byteLength(value)<=HTTP_QUERY_MAX_RESPONSE_BYTES,'A resposta fictícia aceita até 32 KiB em UTF-8.');
export const HttpSimulationResponseSchema=z.discriminatedUnion('outcome',[
 z.strictObject({...responseBase,outcome:z.literal('success'),status:z.number().int().min(200).max(299),body:responseBody}),
 z.strictObject({...responseBase,outcome:z.literal('client_error'),status:z.number().int().min(400).max(499),body:responseBody}),
 z.strictObject({...responseBase,outcome:z.literal('server_error'),status:z.number().int().min(500).max(599),body:responseBody}),
 z.strictObject({...responseBase,outcome:z.literal('timeout')}),z.strictObject({...responseBase,outcome:z.literal('unknown')}),
]);
export type HttpSimulationResponse=z.infer<typeof HttpSimulationResponseSchema>;
export const HttpCredentialCatalogPageSchema=z.strictObject({
 schemaVersion:z.literal(1),scope:z.strictObject({organizationId:z.uuid(),rootAutomationId:z.uuid()}),
 data:z.array(z.strictObject({id:z.uuid(),name:z.string().min(1).max(120),type:z.enum(['HTTP_HEADER','BEARER','BASIC']),revision:z.number().int().positive(),allowedOrigins:z.array(HttpAllowedOriginSchema).max(20),baseUrl:HttpCredentialBaseUrlSchema.optional()})).max(200),
 nextCursor:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u).nullable(),
});
export type HttpCredentialCatalogPage=z.infer<typeof HttpCredentialCatalogPageSchema>;
