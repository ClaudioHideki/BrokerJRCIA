import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { OrganizationTransaction, TenantTransaction } from '../../db/tenant-transaction.js';
import { createIntegrationSecrets } from '../integrations/secrets.js';
import type { RateLimitStore } from '../auth/rate-limit/store.js';
import {AiCredentialPolicySchema,type AiModelPolicy,HttpCredentialPolicySchema,parseCustomAuthHeaders,
 openAIConversationModels,storedOpenAIConversationModels,type StoredOpenAIConversationModel,
 HttpCredentialBaseUrlSchema,isHttpCredentialHeaderName} from '@jrc/contracts';

export const CredentialTypeSchema=z.enum(['HTTP_HEADER','BEARER','BASIC','POSTGRES','MYSQL','AI_PROVIDER','GENERIC_JSON']);
export type CredentialType=z.infer<typeof CredentialTypeSchema>;
export interface CredentialRow {id:string;organizationId:string;name:string;type:CredentialType;encryptedSecret:string|null;keyVersion:number;fingerprint:string;metadata:Record<string,unknown>;status:'ACTIVE'|'REVOKED';revision:number;lastTestedAt:Date|null;createdAt:Date;updatedAt:Date}
export interface CredentialRepository {
 managedModel?(tx:TenantTransaction,input:{org:string;id:string;revision:number;model:string;metadata:Record<string,unknown>}):Promise<CredentialRow|null>;
 list(tx:TenantTransaction,org:string):Promise<CredentialRow[]>;get(tx:TenantTransaction,org:string,id:string,lock?:boolean):Promise<CredentialRow|null>;
 insert(tx:TenantTransaction,row:{org:string;id:string;name:string;type:CredentialType;encrypted:string;keyVersion:number;fingerprint:string;metadata:Record<string,unknown>}):Promise<CredentialRow>;
 rotate(tx:TenantTransaction,row:{org:string;id:string;revision:number;encrypted:string;keyVersion:number;fingerprint:string}):Promise<CredentialRow|null>;
 revoke(tx:TenantTransaction,org:string,id:string,revision:number):Promise<CredentialRow|null>;tested(tx:TenantTransaction,org:string,id:string):Promise<CredentialRow>;
 aiPolicy?(tx:TenantTransaction,input:{org:string;id:string;revision:number;policy:{models:AiModelPolicy[];monthlyCostMicros:number}}):Promise<CredentialRow|null>;
 policy?(tx:TenantTransaction,input:{org:string;id:string;revision:number;allowedOrigins:string[]}):Promise<CredentialRow|null>;
}
const columns=`id,organization_id AS "organizationId",name,type,encrypted_secret AS "encryptedSecret",key_version AS "keyVersion",fingerprint,metadata,status,revision,last_tested_at AS "lastTestedAt",created_at AS "createdAt",updated_at AS "updatedAt"`;
export function createPostgresCredentialRepository():CredentialRepository{return {
 async managedModel(tx,input){
  return (await tx.query<CredentialRow>(`update automation_credentials a set
    name=case when name=('OpenAI · '||(metadata->>'openaiModel')) and not exists(
      select 1 from automation_credentials other where other.organization_id=$1 and other.id<>$2 and other.name=('OpenAI · '||$4::text)
    ) then 'OpenAI · '||$4::text else name end,
    metadata=metadata||$5::jsonb,revision=revision+1,last_tested_at=now(),updated_at=now()
    where organization_id=$1 and id=$2 and revision=$3 and status='ACTIVE' and type='AI_PROVIDER'
    and metadata ? 'openaiModel' returning ${columns}`,
    [input.org,input.id,input.revision,input.model,JSON.stringify(input.metadata)])).rows[0]??null;
 },
 async list(tx,org){return (await tx.query<CredentialRow>(`select ${columns} from automation_credentials where organization_id=$1 order by updated_at desc`,[org])).rows;},
 async get(tx,org,id,lock=false){return (await tx.query<CredentialRow>(`select ${columns} from automation_credentials where organization_id=$1 and id=$2 ${lock?'for update':''}`,[org,id])).rows[0]??null;},
 async insert(tx,row){return (await tx.query<CredentialRow>(`insert into automation_credentials(organization_id,id,name,type,encrypted_secret,key_version,fingerprint,metadata) values($1,$2,$3,$4,$5,$6,$7,$8) returning ${columns}`,[row.org,row.id,row.name,row.type,row.encrypted,row.keyVersion,row.fingerprint,JSON.stringify(row.metadata)])).rows[0]!;},
 async rotate(tx,row){return (await tx.query<CredentialRow>(`update automation_credentials set encrypted_secret=$4,key_version=$5,fingerprint=$6,revision=revision+1,status='ACTIVE',
  last_tested_at=case when (type='AI_PROVIDER' and metadata ? 'openaiModel') or (type='HTTP_HEADER' and metadata ? 'customAuth') or metadata ? 'baseUrl' then null else last_tested_at end,
  updated_at=now() where organization_id=$1 and id=$2 and revision=$3 and status='ACTIVE' returning ${columns}`,[row.org,row.id,row.revision,row.encrypted,row.keyVersion,row.fingerprint])).rows[0]??null;},
 async revoke(tx,org,id,revision){return (await tx.query<CredentialRow>(`update automation_credentials set encrypted_secret=null,status='REVOKED',revision=revision+1,updated_at=now() where organization_id=$1 and id=$2 and revision=$3 and status='ACTIVE' returning ${columns}`,[org,id,revision])).rows[0]??null;},
 async tested(tx,org,id){return (await tx.query<CredentialRow>(`update automation_credentials set last_tested_at=now(),updated_at=now() where organization_id=$1 and id=$2 returning ${columns}`,[org,id])).rows[0]!;},
 async aiPolicy(tx,input){return (await tx.query<CredentialRow>(`update automation_credentials set metadata=jsonb_build_object('aiPolicy',$4::jsonb),revision=revision+1,updated_at=now() where organization_id=$1 and id=$2 and revision=$3 and status='ACTIVE' and type='AI_PROVIDER' and not (metadata ? 'openaiModel') returning ${columns}`,[input.org,input.id,input.revision,JSON.stringify(input.policy)])).rows[0]??null;},
 async policy(tx,input){return (await tx.query<CredentialRow>(`update automation_credentials set metadata=metadata||jsonb_build_object('allowedOrigins',$4::jsonb),revision=revision+1,updated_at=now() where organization_id=$1 and id=$2 and revision=$3 and status='ACTIVE' and type in ('HTTP_HEADER','BEARER','BASIC') returning ${columns}`,[input.org,input.id,input.revision,JSON.stringify(input.allowedOrigins)])).rows[0]??null;},
};}

