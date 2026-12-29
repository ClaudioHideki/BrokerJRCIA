import {isOpenAIConversationModel,openAIConversationModels} from '@jrc/contracts';
import {CredentialError,readCustomAuth,readManagedOpenAI,type CredentialTester} from './credentials.js';
import {createAutomationSafeHttp} from './safe-http.js';
import {executeReadOnlySql} from './sql.js';
const text=(value:unknown)=>typeof value==='string'?value:'';
export function createCredentialTester():CredentialTester{const request=createAutomationSafeHttp({});return {
 async models(secret,metadata){
  const managed=readManagedOpenAI(metadata,secret);
  if(!managed)throw new CredentialError('CREDENTIAL_OPENAI_INVALID');
  const {baseUrl,apiKey}=managed.secret;
  try{
   const r=await request({method:'GET',url:baseUrl+'/v1/models',allowedOrigins:[baseUrl],
    headers:{authorization:'Bearer '+apiKey},timeoutMs:7500,maxResponseBytes:512*1024,redirectLimit:0,retryAttempts:0});
   if(r.status===200&&r.outcome==='success'){
    const listing=JSON.parse(r.body);
    if(Array.isArray(listing?.data)&&!listing.error){
     const available=new Set(listing.data.filter((item:unknown)=>item&&typeof item==='object'&&
      'id' in item&&(!('shutdown_date' in item)||item.shutdown_date===null)).map((item:{id:unknown})=>item.id));
     return openAIConversationModels.filter(m=>available.has(m));
    }
   }
  }catch{/* Do not forward untrusted provider text. */}
  throw new CredentialError('CREDENTIAL_OPENAI_TEST_FAILED');
 },
 async test(type,secret,metadata){
 if(type==='POSTGRES'||type==='MYSQL'){const connectionString=text(secret.connectionString);if(!connectionString)throw new Error('CREDENTIAL_CONNECTION_STRING_REQUIRED');await executeReadOnlySql({type,connectionString,query:'SELECT 1 AS healthy',parameters:[],timeoutMs:5000,maxRows:1});return;}
 if(type==='AI_PROVIDER'){
  const managed=readManagedOpenAI(metadata,secret);
  if(managed){
   const {baseUrl,apiKey}=managed.secret,{openaiModel}=managed.metadata;
   try{
    const response=await request({
     method:'GET',url:baseUrl+'/v1/models/'+openaiModel,allowedOrigins:[baseUrl],headers:{authorization:'Bearer '+apiKey},
     timeoutMs:5000,maxResponseBytes:256*1024,redirectLimit:0,retryAttempts:0,
    });
    if(response.status===200&&response.outcome==='success'){
     const result:unknown=JSON.parse(response.body);
     if(result&&typeof result==='object'&&'id' in result&&result.id===openaiModel&&!('error' in result)&&(!('object' in result)||result.object==='model')){
      // Older responses omit shutdown_date. Only the reviewed catalog is eligible in that case.
      if(!isOpenAIConversationModel(openaiModel)||('shutdown_date' in result&&result.shutdown_date!==null))
       throw new CredentialError('CREDENTIAL_OPENAI_DEPRECATED');
      return;
     }
    }
   }catch(error){
    if(error instanceof CredentialError&&error.code==='CREDENTIAL_OPENAI_DEPRECATED')throw error;
    // Provider and transport diagnostics may contain secrets. Return only the stable error below.
   }
   throw new CredentialError('CREDENTIAL_OPENAI_TEST_FAILED');
  }
  const baseUrl=text(secret.baseUrl),apiKey=text(secret.apiKey);if(!baseUrl||!apiKey)throw new Error('CREDENTIAL_AI_PROVIDER_INVALID');const origin=new URL(baseUrl).origin,response=await request({method:'GET',url:new URL('/v1/models',baseUrl).href,allowedOrigins:[origin],headers:{authorization:`Bearer ${apiKey}`},timeoutMs:5000,maxResponseBytes:256*1024});if(response.outcome!=='success')throw new Error('CREDENTIAL_AI_PROVIDER_REJECTED');return;
 }
 if(type==='BEARER'&&!text(secret.token))throw new Error('CREDENTIAL_BEARER_TOKEN_REQUIRED');
 if(type==='BASIC'&&(!text(secret.username)||!text(secret.password)))throw new Error('CREDENTIAL_BASIC_REQUIRED');
 if(type==='HTTP_HEADER'&&!readCustomAuth(type,metadata,secret)&&(!text(secret.name)||!text(secret.value)))throw new Error('CREDENTIAL_HEADER_REQUIRED');
 if(type==='GENERIC_JSON'&&!Object.keys(secret).length)throw new Error('CREDENTIAL_SECRET_REQUIRED');
 }};}
