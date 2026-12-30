import {redisCoreGrants} from '../modules/jade-identity/core-directory.js';
import {createRuntimeRedisClient} from '../modules/auth/rate-limit/redis-store.js';
import {readJadeConfig} from '../modules/automations/jade-native-runtime.js';
import {createJadeBridge,jadeDocumentsFor} from '../modules/automations/jade-native-bridge.js';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {Pool} from 'pg';
import {loadDatabasePoolBudget} from '../db/pool-budget.js';
import {z} from 'zod';
import {withOrganizationTransaction} from '../db/tenant-transaction.js';
import {createOutboxDispatcher} from '../modules/automations/service.js';
import {createAutomationAiEffectDispatcher} from '../modules/automations/ai-effect.js';
import {createAiBudgetService} from '../modules/automations/ai-budget.js';
import {createAutomationHttpEffectDispatcher} from '../modules/automations/http-effect.js';
import {createAgentAuthorityCheck,createN8nAgentGuard} from '../modules/automations/n8n-agent-guard.js';
import {automationCodeInput,renderAutomationIoPayload} from '../modules/automations/io-payload.js';
import {createPostgresAutomationRepository,type OutboxRow} from '../modules/automations/repository.js';
import {createCredentialService,createCredentialVault} from '../modules/automation-integrations/credentials.js';
import {createAutomationSafeHttp} from '../modules/automation-integrations/safe-http.js';
import {executeReadOnlySql} from '../modules/automation-integrations/sql.js';
import {createAiExecutor,createOpenAiCompatibleAdapter,type AiOperation} from '../modules/automation-integrations/ai.js';
import {workerInstanceId} from '../modules/observability/service.js';
import { createWorkerHeartbeat } from './worker-heartbeat.js';
import {scanOperationalOrganizations} from './automation-worker.js';
import {automationRuntimeEnabled,recordAutomationHeartbeat} from '../modules/automations/availability.js';