export interface CredentialVault {activeVersion:number;seal(org:string,type:CredentialType,id:string,secret:Record<string,unknown>):{encrypted:string;fingerprint:string;keyVersion:number};open(row:CredentialRow):Record<string,unknown>}
export function createCredentialVault(serialized:string):CredentialVault{
 const parsed=z.record(z.string().regex(/^\d+$/),z.string()).parse(JSON.parse(serialized)) as Record<string,string>,versions=Object.keys(parsed).map(Number).sort((a,b)=>a-b);if(!versions.length)throw new Error('CREDENTIAL_VAULT_KEYRING_EMPTY');
 const vaults=new Map(versions.map(version=>[version,createIntegrationSecrets(parsed[String(version)]!)])),activeVersion=versions.at(-1)!;
 const context=(org:string,type:CredentialType,id:string,version:number)=>`${org}:${type}:${id}:key-${version}`;
 return {activeVersion,seal(org,type,id,secret){const value=JSON.stringify(z.record(z.string(),z.unknown()).parse(secret));if(Buffer.byteLength(value)>65536)throw new Error('CREDENTIAL_SECRET_TOO_LARGE');const vault=vaults.get(activeVersion)!;return {encrypted:vault.encrypt(context(org,type,id,activeVersion),value),fingerprint:createHmac('sha256',parsed[String(activeVersion)]!).update(value).digest('hex'),keyVersion:activeVersion};},
  open(row){if(row.status!=='ACTIVE'||!row.encryptedSecret)throw new Error('CREDENTIAL_REVOKED');const vault=vaults.get(row.keyVersion);if(!vault)throw new Error('CREDENTIAL_KEY_VERSION_UNAVAILABLE');return z.record(z.string(),z.unknown()).parse(JSON.parse(vault.decrypt(context(row.organizationId,row.type,row.id,row.keyVersion),row.encryptedSecret)));}};
}