const ioKinds=['IO_HTTP','IO_SQL','IO_CODE','IO_AI'] as const;
const object=(value:unknown)=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const text=(value:unknown)=>typeof value==='string'?value:'';
export function loadAutomationIoWorkerConfig(environment:NodeJS.ProcessEnv){const databaseUrl=z.string().url().parse(environment.DATABASE_URL);if(new URL(databaseUrl).username!=='jrc_app')throw new Error('AUTOMATION_IO_WORKER_REQUIRES_APP_ROLE');return {databaseUrl,keyring:z.string().min(10).parse(environment.CREDENTIAL_VAULT_KEYS_JSON),sandboxUrl:z.string().url().parse(environment.AUTOMATION_SANDBOX_URL??'http://automation-sandbox:8080'),sandboxToken:z.string().min(32).parse(environment.AUTOMATION_SANDBOX_TOKEN),intervalMs:z.coerce.number().int().min(100).max(60000).default(1000).parse(environment.AUTOMATION_IO_WORKER_INTERVAL_MS)};}
export async function runAutomationIoWorker(environment:NodeJS.ProcessEnv=process.env,watch=false){const config=loadAutomationIoWorkerConfig(environment),pool=new Pool({connectionString:config.databaseUrl,...loadDatabasePoolBudget(environment,'AUTOMATION_IO_WORKER'),statement_timeout:35000});
 const instanceId=workerInstanceId();
 const enabled=automationRuntimeEnabled(environment),repository=createPostgresAutomationRepository(),transact=<T>(org:string,work:Parameters<typeof withOrganizationTransaction<T>>[2])=>withOrganizationTransaction(pool,org,work),credentials=createCredentialService({transact,vault:createCredentialVault(config.keyring)}),safeHttp=createAutomationSafeHttp({});
 const audit=async(item:OutboxRow,outcome:string,started:number,credentialId?:string,detail:Record<string,unknown>={})=>transact(item.organizationId,tx=>tx.query(`insert into automation_io_audit(organization_id,execution_id,node_id,kind,credential_id,outcome,duration_ms,detail) values($1,$2,$3,$4,$5,$6,$7,$8)`,[item.organizationId,item.executionId,item.nodeId,item.kind,credentialId??null,outcome,Date.now()-started,JSON.stringify(detail)]).then(()=>undefined));
 const ai=createAiExecutor({resolveProvider:async(org,id)=>{const resolved=await credentials.resolve(org,id),secret=resolved.secret,baseUrl=text(secret.baseUrl),apiKey=text(secret.apiKey),provider=text(secret.provider)||'openai-compatible';if(resolved.type!=='AI_PROVIDER'||!baseUrl||!apiKey)throw new Error('AUTOMATION_AI_CREDENTIAL_INVALID');return createOpenAiCompatibleAdapter({baseUrl,apiKey,provider,request:safeHttp});},audit:async event=>transact(event.organizationId,tx=>tx.query(`insert into automation_io_audit(organization_id,execution_id,node_id,kind,outcome,duration_ms,detail) values($1,$2,$3,'IO_AI',$4,$5,$6)`,[event.organizationId,event.executionId??null,event.nodeId,event.outcome,event.durationMs,JSON.stringify({provider:event.provider,model:event.model,usage:event.usage})]).then(()=>undefined))});
 const budget=createAiBudgetService({transact,resolveCredential:async(tx,org,id)=>{const row=await credentials._repository.get(tx,org,id,true);if(!row)throw Error('AUTOMATION_AI_CREDENTIAL_UNAVAILABLE');return {...row,secret:createCredentialVault(config.keyring).open(row)};}});
 const boundedAi=createAutomationAiEffectDispatcher({...budget,request:safeHttp,audit:async(item,detail)=>audit(item,detail.outcome,Date.now()-detail.durationMs,text(item.payload.credentialId),{model:detail.model,...(detail.usage?{usage:detail.usage}:{}),priceBasis:'TENANT_CONFIGURED_ESTIMATE'})});
 // A missing document store must block billing without preventing other tenants from running.
 const policy=readJadeConfig(environment);
 const documentsClient=policy?.profiles.driver==='CORE_V1'&&environment.REDIS_URL&&(environment.JADE_DOCUMENT_KEY||environment.JADE_CORE_GRANT_KEY)?
   createRuntimeRedisClient({url:environment.REDIS_URL,connectTimeoutMs:1500,reconnectMaxAttempts:1,reconnectDelayMs:250}):null;
 const documents=documentsClient&&jadeDocumentsFor(environment,documentsClient);
 if(documentsClient){
   documentsClient.on('error',()=>{});
   await documentsClient.connect().catch(()=>undefined);
 }
 const jade=createJadeBridge(environment,{transact,resolveCredential:credentials.resolve,request:safeHttp,
   ...(documentsClient?{readGrants:redisCoreGrants(documentsClient)}:{}),
   ...(documentsClient?.isReady&&documents?{saveDocument:documents.saveDocument}:{})});
 let nextJadeExpiry=0;
 const agentGuard=createN8nAgentGuard(environment.FLOW_N8N_AGENT_LAB_JSON,createAgentAuthorityCheck(transact));
 const http=createAutomationHttpEffectDispatcher({request:safeHttp,resolveCredential:credentials.resolve,audit,agentGuard});
 const outbox=createOutboxDispatcher({transact,repository,enabled},{dispatch:async item=>{if(item.kind==='IO_HTTP'&&item.payload.jadeConfigVersion!==undefined){
    if(!jade)return {kind:'UNKNOWN',error:'JADE_NOT_CONFIGURED'};
    try{return await jade.dispatch(item);}catch{return {kind:'UNKNOWN',error:'JADE_DISPATCH_UNCERTAIN'};}
   }
   if(item.kind==='IO_HTTP')return http.dispatch(item);if(item.kind==='IO_AI'&&item.payload.aiConfigVersion!==undefined)return boundedAi.dispatch(item);const started=Date.now();let credentialId:string|undefined;try{const payload=renderAutomationIoPayload(item.payload);credentialId=text(payload.credentialId)||undefined;
   let output:unknown,outcome='success';
   if(item.kind==='IO_SQL'){if(!credentialId)throw new Error('AUTOMATION_CREDENTIAL_REQUIRED');const resolved=await credentials.resolve(item.organizationId,credentialId),connectionString=text(resolved.secret.connectionString);output=await executeReadOnlySql({type:resolved.type as 'POSTGRES'|'MYSQL',connectionString,query:text(payload.query),parameters:Array.isArray(payload.parameters)?payload.parameters:[],timeoutMs:Number(payload.timeoutMs??5000),maxRows:Number(payload.maxRows??100)});}
   else if(item.kind==='IO_CODE'){const response=await fetch(config.sandboxUrl,{method:'POST',headers:{authorization:`Bearer ${config.sandboxToken}`,'content-type':'application/json'},body:JSON.stringify({code:text(payload.code),input:automationCodeInput(payload)}),signal:AbortSignal.timeout(4000)}),result=await response.json() as {ok?:boolean;value?:unknown;error?:string};if(!response.ok||!result.ok)throw new Error(result.error??'AUTOMATION_SANDBOX_FAILED');output=result.value;}
   else {if(!credentialId)throw new Error('AUTOMATION_CREDENTIAL_REQUIRED');const operation=text(payload.nodeType).replace('ai-','') as AiOperation,result=await ai({organizationId:item.organizationId,executionId:item.executionId,nodeId:item.nodeId,credentialId,operation,model:text(payload.model),content:text(payload.content),schema:object(payload.schema),requestedTools:Array.isArray(payload.tools)?payload.tools.map(String):[],allowedTools:Array.isArray(payload.allowedTools)?payload.allowedTools.map(String):[]});output=result.output;}
   if(item.kind!=='IO_AI')await audit(item,outcome,started,credentialId,{status:'completed'});return {kind:'SENT' as const,remoteReference:`io:${item.id}`,resumePayload:{outcome,output}};
  }catch(error){const code=error instanceof Error?error.message.slice(0,120):'AUTOMATION_IO_FAILED',outcome=code.includes('TIMEOUT')||code.includes('aborted')?'timeout':'error';if(item.kind!=='IO_AI')await audit(item,outcome,started,credentialId,{error:code});return {kind:'FAILED' as const,error:code,resumePayload:{outcome,output:{error:code}}};}}},[...ioKinds]);
 const heartbeat = createWorkerHeartbeat((org, active) =>
   transact(org, tx => recordAutomationHeartbeat(tx, org, 'AUTOMATION_IO_WORKER', instanceId, active)),
 );
 const abort=new AbortController(),stop=()=>abort.abort();process.once('SIGINT',stop);process.once('SIGTERM',stop);try{do{await scanOperationalOrganizations(async(cursor,batchSize)=>(await pool.query<{organization_id:string}>('select * from operational_worker_organizations($1,$2)',[cursor,batchSize])).rows.map(row=>row.organization_id),async org=>{
   await heartbeat(org, enabled);
   await outbox.runOnce(org);
   if(enabled&&jade&&org===jade.organizationId&&Date.now()>=nextJadeExpiry){nextJadeExpiry=Date.now()+15000;await jade.expire();}},abort.signal,(_error,org)=>process.stderr.write(JSON.stringify({event:'AUTOMATION_IO_WORKER_ORGANIZATION_FAILED',organizationId:org})+'\n'));if(watch&&!abort.signal.aborted)await wait(config.intervalMs,undefined,{signal:abort.signal}).catch(()=>undefined);}while(watch&&!abort.signal.aborted);}finally{process.off('SIGINT',stop);process.off('SIGTERM',stop);if(documentsClient?.isOpen)documentsClient.destroy();await pool.end();}}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)runAutomationIoWorker(process.env,process.argv.includes('--watch')).catch(()=>{process.stderr.write('AUTOMATION_IO_WORKER_FAILED\n');process.exitCode=1;});