const aiSecretSchema=z.strictObject({baseUrl:z.string().url().refine(value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.hash&&!url.search;}catch{return false;}},'Use um endpoint HTTPS sem credenciais.'),apiKey:z.string().min(1).max(8192),provider:z.string().max(100).optional()});
export class CredentialError extends Error{constructor(readonly code:string,readonly statusCode=422){super(code);}}
export interface CredentialTester {
 test(type:CredentialType,secret:Record<string,unknown>,metadata:Record<string,unknown>):Promise<void>;
 models?(secret:Record<string,unknown>,metadata:Record<string,unknown>):Promise<string[]>;
}
const httpTypes=new Set<CredentialType>(['BEARER','HTTP_HEADER','BASIC']);
function matchesOrigin(data:{allowedOrigins:string[];baseUrl?:string|undefined}){
 if(data.baseUrl===undefined)return true;
 try{return data.allowedOrigins.length===1&&data.allowedOrigins[0]===new URL(data.baseUrl).origin;}catch{return false;}
}
const customPolicy=HttpCredentialPolicySchema.extend({customAuth:z.literal(true),baseUrl:HttpCredentialBaseUrlSchema.optional()}).refine(matchesOrigin);
const boundPolicy=HttpCredentialPolicySchema.extend({baseUrl:HttpCredentialBaseUrlSchema}).refine(matchesOrigin);
const plain=z.string().min(1).max(8192).refine(s=>!!s.trim()&&!/[\u0000-\u001f\u007f]/u.test(s));
const boundSecrets={
 BEARER:z.strictObject({token:z.string().max(8192).regex(/^[!-~]+$/u)}),
 BASIC:z.strictObject({username:plain.refine(s=>!s.includes(':')),password:plain}),
 HTTP_HEADER:z.strictObject({name:z.string().refine(isHttpCredentialHeaderName),
  value:z.string().max(8192).regex(/^[ -~]+$/u).refine(s=>!!s.trim()&&s===s.trim())}),
};
function readBoundHttp(type:CredentialType,metadata:Record<string,unknown>,secret:Record<string,unknown>){
 if(!Object.hasOwn(metadata,'baseUrl')||!httpTypes.has(type))return null;
 const policy=boundPolicy.safeParse(metadata);
 const key=boundSecrets[type as keyof typeof boundSecrets].safeParse(secret);
 if(!policy.success||!key.success)throw new CredentialError('CREDENTIAL_HTTP_INVALID');
 return {metadata:policy.data,secret:key.data};
}
export function readCustomAuth(type:CredentialType,metadata:Record<string,unknown>,secret:Record<string,unknown>){
 if(!Object.hasOwn(metadata,'customAuth')&&!(type==='HTTP_HEADER'&&Object.hasOwn(secret,'headers')))return null;
 const policy=customPolicy.safeParse(metadata);
 if(type!=='HTTP_HEADER'||!policy.success)throw new CredentialError('CREDENTIAL_CUSTOM_AUTH_INVALID');
 try{
  const headers=parseCustomAuthHeaders(secret,policy.data.allowedOrigins);
  return {metadata:policy.data,secret:{headers}};
 }catch{throw new CredentialError('CREDENTIAL_CUSTOM_AUTH_INVALID');}
}
const simpleModel=z.enum(storedOpenAIConversationModels);
const simpleSelection=z.strictObject({openaiModel:z.enum(openAIConversationModels)});
const openaiOrigin='https://api.openai.com';
const simpleSecret=z.strictObject({
 baseUrl:z.enum([openaiOrigin,openaiOrigin+'/',openaiOrigin+'/v1',openaiOrigin+'/v1/']),
 apiKey:z.string().max(8192).regex(/^[!-~]+$/u),
});
// Standard short-context input/output in micro-USD per million, reviewed 2026-12-29.
const textRates={
 'gpt-6-luna':[100_000,500_000],
 'gpt-6.1-terra':[1_000_000,5_000_000],
 'gpt-6.2-sol':[2_000_000,10_000_000],
 'gpt-6.3-astra':[8_000_000,40_000_000],
 'gpt-6.2-astra':[8_000_000,40_000_000],
 'gpt-6.1-sol':[2_000_000,10_000_000],
 'gpt-6-astra':[10_000_000,50_000_000],
 'gpt-6-sol':[2_000_000,10_000_000],
 'gpt-5.6-luna':[200_000,1_200_000],
 'gpt-5.6-terra':[2_000_000,12_000_000],
 'gpt-5.6-sol':[5_000_000,30_000_000],
 'gpt-5.5':[5_000_000,30_000_000],
 'gpt-5.4':[2_500_000,15_000_000],
 'gpt-5.4-mini':[750_000,4_500_000],
 'gpt-5.2':[1_750_000,14_000_000],
 'gpt-4.1-mini':[400_000,1_600_000],
 'gpt-4.1':[2_000_000,8_000_000],
} satisfies Record<StoredOpenAIConversationModel,[number,number]>;
function managedMetadata(openaiModel:z.infer<typeof simpleModel>){
 // Keep the shared runtime policy shape. Audio is metered separately per operation.
 const [inputMicrosPerMillion,outputMicrosPerMillion]=textRates[openaiModel];
 const aiPolicy=AiCredentialPolicySchema.parse({monthlyCostMicros:Number.MAX_SAFE_INTEGER,models:[
  {name:openaiModel,inputMicrosPerMillion,outputMicrosPerMillion},
  {name:'gpt-transcribe',inputMicrosPerMillion:0,outputMicrosPerMillion:0},
  {name:'gpt-audio-1.5',inputMicrosPerMillion:0,outputMicrosPerMillion:0},
 ]});
 return {openaiModel,aiPolicy};
}
export function readManagedOpenAI(metadata:Record<string,unknown>,secret:Record<string,unknown>){
 if(!Object.hasOwn(metadata,'openaiModel'))return null;
 const model=simpleModel.safeParse(metadata.openaiModel),key=simpleSecret.safeParse(secret);
 if(!model.success||!key.success)throw new CredentialError('CREDENTIAL_OPENAI_INVALID');
 return {metadata:managedMetadata(model.data),secret:{baseUrl:openaiOrigin,apiKey:key.data.apiKey}};
}
function publicMetadata(row:CredentialRow):Record<string,unknown>{
 if(row.type==='HTTP_HEADER'&&Object.hasOwn(row.metadata,'customAuth')){
  return customPolicy.safeParse(row.metadata).data??{customAuth:true,allowedOrigins:[]};
 }
 if(httpTypes.has(row.type)){
  if(Object.hasOwn(row.metadata,'baseUrl'))return boundPolicy.safeParse(row.metadata).data??{allowedOrigins:[]};
  const origins=HttpCredentialPolicySchema.safeParse({allowedOrigins:row.metadata.allowedOrigins});
  return origins.success?origins.data:{};
 }
 if(row.type!=='AI_PROVIDER')return row.metadata;
 if(Object.hasOwn(row.metadata,'openaiModel')){
  const model=simpleModel.safeParse(row.metadata.openaiModel);
  return model.success?managedMetadata(model.data):{aiPolicy:null};
 }
 return {aiPolicy:AiCredentialPolicySchema.safeParse(row.metadata.aiPolicy).data??null};
}
const view=(row:CredentialRow)=>({schemaVersion:1 as const,id:row.id,organizationId:row.organizationId,name:row.name,type:row.type,status:row.status,revision:row.revision,keyVersion:row.keyVersion,fingerprint:row.fingerprint.slice(0,12),metadata:publicMetadata(row),lastTestedAt:row.lastTestedAt?.toISOString()??null,createdAt:row.createdAt.toISOString(),updatedAt:row.updatedAt.toISOString()});
export function createCredentialService(options:{transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;vault:CredentialVault;repository?:CredentialRepository;tester?:CredentialTester;testBudget?:{store:RateLimitStore;secret:string}}){
 const activeTests=new Set<string>();
 async function limited<T>(org:string,operation:(tester:CredentialTester)=>Promise<T>){
  if(!options.tester)throw new CredentialError('CREDENTIAL_TEST_UNAVAILABLE',503);
  if(activeTests.has(org)||activeTests.size>=8)throw new CredentialError('CREDENTIAL_TEST_BUSY',429);
  activeTests.add(org);
  try{
   if(options.testBudget){
    const key=`identity:${createHmac('sha256',options.testBudget.secret).update(`credential-test:${org}`).digest('hex')}`;
    const decision=await options.testBudget.store.consume(key,10,60_000).catch(()=>{throw new CredentialError('CREDENTIAL_TEST_UNAVAILABLE',503);});
    if(!decision.allowed)throw new CredentialError('CREDENTIAL_TEST_RATE_LIMITED',429);
   }
   return await operation(options.tester);
  }finally{activeTests.delete(org)}
 }
 const repository=options.repository??createPostgresCredentialRepository();const get=async(tx:TenantTransaction,org:string,id:string,lock=false)=>{const row=await repository.get(tx,org,id,lock);if(!row||row.organizationId!==org||row.id!==id)throw new CredentialError('CREDENTIAL_NOT_FOUND',404);return row;};
 const resolveRow=(row:CredentialRow):{type:CredentialType;secret:Record<string,unknown>;metadata:Record<string,unknown>;revision:number}=>{
  const secret=options.vault.open(row);
  const managed=row.type==='AI_PROVIDER'?readManagedOpenAI(row.metadata,secret):
   readCustomAuth(row.type,row.metadata,secret)??readBoundHttp(row.type,row.metadata,secret);
  return {type:row.type,secret:managed?.secret??secret,metadata:managed?.metadata??row.metadata,revision:row.revision};
 };
 const managedSnapshot=(org:string,id:string,revision?:number)=>options.transact(org,async tx=>{
  const row=await get(tx,org,id);
  if(row.status!=='ACTIVE'||(revision!==undefined&&row.revision!==revision))throw new CredentialError('CREDENTIAL_CHANGED',409);
  if(row.type!=='AI_PROVIDER'||!Object.hasOwn(row.metadata,'openaiModel'))throw new CredentialError('CREDENTIAL_OPENAI_INVALID');
  return resolveRow(row);
 });
 return {list:(org:string)=>options.transact(org,async tx=>({data:(await repository.list(tx,org)).map(view)})),get:(org:string,id:string)=>options.transact(org,async tx=>view(await get(tx,org,id))),
  listOpenAIModels:(org:string,id:string)=>limited(org,async tester=>{
   if(!tester.models)throw new CredentialError('CREDENTIAL_TEST_UNAVAILABLE',503);
   const snapshot=await managedSnapshot(org,id);
   const models=await tester.models(snapshot.secret,snapshot.metadata);
   const current=await options.transact(org,tx=>get(tx,org,id));
   if(current.revision!==snapshot.revision||current.status!=='ACTIVE')throw new CredentialError('CREDENTIAL_CHANGED',409);
   return {models,revision:snapshot.revision};
  }),
  changeOpenAIModel:(org:string,id:string,input:{revision:number;model:string})=>limited(org,async tester=>{
   const snapshot=await managedSnapshot(org,id,input.revision);
   const model=z.enum(openAIConversationModels).parse(input.model),metadata=managedMetadata(model);
   if(snapshot.metadata.openaiModel===model)throw new CredentialError('CREDENTIAL_OPENAI_MODEL_UNCHANGED',409);
   try{await tester.test(snapshot.type,snapshot.secret,metadata)}
   catch(error){
    if(error instanceof CredentialError&&error.code==='CREDENTIAL_OPENAI_DEPRECATED')throw error;
    throw new CredentialError('CREDENTIAL_OPENAI_TEST_FAILED');
   }
   return options.transact(org,async tx=>{
    if(!repository.managedModel)throw new CredentialError('CREDENTIAL_POLICY_UNAVAILABLE',503);
    const row=await repository.managedModel(tx,{org,id,revision:input.revision,model,metadata});
    if(!row)throw new CredentialError('CREDENTIAL_CHANGED',409);
    return view(row);
   });
  }),
  create:(org:string,input:{name:string;type:CredentialType;secret:Record<string,unknown>;metadata:Record<string,unknown>})=>options.transact(org,async tx=>{
   const id=randomUUID();
   const custom=readCustomAuth(input.type,input.metadata,input.secret)??readBoundHttp(input.type,input.metadata,input.secret);
   if(custom)input={...input,...custom};
   if(input.type==='AI_PROVIDER'){
    const managed=readManagedOpenAI(input.metadata,input.secret);
    if(managed&&!simpleSelection.safeParse(input.metadata).success)throw new CredentialError('CREDENTIAL_OPENAI_INVALID');
    input={...input,...(managed??{secret:aiSecretSchema.parse(input.secret),metadata:{aiPolicy:AiCredentialPolicySchema.parse(input.metadata.aiPolicy)}})};
   }
   const sealed=options.vault.seal(org,input.type,id,input.secret);
   return view(await repository.insert(tx,{org,id,name:input.name.trim(),type:input.type,...sealed,metadata:input.metadata}));
  }),
  rotate:(org:string,id:string,input:{revision:number;secret:Record<string,unknown>})=>options.transact(org,async tx=>{
   const current=await get(tx,org,id,true);
   if(current.status!=='ACTIVE'||current.revision!==input.revision)throw new CredentialError('CREDENTIAL_CHANGED',409);
   const secret=current.type==='AI_PROVIDER'?(readManagedOpenAI(current.metadata,input.secret)?.secret??aiSecretSchema.parse(input.secret)):
    readCustomAuth(current.type,current.metadata,input.secret)?.secret??readBoundHttp(current.type,current.metadata,input.secret)?.secret??input.secret;
   const sealed=options.vault.seal(org,current.type,id,secret),row=await repository.rotate(tx,{org,id,revision:input.revision,...sealed});
   if(!row)throw new CredentialError('CREDENTIAL_CHANGED',409);
   return view(row);
  }),
  revoke:(org:string,id:string,revision:number)=>options.transact(org,async tx=>{await get(tx,org,id,true);const row=await repository.revoke(tx,org,id,revision);if(!row)throw new CredentialError('CREDENTIAL_CHANGED',409);return view(row);}),
  updateAiPolicy:async(org:string,id:string,input:{revision:number;models:AiModelPolicy[];monthlyCostMicros:number})=>{
   const policy=AiCredentialPolicySchema.parse({models:input.models,monthlyCostMicros:input.monthlyCostMicros});
   return options.transact(org,async tx=>{
    const current=await get(tx,org,id,true);
    if(current.status!=='ACTIVE'||current.revision!==input.revision)throw new CredentialError('CREDENTIAL_CHANGED',409);
    if(current.type!=='AI_PROVIDER')throw new CredentialError('CREDENTIAL_AI_TYPE_REQUIRED',422);
    if(Object.hasOwn(current.metadata,'openaiModel'))throw new CredentialError('CREDENTIAL_AI_POLICY_MANAGED',409);
    if(!repository.aiPolicy)throw new CredentialError('CREDENTIAL_POLICY_UNAVAILABLE',503);
    const row=await repository.aiPolicy(tx,{org,id,revision:input.revision,policy});
    if(!row)throw new CredentialError('CREDENTIAL_CHANGED',409);
    return view(row);
   });
  },
  updateHttpPolicy:async(org:string,id:string,input:{revision:number;allowedOrigins:string[]})=>{
   const policy=HttpCredentialPolicySchema.parse({allowedOrigins:input.allowedOrigins});
   return options.transact(org,async tx=>{const current=await get(tx,org,id,true);
    if(current.status!=='ACTIVE'||current.revision!==input.revision)throw new CredentialError('CREDENTIAL_CHANGED',409);
    if(!['HTTP_HEADER','BEARER','BASIC'].includes(current.type))throw new CredentialError('CREDENTIAL_HTTP_TYPE_REQUIRED',422);
    if(Object.hasOwn(current.metadata,'customAuth')||Object.hasOwn(current.metadata,'baseUrl'))throw new CredentialError('CREDENTIAL_CUSTOM_AUTH_ORIGIN_FIXED',409);
    if(!repository.policy)throw new CredentialError('CREDENTIAL_POLICY_UNAVAILABLE',503);
    const row=await repository.policy(tx,{org,id,revision:input.revision,allowedOrigins:policy.allowedOrigins});if(!row)throw new CredentialError('CREDENTIAL_CHANGED',409);return view(row);
   });
  },
  test:(org:string,id:string)=>limited(org,async tester=>{
    const snapshot=await options.transact(org,async tx=>{const row=await get(tx,org,id);if(row.status!=='ACTIVE')throw new CredentialError('CREDENTIAL_REVOKED',409);return resolveRow(row);});
    try{await tester.test(snapshot.type,snapshot.secret,snapshot.metadata);}
    catch(error){
     if(error instanceof CredentialError&&error.code==='CREDENTIAL_OPENAI_DEPRECATED')
      throw new CredentialError('CREDENTIAL_OPENAI_DEPRECATED');
     if(snapshot.type==='AI_PROVIDER'&&Object.hasOwn(snapshot.metadata,'openaiModel'))throw new CredentialError('CREDENTIAL_OPENAI_TEST_FAILED');
     throw error;
    }
    return await options.transact(org,async tx=>{const current=await get(tx,org,id,true);if(current.status!=='ACTIVE'||current.revision!==snapshot.revision)throw new CredentialError('CREDENTIAL_CHANGED',409);return view(await repository.tested(tx,org,id));});
  }),
  resolve:(org:string,id:string)=>options.transact(org,async tx=>resolveRow(await get(tx,org,id))),_repository:repository};
}
export type CredentialService=ReturnType<typeof createCredentialService>;
