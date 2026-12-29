import {assertJadeScope} from './jade-native-runtime.js';
import { createHash, randomUUID } from 'node:crypto';
import { LigoOriginSchema, type LigoOrigin, AUTOMATION_ORIGIN, AutomationGraphV1Schema, AutomationHandoffConfigSchema, AutomationSubflowCatalogPageSchema, nodeDiagnosticsToStrings, publishedDependencyPolicy, type AutomationGraphV1, type ActionResourceWrite } from '@jrc/contracts';
import { z } from 'zod';
import type { OrganizationTransaction, TenantTransaction } from '../../db/tenant-transaction.js';
import { executeAutomation, validateAutomationGraph } from './engine.js';
import { simulateConversation, type SimulationInput } from './simulation.js';
import { createPostgresAutomationRepository, type AutomationRepository, type DefinitionPageCursor, type DefinitionRow, type ExecutionRow, type OutboxKind, type OutboxRow, type VersionRow } from './repository.js';
import type { AutomationSummary, PublishedAutomation, RuntimeState } from './types.js';
import { createPostgresMessagingRepository, type MessagingRepository } from '../messaging/repository.js';
import { claimIdempotency, completeIdempotencyRecord, hashIdempotencyRequest } from '../instances/idempotency.js';
import { automationAvailability, readAutomationAccess } from './availability.js';
import { lockOwnershipMutations,readOwnerRevision,transitionChannelOwner } from '../attendance/transition.js';
import {settleResolvedPhysicalCycles} from '../attendance/resolved-cycle.js';
import { lockAttendanceChannel } from '../attendance/repository.js';
import type { HandoffReadiness, PreparedHandoffReadiness } from '../attendance/handoff-readiness.js';
import { readAttendanceDiagnostic } from '../attendance/diagnostics.js';
import { unknownOutboxDiagnostic } from './outbox-diagnostics.js';
import {AutomationError} from './errors.js';
import {readCanonicalInputMedia,readCanonicalCentralInputMedia} from './media-capture.js';
import {markJadeReplies} from './jade-voice.js';
import type {JadeVoiceRuntime} from './jade-voice-runtime.js';
import {prepareSubflowSnapshot,type SubflowSnapshot} from './subflow-dependencies.js';
import {assertAiPolicies,readAiCredentialCatalog} from './ai-policy.js';
import {assertHttpQueryPolicies,readHttpCredentialCatalog} from './http-query-policy.js';
import {assertAgentLabScope} from './n8n-agent-guard.js';
import {createConversationResourceService,assertConversationResourcePolicies,type ConversationCatalogPort} from './conversation-resources.js';
import type {MediaStore} from '../messaging/media-store.js';
import type {AutomationExecutionQuery} from '@jrc/contracts';
import {prepareExecutionSearch,readExecutionPage} from './execution-inspection.js';
import {boxTemplateRoutes,type BoxDirectorySnapshot} from '@jrc/contracts';
import {createBoxRoutingService,type BoxRoutingService} from './box-routing-service.js';

export {AutomationError} from './errors.js';
export interface AutomationServiceOptions {transact<T>(org:string,work:OrganizationTransaction<T>):Promise<T>;repository?:AutomationRepository;messaging?:MessagingRepository;enabled?:boolean;runtimeReady?(org:string):Promise<boolean>;handoffReadiness?:HandoffReadiness;boxRouting?:BoxRoutingService|undefined;media?:Pick<MediaStore,'writeUpload'|'read'>;conversationCatalog?:ConversationCatalogPort;resourceAuthorization?:(tx:TenantTransaction,org:string,root:string,channel:string)=>Promise<void>}
export async function requireAutomationDraftAccess(tx:TenantTransaction,org:string){
 const access=await readAutomationAccess(tx,org);
 if(access?.status!=='ACTIVE')throw new AutomationError('ORGANIZATION_NOT_ACTIVE',403);
 if(!access.moduleEnabled)throw new AutomationError('AUTOMATION_MODULE_DISABLED',403);
}
const iso=(value:Date|string)=>value instanceof Date?value.toISOString():value;
const definition=(row:DefinitionRow):AutomationSummary=>({schemaVersion:1 as const,id:row.id,organizationId:row.organizationId,name:row.name,...(row.description?{description:row.description}:{}),lifecycleStatus:row.lifecycleStatus,
  draft:{revision:row.draftRevision,graph:row.draftGraph},activeVersion:row.activeVersion,updatedAt:iso(row.updatedAt)});
const version=(row:VersionRow)=>({schemaVersion:1 as const,automationId:row.automationId,organizationId:row.organizationId,version:row.version,
  graph:row.graph,checksum:row.checksum,publishedAt:iso(row.publishedAt)});
const execution=(row:ExecutionRow)=>({schemaVersion:1 as const,id:row.id,organizationId:row.organizationId,automationId:row.automationId,version:row.version,
  bindingId:row.bindingId,channelId:row.channelId,status:row.status,currentNodeId:row.currentNodeId,correlationId:row.correlationId,
  startedAt:iso(row.startedAt),updatedAt:iso(row.updatedAt),completedAt:row.completedAt?iso(row.completedAt):null});
const redact=(value:unknown):unknown=>Array.isArray(value)?value.map(redact):value&&typeof value==='object'?Object.fromEntries(Object.entries(value as Record<string,unknown>).map(([key,child])=>[key,/(?:secret|token|password|authorization|credential)/i.test(key)?'[REDACTED]':redact(child)])):typeof value==='string'?value.slice(0,4096):value;
const stable=(value:unknown):unknown=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'
  ? Object.fromEntries(Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,child])=>[key,stable(child)])):value;
const canonical=(value:unknown):string=>JSON.stringify(stable(value));
const automationCursorSchema=z.strictObject({updatedAt:z.iso.datetime(),id:z.uuid()});
const readAutomationCursor=(value:string):DefinitionPageCursor=>{
  if(!/^[A-Za-z0-9_-]{1,256}$/.test(value))throw new AutomationError('AUTOMATION_CURSOR_INVALID',400);
  try{const cursor=automationCursorSchema.parse(JSON.parse(Buffer.from(value,'base64url').toString('utf8')));
    const parsed=new Date(cursor.updatedAt);
    if(!Number.isFinite(parsed.valueOf())||parsed.toISOString().slice(0,19)!==cursor.updatedAt.slice(0,19))throw new Error('invalid calendar date');
    return cursor;}
  catch{throw new AutomationError('AUTOMATION_CURSOR_INVALID',400);}
};
const writeAutomationCursor=(row:{cursorUpdatedAt:string;id:string})=>Buffer.from(JSON.stringify({updatedAt:row.cursorUpdatedAt,id:row.id})).toString('base64url');
const subflowCursorSchema=z.strictObject({automationId:z.uuid(),version:z.number().int().positive()});
const readSubflowCursor=(value:string)=>{
  if(!/^[A-Za-z0-9_-]{1,256}$/u.test(value))throw new AutomationError('AUTOMATION_SUBFLOW_CURSOR_INVALID',400);
  try{return subflowCursorSchema.parse(JSON.parse(Buffer.from(value,'base64url').toString('utf8')));}
  catch{throw new AutomationError('AUTOMATION_SUBFLOW_CURSOR_INVALID',400);}
};

import {previewGroupedDraft,type GroupedInput} from './grouped-flow.js';

// Write boundary only. Published versions and old drafts use the shared graph reader.
function httpAuthName(name:string){
  const key=name.trim().replace(/[-_\s]/gu,'');
  return /(?:^|\.|\[)(?:authorization(?:bemtevi)?|proxyauthorization|x?(?:apikey|authtoken|accesstoken)|refreshtoken|token|password|senha|clientsecret|secret|privatekey|connectionstring|cookie|setcookie)\]?$/iu.test(key);
}
function httpAuthLiteral(value:unknown){
  if(typeof value!=='string')return false;
  const text=value.trim();
  if(/^Bearer\s+[a-z0-9._~+/-]+=*$/iu.test(text))return true;
  const basic=/^Basic\s+([a-z0-9+/]+={0,2})$/iu.exec(text);
  return !!basic&&Buffer.from(basic[1]!,'base64').includes(58); // username:password
}
function httpAuthUrl(value:unknown){
  if(typeof value!=='string')return false;
  // A partially typed endpoint is valid draft input. Inspect parameters even before the host is complete.
  if(/^(?:[a-z]+:)?\/\/[^/?#@]+@/iu.test(value.trim()))return true;
  const start=value.search(/[?#]/u);
  if(start<0)return false;
  const params=new URLSearchParams(value.slice(start+1).replace(/[?#]/gu,'&'));
  for(const [key,item] of params)if(httpAuthName(key)||httpAuthLiteral(item))return true;
  return false;
}
function httpAuthBody(value:unknown){
  if(typeof value!=='string')return false;
  // Inspect JSON string tokens, including duplicate keys and unfinished objects. Do not require a valid body yet.
  for(const match of value.matchAll(/"((?:[^"\\]|\\[\s\S])*)(?:"(\s*:)?|\\?$)/gu)){
    let text=match[1]!;
    if(text.includes('\\')){
      try{text=JSON.parse('"'+text+'"') as string;}catch{continue;}
    }
    if(match[2]?httpAuthName(text):httpAuthLiteral(text))return true;
  }
  return false;
}
function parseAutomationDraft(input:AutomationGraphV1){
  const graph=AutomationGraphV1Schema.parse(input);
  for(const {id,type,data} of graph.nodes){
    if(type!=='http'||(data.httpConfigVersion!==1&&data.httpConfigVersion!==2))continue;
    for(const field of ['url','queryParameters','headers','bodyJson'] as const){
      const value=data[field];
      const unsafe=field==='url'?httpAuthUrl(value):field==='bodyJson'?httpAuthBody(value):
        value&&typeof value==='object'&&Object.entries(value).some(([name,item])=>httpAuthName(name)||httpAuthLiteral(item));
      if(unsafe)throw new AutomationError('AUTOMATION_INVALID',422,[{nodeId:id,field:'data.'+field,
        code:'HTTP_INLINE_CREDENTIAL',message:'Remova os dados de acesso do bloco HTTP e configure a autenticação em Credenciais.'}]);
    }
  }
  return graph;
}

export function createAutomationService(options:AutomationServiceOptions){
  const repository=options.repository??createPostgresAutomationRepository(),messaging=options.messaging??createPostgresMessagingRepository(),enabled=options.enabled??true;
  const boxRouting=options.boxRouting?createBoxRoutingService({...options.boxRouting._options,transact:options.transact}):undefined;
  const resources=createConversationResourceService(options);
  const available=async(org:string)=>{if(!enabled)throw new AutomationError('AUTOMATION_RUNTIME_DISABLED',409);if(options.runtimeReady&&!await options.runtimeReady(org))throw new AutomationError('AUTOMATION_DEPENDENCY_UNAVAILABLE',503);};
  const getDefinition=async(tx:TenantTransaction,org:string,id:string,lock=false)=>{
    const row=await repository.getDefinition(tx,org,id,lock);if(!row)throw new AutomationError('AUTOMATION_NOT_FOUND',404);return row;};
  const resolveVersion=async(tx:TenantTransaction,org:string,id:string,number:number):Promise<PublishedAutomation>=>{
    const row=await repository.getVersion(tx,org,id,number);if(!row)throw new AutomationError('AUTOMATION_VERSION_NOT_FOUND',404);return {automationId:id,version:number,graph:row.graph,runtimeStateVersion:row.runtimeStateVersion??1};};
  const validateDependencies=async(tx:TenantTransaction,org:string,rootId:string,graph:AutomationGraphV1,verifyResources=true)=>{
    const snapshot=await prepareSubflowSnapshot(tx,org,{automationId:rootId,version:1,graph,runtimeStateVersion:2},repository,'NEW');await assertHttpQueryPolicies(tx,org,snapshot);await assertAiPolicies(tx,org,snapshot);
    if(verifyResources)for(const value of snapshot.versions)await assertConversationResourcePolicies(tx,org,value.automationId,[value.graph]);
    return snapshot;
  };
  // Remote checks run before the committing transaction. Published dependencies
  // are immutable; draft revision and local destination snapshots are checked again.
  const prepareHandoffs=async(org:string,graph:AutomationGraphV1,channelId?:string,dependencies?:SubflowSnapshot,routing?:{automationId:string;version:number;expectedRevision?:number;source?:'LATEST'|'ACTIVE'}):Promise<PreparedHandoffReadiness>=>{
    const checks:PreparedHandoffReadiness[]=[],seen=new Set<string>();
    if(boxTemplateRoutes(graph).length&&channelId){
      if(!boxRouting||!routing)throw new AutomationError('FLOW_BOX_PROFILE_REQUIRED',409);
      checks.push(await boxRouting.prepareBinding(org,routing.automationId,routing.version,channelId,routing.expectedRevision,routing.source));
    }
    const visit=async(current:AutomationGraphV1)=>{
      if(!AutomationGraphV1Schema.safeParse(current).success)throw new AutomationError('AUTOMATION_PUBLISHED_GRAPH_INVALID',409);
      if(current.nodes.some(node=>node.type==='handoff'&&node.data.handoffVersion!==3)){
        const missing=current.nodes.find(node=>node.type==='handoff'&&node.data.handoffVersion!==3&&!AutomationHandoffConfigSchema.safeParse(node.data).success);
        if(missing)throw new AutomationError('AUTOMATION_HANDOFF_DESTINATION_REQUIRED',422,[{nodeId:missing.id,field:'data.destination',code:'HANDOFF_DESTINATION_REQUIRED',message:`${missing.label}: selecione uma caixa e um time ou atendente antes de publicar.`}]);
        if(!options.handoffReadiness)throw new AutomationError('AUTOMATION_HANDOFF_UNAVAILABLE',409);
        try{checks.push(await options.handoffReadiness.prepare(org,current,channelId));}
        catch(error){
          const code=error instanceof Error&&/^[A-Z][A-Z0-9_]+$/.test(error.message)?error.message:'AUTOMATION_HANDOFF_READINESS_FAILED';
          throw new AutomationError(code,409,[{nodeId:null,field:'data.destination',code,message:`Transferência indisponível (${code}). Atualize o catálogo e confira caixa, credencial, time ou atendente e políticas da central.`}]);
        }
      }
      for(const node of current.nodes.filter(item=>item.type==='subflow')){
        const id=String(node.data.automationId),v=Number(node.data.version),key=`${id}:${v}`;
        if(seen.has(key))continue;seen.add(key);
        const child=dependencies?await dependencies.resolve(id,v):await options.transact(org,tx=>repository.getVersion(tx,org,id,v));
        if(!child)throw new AutomationError('AUTOMATION_SUBFLOW_VERSION_NOT_FOUND',422);
        await visit(child.graph);
      }
    };await visit(graph);
    return {async assertCurrent(tx){for(const check of checks)await check.assertCurrent(tx);},async activateProfile(tx){for(const check of checks)await check.activateProfile?.(tx);}};
  };
  const descriptionSchema=z.string().trim().max(150).optional();
  type DraftInput={description?:string|undefined;name:string;graph:AutomationGraphV1;ligo?:LigoOrigin|undefined};
  async function checkOfficialConnections(tx:TenantTransaction,org:string,graph:AutomationGraphV1){
    const ids=new Set(graph.nodes.filter(n=>n.type==='whatsapp-flow'&&n.data.connectionId).map(n=>String(n.data.connectionId).toLowerCase()));
    if(!ids.size)return;
    const rows=await tx.query<{id:string}>(`SELECT m.id FROM meta_connections m
      JOIN messaging_channels c ON c.organization_id=m.organization_id AND c.id=m.channel_id AND c.provider='META'
      WHERE m.organization_id=$1 AND m.id=ANY($2::uuid[]) AND m.status IN ('PENDING','READY') FOR SHARE OF m`,[org,[...ids]]);
    if(rows.rows.length!==ids.size)throw new AutomationError('AUTOMATION_META_CONNECTION_UNAVAILABLE',422);
  }
  async function createDraft(tx:TenantTransaction,org:string,input:DraftInput,idempotencyKey?:string){
      const graph=parseAutomationDraft(input.graph),name=input.name.trim();await checkOfficialConnections(tx,org,graph);if(!name)throw new AutomationError('AUTOMATION_NAME_INVALID',400);
      const description=descriptionSchema.parse(input.description);
      const claim=idempotencyKey?await claimIdempotency(tx,{organizationId:org,route:'POST /v1/automations',key:idempotencyKey,
        requestHash:hashIdempotencyRequest({name,graph,...(input.ligo?{ligo:input.ligo}:{}),...(description?{description}:{})}),expiresAt:new Date(Date.now()+7*24*60*60*1000)}):null;
      if(claim?.kind==='REPLAY'){
        const id=z.uuid().safeParse(claim.record.responseMetadata.definitionId);
        if(claim.record.status!=='COMPLETED'||!id.success)throw new AutomationError('AUTOMATION_CREATE_REPLAY_UNAVAILABLE',503);
        return definition(await getDefinition(tx,org,id.data));
      }
      // A draft is editable work in progress. Semantic validation gates publication and simulation.
      let existing:DefinitionRow|undefined;
      const origin=input.ligo && LigoOriginSchema.parse(input.ligo);
      const digest=origin?hashIdempotencyRequest(graph):null;
      if(origin){
        const starts=graph.nodes.filter(node=>node.type==='start');
        if(starts.length!==1||starts[0]?.id!==origin.group)throw new AutomationError('LIGO_GROUP_INVALID',400);
        const scope=[org,origin.bot,origin.group,origin.revision];
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(scope)]);
        const match=(await tx.query<{id:string;ligo_hash:string}>(`select id,ligo_hash from automation_definitions
          where organization_id=$1 and ligo_bot=$2 and ligo_group=$3 and ligo_revision=$4`,scope)).rows[0];
        if(match){
          if(match.ligo_hash!==digest)throw new AutomationError('LIGO_REVISION_CONFLICT',409);
          existing=await getDefinition(tx,org,match.id);
        }
      }
      const created=existing??await repository.insertDefinition(tx,{org,id:randomUUID(),name,graph,description});
      if(origin&&!existing)await tx.query(`update automation_definitions set ligo_bot=$3,ligo_group=$4,ligo_revision=$5,ligo_hash=$6
        where organization_id=$1 and id=$2`,[org,created.id,origin.bot,origin.group,origin.revision,digest]);
      if(claim?.kind==='CLAIMED')await completeIdempotencyRecord(tx,{organizationId:org,recordId:claim.recordId,status:'COMPLETED',responseMetadata:{definitionId:created.id}});
      return definition(created);
  }
  return {
    boxRoutingCatalog:async(org:string,id:string,channel:string,v:number,teamId?:number)=>{
      await options.transact(org,tx=>requireAutomationDraftAccess(tx,org));if(!boxRouting)throw new AutomationError('FLOW_BOX_INTEGRATION_REQUIRED',409);
      return boxRouting.get(org,id,v,channel,teamId);
    },
    saveBoxRouting:async(org:string,id:string,channel:string,input:{version:number;expectedRevision:number;config:import('@jrc/contracts').BoxRoutingConfig},actorId:string)=>{
      await options.transact(org,tx=>requireAutomationDraftAccess(tx,org));if(!boxRouting)throw new AutomationError('FLOW_BOX_INTEGRATION_REQUIRED',409);
      return boxRouting.save(org,id,channel,input,actorId);
    },
    resourceChannels:(org:string,id:string,input:{pageSize?:number;cursor?:string}={})=>resources.resourceChannels(org,id,input),
    actionCatalog:(org:string,id:string,channel:string,input:{pageSize?:number;cursor?:string}={})=>resources.actionCatalog(org,id,channel,input),
    saveActionResource:(org:string,id:string,channel:string,input:ActionResourceWrite)=>resources.saveResource(org,id,channel,input),
    uploadMedia:(org:string,id:string,channel:string,input:Parameters<typeof resources.uploadMedia>[3])=>resources.uploadMedia(org,id,channel,input),
    mediaCatalog:(org:string,id:string,channel:string)=>resources.mediaCatalog(org,id,channel),
    revokeMedia:(org:string,id:string,channel:string,assetId:string,revision:number)=>resources.revokeMedia(org,id,channel,assetId,revision),
    status:async(org:string,role='OWNER',authorPermission?:'EDIT'|'PUBLISH'|'READ')=>{const access=await options.transact(org,tx=>readAutomationAccess(tx,org));let ready=true;if(enabled&&options.runtimeReady)try{ready=await options.runtimeReady(org);}catch{ready=false;}return automationAvailability(access,enabled,role,ready,authorPermission);},
    aiCredentialCatalog:(org:string,id:string,input:{pageSize?:number;cursor?:string}={})=>options.transact(org,async tx=>{await requireAutomationDraftAccess(tx,org);const root=await getDefinition(tx,org,id);if(root.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);return readAiCredentialCatalog(tx,org,id,input);}),
    httpCredentialCatalog:(org:string,id:string,input:{pageSize?:number;cursor?:string;includeBaseUrl?:boolean}={})=>options.transact(org,async tx=>{
      await requireAutomationDraftAccess(tx,org);const root=await getDefinition(tx,org,id);if(root.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);return readHttpCredentialCatalog(tx,org,id,input);
    }),
    subflowCatalog:async(org:string,id:string,input:{pageSize?:number;cursor?:string}={})=>{
      const pageSize=input.pageSize??200;if(!Number.isInteger(pageSize)||pageSize<1||pageSize>200)throw new AutomationError('AUTOMATION_SUBFLOW_PAGE_SIZE_INVALID',400);
      const cursor=input.cursor?readSubflowCursor(input.cursor):undefined;
      return options.transact(org,async tx=>{
        await requireAutomationDraftAccess(tx,org);const root=await getDefinition(tx,org,id);if(root.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);
        const page=await repository.listSubflowVersions(tx,org,id,{pageSize,...(cursor?{cursor}:{})}),last=page.rows.at(-1);
        const result=AutomationSubflowCatalogPageSchema.safeParse({schemaVersion:1,scope:{organizationId:org,rootAutomationId:id},data:page.rows,
          nextCursor:page.hasMore&&last?Buffer.from(JSON.stringify({automationId:last.automationId,version:last.version})).toString('base64url'):null});
        if(!result.success||page.hasMore&&!last)throw new AutomationError('AUTOMATION_SUBFLOW_CATALOG_INVALID',503);
        return result.data;
      });
    },
    list:(org:string,input:{pageSize?:number;cursor?:string;q?:string;status?:'DRAFT'|'PUBLISHED'|'ARCHIVED'}={})=>{const pageSize=input.pageSize??200,cursor=input.cursor?readAutomationCursor(input.cursor):undefined;
      return options.transact(org,async tx=>{const page=await repository.listDefinitions(tx,org,{pageSize,...(cursor?{cursor}:{}),...(input.q?.trim()?{q:input.q.trim()}:{}),...(input.status?{status:input.status}:{})});return {data:page.rows.map(definition),nextCursor:page.hasMore?writeAutomationCursor(page.rows.at(-1)!):null};});},
    get:(org:string,id:string)=>options.transact(org,async tx=>definition(await getDefinition(tx,org,id))),
    create:(org:string,input:DraftInput,idempotencyKey?:string)=>options.transact(org,async tx=>{
      await requireAutomationDraftAccess(tx,org);
      return createDraft(tx,org,input,idempotencyKey);
    }),
    importLigo:(org:string,items:(DraftInput & {ligo:LigoOrigin})[])=>options.transact(org,async tx=>{
      await requireAutomationDraftAccess(tx,org);
      const root=items[0]?.ligo;
      const groups=new Map(items.map(item=>[item.ligo.group,item]));
      if(!root||root.bot!==root.group||groups.size!==items.length)throw new AutomationError('LIGO_GROUP_INVALID',400);
      const visited=new Set([root.bot]);
      for(const group of visited){
        const item=groups.get(group);
        if(!item||item.ligo.bot!==root.bot||item.ligo.revision!==root.revision)throw new AutomationError('LIGO_GROUP_INVALID',400);
        for(const node of item.graph.nodes)if(node.type==='unsupported'&&node.data.sourceType==='Group'){
          if(visited.has(node.id))throw new AutomationError('LIGO_GROUP_INVALID',400);
          visited.add(node.id);
        }
      }
      if(visited.size!==items.length)throw new AutomationError('LIGO_GROUP_INVALID',400);
      const data=[];
      for(const item of items){
        const {id,name}=await createDraft(tx,org,item);
        data.push({id,name,group:item.ligo.group});
      }
      return {data};
    }),
    ligoHistory:(org:string)=>options.transact(org,async tx=>{
      await requireAutomationDraftAccess(tx,org);
      return {data:(await tx.query<{id:string;name:string;bot:string;group:string;revision:string}>(`select id,name,ligo_bot as bot,ligo_group as "group",ligo_revision as revision
        from automation_definitions where organization_id=$1 and ligo_bot is not null and lifecycle_status<>'ARCHIVED'
        order by created_at desc,id limit 200`,[org])).rows};
    }),
    save:(org:string,id:string,input:{description?:string|undefined;name:string;graph:AutomationGraphV1;revision:number})=>{return options.transact(org,async tx=>{await requireAutomationDraftAccess(tx,org);
      const graph=parseAutomationDraft(input.graph);await checkOfficialConnections(tx,org,graph);
      const updated=await repository.updateDefinition(tx,{org,id,description:descriptionSchema.parse(input.description),name:input.name.trim(),graph,revision:input.revision});if(!updated)throw new AutomationError('AUTOMATION_CHANGED',409);return definition(updated);});},
    validate:(org:string,id:string)=>options.transact(org,async tx=>{const row=await getDefinition(tx,org,id);const diagnostics=validateAutomationGraph(row.draftGraph);if(!diagnostics.length)await validateDependencies(tx,org,id,row.draftGraph);return {valid:diagnostics.length===0,diagnostics,errors:nodeDiagnosticsToStrings(diagnostics)};}),
    previewGrouped:async(org:string,id:string,input:GroupedInput)=>{
      const rows=await options.transact(org,async tx=>{
        await requireAutomationDraftAccess(tx,org);
        const result=[];
        for(const diagram of input.diagrams)result.push(await getDefinition(tx,org,diagram.id));
        return result;
      });
      return previewGroupedDraft(org,id,input,rows);
    },
    simulate:(org:string,id:string,input:SimulationInput)=>options.transact(org,async tx=>{await requireAutomationDraftAccess(tx,org);const row=await getDefinition(tx,org,id);const errors=validateAutomationGraph(row.draftGraph).filter(issue=>!(issue.code==='RUNTIME_UNAVAILABLE'&&row.draftGraph.nodes.some(n=>n.id===issue.nodeId&&n.type==='whatsapp-flow')));
      if(errors.length)throw new AutomationError('AUTOMATION_INVALID',422,errors);
      await checkOfficialConnections(tx,org,row.draftGraph);
      const dependencies=await prepareSubflowSnapshot(tx,org,{automationId:id,version:row.activeVersion??1,graph:row.draftGraph,runtimeStateVersion:2},repository,'NEW');
      await assertHttpQueryPolicies(tx,org,dependencies);await assertAiPolicies(tx,org,dependencies);
      for(const value of dependencies.versions)await assertConversationResourcePolicies(tx,org,value.automationId,[value.graph]);
      try{return await simulateConversation(dependencies.root,input,dependencies.resolve);}catch(error){
        if(error instanceof Error&&error.message.startsWith('AUTOMATION_SIMULATION_'))throw new AutomationError(error.message,409);
        throw error;
      }}),
    publish:async(org:string,id:string,revision:number)=>{await available(org);
      const snapshot=await options.transact(org,async tx=>{await requireAutomationDraftAccess(tx,org);const row=await getDefinition(tx,org,id);if(row.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);if(row.draftRevision!==revision)throw new AutomationError('AUTOMATION_CHANGED',409);
        const errors=validateAutomationGraph(row.draftGraph);if(errors.length)throw new AutomationError('AUTOMATION_INVALID',422,errors);const dependencies=await validateDependencies(tx,org,id,row.draftGraph,false);return {row,dependencies};});
      await resources.refreshGraphs(org,snapshot.dependencies.versions.map(value=>value.graph));
      const readiness=await prepareHandoffs(org,snapshot.dependencies.root.graph,undefined,snapshot.dependencies);
      return options.transact(org,async tx=>{await lockOwnershipMutations(tx,org);await requireAutomationDraftAccess(tx,org);const row=await getDefinition(tx,org,id,true);if(row.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);if(row.draftRevision!==revision)throw new AutomationError('AUTOMATION_CHANGED',409);
      await readiness.assertCurrent(tx);
      const dependencies=await validateDependencies(tx,org,id,row.draftGraph),graph=dependencies.root.graph;
      assertAgentLabScope(org,dependencies,(row.activeVersion??0)+1);
      const next=(row.activeVersion??0)+1,checksum=createHash('sha256').update(canonical(graph)).digest('hex');const published=await repository.insertVersion(tx,{org,id,version:next,graph,checksum,runtimeStateVersion:2});
      await assertConversationResourcePolicies(tx,org,id,[graph],{automationId:id,version:next});
      await repository.activateVersion(tx,org,id,next);return version(published);});},
    setArchived:(org:string,id:string,archived:boolean,actorId?:string)=>{return options.transact(org,async tx=>{await lockOwnershipMutations(tx,org);await requireAutomationDraftAccess(tx,org);
      let row=await getDefinition(tx,org,id);
      if((row.lifecycleStatus==='ARCHIVED')===archived)return definition(row);
      if(archived){
        // Routing takes channel admission before bindings/executions. Lock all
        // referenced channels first, including historical executions, before
        // locking the definition and its dependent rows.
        const referenced=(await tx.query<{id:string}>(`select c.id from messaging_channels c where c.organization_id=$1 and
          ((c.bot_public_id=$2 and c.bot_origin_reference=$3)
           or exists(select 1 from automation_bindings b where b.organization_id=c.organization_id and b.channel_id=c.id and b.automation_id=$2::uuid)
           or exists(select 1 from automation_executions e where e.organization_id=c.organization_id and e.channel_id=c.id and e.automation_id=$2::uuid))
          order by c.id`,[org,id,AUTOMATION_ORIGIN])).rows;
        for(const channel of referenced)await lockAttendanceChannel(tx,org,channel.id);
        row=await getDefinition(tx,org,id,true);
        await tx.query('select id from automation_bindings where organization_id=$1 and automation_id=$2 order by id for update',[org,id]);
        await tx.query('select id from automation_executions where organization_id=$1 and automation_id=$2 order by id for no key update',[org,id]);
        const pending=await tx.query(`select 1 from automation_executions e where e.organization_id=$1 and e.automation_id=$2
          and (e.status in ('QUEUED','RUNNING','WAITING','UNKNOWN') or exists(select 1 from automation_outbox o where o.organization_id=e.organization_id and o.execution_id=e.id and o.status in ('PENDING','SENDING','UNKNOWN'))) limit 1`,[org,id]);
        if(pending.rowCount)throw new AutomationError('AUTOMATION_HAS_PENDING_WORK',409);
        const channels=(await tx.query<{id:string}>(`select c.id from messaging_channels c where c.organization_id=$1 and
          ((c.bot_public_id=$2 and c.bot_origin_reference=$3) or exists(select 1 from automation_bindings b where b.organization_id=c.organization_id and b.channel_id=c.id and b.automation_id=$2::uuid and b.status in ('ACTIVE','PAUSED'))) order by c.id`,[org,id,AUTOMATION_ORIGIN])).rows;
        for(const channel of channels){
          const current=(await repository.listBindings(tx,org,id)).find(b=>b.channelId===channel.id&&b.status!=='DISABLED');
          await transitionChannelOwner(tx,org,{channelId:channel.id,botPublicId:null,botOriginReference:null,...(current?{bindingId:current.id,bindingRevision:current.revision}:{})});
        }
      }else row=await getDefinition(tx,org,id,true);
      await tx.query(`update automation_definitions set lifecycle_status=$3,updated_at=now() where organization_id=$1 and id=$2`,[org,id,archived?'ARCHIVED':row.activeVersion?'PUBLISHED':'DRAFT']);
      await tx.query(`insert into audit_logs(organization_id,actor_id,event_type,resource_type,resource_id,request_id,outcome,metadata) values($1,$2,$3,'automation',$4,$5,'SUCCESS','{}')`,[org,actorId??null,archived?'AUTOMATION_ARCHIVED':'AUTOMATION_RESTORED',id,randomUUID()]);
      return definition(await getDefinition(tx,org,id));
    });},
    versions:(org:string,id:string)=>options.transact(org,async tx=>{await getDefinition(tx,org,id);return {data:(await repository.listVersions(tx,org,id)).map(version)};}),
    bindings:(org:string,id:string)=>options.transact(org,async tx=>{await getDefinition(tx,org,id);return {data:(await repository.listBindings(tx,org,id)).map(row=>({...row,createdAt:iso(row.createdAt),updatedAt:iso(row.updatedAt),schemaVersion:1}))};}),
    bind:async(org:string,id:string,input:{channelId:string;version?:number;humanDestinationId?:string|null;expectedOwnerRevision?:number;expectedProfileRevision?:number;assertScope?:(tx:TenantTransaction)=>Promise<void>})=>{await available(org);
      const prepared=await options.transact(org,async tx=>{await requireAutomationDraftAccess(tx,org);const row=await getDefinition(tx,org,id);const selected=input.version??row.activeVersion;if(!selected)throw new AutomationError('AUTOMATION_NOT_PUBLISHED',409);const version=await repository.getVersion(tx,org,id,selected);if(!version)throw new AutomationError('AUTOMATION_VERSION_NOT_FOUND',404);return version;});
      const resourceSnapshot=await options.transact(org,tx=>prepareSubflowSnapshot(tx,org,{automationId:id,version:prepared.version,graph:prepared.graph,runtimeStateVersion:prepared.runtimeStateVersion??1},repository,'HISTORICAL'));
      assertAgentLabScope(org,resourceSnapshot,prepared.version,input.channelId);
      assertJadeScope(org,resourceSnapshot,prepared.version,input.channelId);
      await resources.refreshGraphs(org,resourceSnapshot.versions.map(value=>value.graph));
      const readiness=await prepareHandoffs(org,prepared.graph,input.channelId,resourceSnapshot,{automationId:id,version:prepared.version,...(input.expectedProfileRevision===undefined?{}:{expectedRevision:input.expectedProfileRevision})});
      return options.transact(org,async tx=>{await lockOwnershipMutations(tx,org);await requireAutomationDraftAccess(tx,org);const row=await getDefinition(tx,org,id,true);if(row.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);const selected=input.version??row.activeVersion;if(selected!==prepared.version)throw new AutomationError('AUTOMATION_CHANGED',409);if(!await repository.getVersion(tx,org,id,selected))throw new AutomationError('AUTOMATION_VERSION_NOT_FOUND',404);
      await readiness.assertCurrent(tx);
      // Internal callers can fence a prepared setup scope; no HTTP schema accepts this callback.
      if(input.assertScope){await lockAttendanceChannel(tx,org,input.channelId);await input.assertScope(tx);}
      for(const value of resourceSnapshot.versions)await assertConversationResourcePolicies(tx,org,value.automationId,[value.graph]);
      const channel=await messaging.findChannel(tx,org,input.channelId);if(!channel)throw new AutomationError('CHANNEL_NOT_FOUND',404);
      await readiness.activateProfile?.(tx);
      const result=await transitionChannelOwner(tx,org,{...input,botPublicId:id,botOriginReference:AUTOMATION_ORIGIN,version:selected});const binding=result.binding!;
      return {...binding,ownerRevision:result.ownerRevision,createdAt:iso(binding.createdAt),updatedAt:iso(binding.updatedAt),schemaVersion:1};});},
    setBindingStatus:async(org:string,bindingId:string,input:{status:'ACTIVE'|'PAUSED'|'DISABLED';revision:number;expectedOwnerRevision?:number;expectedProfileRevision?:number|undefined},automationId:string)=>{
      let readiness:PreparedHandoffReadiness|undefined;
      let resourceSnapshot:SubflowSnapshot|undefined;
      if(input.status==='ACTIVE'){
        await available(org);
        const snapshot=await options.transact(org,async tx=>{const binding=(await repository.listBindings(tx,org,automationId)).find(item=>item.id===bindingId);if(!binding)throw new AutomationError('AUTOMATION_BINDING_NOT_FOUND',404);if(binding.revision!==input.revision)throw new AutomationError('AUTOMATION_BINDING_CHANGED',409);const version=await repository.getVersion(tx,org,automationId,binding.version);if(!version)throw new AutomationError('AUTOMATION_VERSION_NOT_FOUND',404);return {binding,version};});
        resourceSnapshot=await options.transact(org,tx=>prepareSubflowSnapshot(tx,org,{automationId,version:snapshot.version.version,graph:snapshot.version.graph,runtimeStateVersion:snapshot.version.runtimeStateVersion??1},repository,'HISTORICAL'));
        assertJadeScope(org,resourceSnapshot,snapshot.version.version,snapshot.binding.channelId);
        await resources.refreshGraphs(org,resourceSnapshot.versions.map(value=>value.graph));
        readiness=await prepareHandoffs(org,snapshot.version.graph,snapshot.binding.channelId,resourceSnapshot,{automationId,version:snapshot.version.version,source:'ACTIVE',...(input.expectedProfileRevision===undefined?{}:{expectedRevision:input.expectedProfileRevision})});
      }
      return options.transact(org,async tx=>{await lockOwnershipMutations(tx,org);if(input.status==='ACTIVE')await requireAutomationDraftAccess(tx,org);
      const automation=await getDefinition(tx,org,automationId,true);if(automation.lifecycleStatus==='ARCHIVED')throw new AutomationError('AUTOMATION_ARCHIVED',409);
      const current=(await repository.listBindings(tx,org,automationId)).find(item=>item.id===bindingId);
      if(!current)throw new AutomationError('AUTOMATION_BINDING_NOT_FOUND',404);
      if(current.status==='DISABLED'&&input.status!=='DISABLED')throw new AutomationError('AUTOMATION_BINDING_DISABLED',409);
      await readiness?.assertCurrent(tx);
      if(resourceSnapshot)for(const value of resourceSnapshot.versions)await assertConversationResourcePolicies(tx,org,value.automationId,[value.graph]);
      const result=await transitionChannelOwner(tx,org,{channelId:current.channelId,botPublicId:input.status==='DISABLED'?null:automationId,botOriginReference:input.status==='DISABLED'?null:AUTOMATION_ORIGIN,
        version:current.version,humanDestinationId:current.humanDestinationId,bindingId,bindingRevision:input.revision,bindingStatus:input.status,...(input.expectedOwnerRevision===undefined?{}:{expectedOwnerRevision:input.expectedOwnerRevision})});
      const row=result.binding??(await repository.listBindings(tx,org,automationId)).find(item=>item.id===bindingId)!;
      return {...row,ownerRevision:result.ownerRevision,createdAt:iso(row.createdAt),updatedAt:iso(row.updatedAt),schemaVersion:1};
    });},
    _resolveVersion:resolveVersion,_repository:repository,
  };
}

export type AutomationService=ReturnType<typeof createAutomationService>;
export interface RouteAutomationEvent {channelId:string;conversationId?:string|null;eventKey:string;text:string;payload?:Record<string,unknown>;mediaMessageId?:string;centralMedia?:{type:'MEDIA';referenceId:string};centralTranscript?:string}
export function createEventRouter(options:AutomationServiceOptions){
  const repository=options.repository??createPostgresAutomationRepository();
  // Durable ingress already owns the channel lock. Reuse its transaction instead
  // of opening another connection which would wait on the caller's own lock.
  const routeWithinTransaction=async(tx:TenantTransaction,org:string,event:RouteAutomationEvent)=>{
    if(options.enabled===false)return {duplicate:false,execution:null};
    const {inputMedia:_untrustedMedia,centralMediaReferenceId:_untrustedReference,centralTranscript:_untrustedTranscript,
      jadeAudioWait:_untrustedWait,jadeVoice:_untrustedVoice,...publicPayload}=event.payload??{};
    if(event.centralMedia&&event.mediaMessageId)throw new AutomationError('AUTOMATION_INPUT_MEDIA_NOT_FOUND',404);
    const media=event.centralMedia?await readCanonicalCentralInputMedia(tx,org,event.channelId,event.conversationId??null,event.centralMedia):
      event.mediaMessageId===undefined?undefined:await readCanonicalInputMedia(tx,org,event.channelId,event.conversationId??null,event.mediaMessageId);
    const input={...publicPayload,text:media?'':event.text,eventType:'MESSAGE',...(media?{inputMedia:media,
      ...(event.centralMedia?{centralMediaReferenceId:event.centralMedia.referenceId}:{messageId:event.mediaMessageId})}:{})};
    const eventId=randomUUID();const inserted=await repository.insertEvent(tx,{org,id:eventId,eventKey:event.eventKey,type:'MESSAGE',payload:input});if(!inserted)return {duplicate:true,execution:null};
    const routed=await repository.routeEvent(tx,{org,eventId,executionId:randomUUID(),correlationId:randomUUID(),channelId:event.channelId,conversationId:event.conversationId??null,eventKey:event.eventKey,input,
      ...(media?.source==='CENTRAL_ATTACHMENT_REFERENCE'&&media.kind==='audio'&&event.centralTranscript?{centralTranscript:event.centralTranscript}:{})});
    return routed?{duplicate:false,execution:execution(routed.execution),resumed:routed.resumed}:{duplicate:false,execution:null};
  };
  return {settleResolved:(org:string)=>options.enabled===false?Promise.resolve(0):options.transact(org,tx=>settleResolvedPhysicalCycles(tx,org)),routeWithinTransaction,route:(org:string,event:RouteAutomationEvent)=>options.enabled===false?Promise.resolve({duplicate:false,execution:null}):options.transact(org,tx=>routeWithinTransaction(tx,org,event))};
}

export function createExecutionService(options:AutomationServiceOptions){
  const repository=options.repository??createPostgresAutomationRepository();
  const resolve=async(tx:TenantTransaction,org:string,id:string,v:number)=>{const row=await repository.getVersion(tx,org,id,v);if(!row)throw new AutomationError('AUTOMATION_VERSION_NOT_FOUND',404);return {automationId:id,version:v,graph:row.graph,runtimeStateVersion:row.runtimeStateVersion??1};};
  const historical=async(tx:TenantTransaction,org:string,id:string)=>{
    await requireAutomationDraftAccess(tx,org);
    const execution=await repository.getExecution(tx,org,id);if(!execution)throw new AutomationError('AUTOMATION_EXECUTION_NOT_FOUND',404);
    const root=await resolve(tx,org,execution.automationId,execution.version);
    return {execution,root};
  };
  return {
    playground:(org:string,id:string)=>options.transact(org,async tx=>{
      const {execution}=await historical(tx,org,id);
      const initial=(await tx.query<{text:string|null}>(`select payload->>'text' as text from automation_events
        where organization_id=$1 and execution_id=$2 and type='MESSAGE' order by queue_sequence limit 1`,[org,id])).rows[0]?.text;
      if(typeof initial!=='string'||initial.length>4096)throw new AutomationError('AUTOMATION_SIMULATION_INITIAL_INPUT_UNAVAILABLE',409);
      return {executionId:id,automationId:execution.automationId,version:execution.version,text:initial,clock:iso(execution.startedAt)};
    }),
    simulateHistorical:(org:string,id:string,input:SimulationInput)=>options.transact(org,async tx=>{
      const {execution,root}=await historical(tx,org,id);
      const dependencies=await prepareSubflowSnapshot(tx,org,root,repository,'HISTORICAL');
      try{return {...await simulateConversation(dependencies.root,input,dependencies.resolve),source:{executionId:id,automationId:execution.automationId,version:execution.version}};}
      catch(error){if(error instanceof Error&&error.message.startsWith('AUTOMATION_SIMULATION_'))throw new AutomationError(error.message,409);throw error;}
    }),
    list:(org:string,automationId?:string,query?:AutomationExecutionQuery)=>{
      if(!query)return options.transact(org,async tx=>({data:(await repository.listExecutions(tx,org,automationId)).map(execution)}));
      const search=prepareExecutionSearch(org,{...query,...(automationId?{automationId}:{})});
      return options.transact(org,tx=>readExecutionPage(tx,search));
    },
    get:(org:string,id:string)=>options.transact(org,async tx=>{const row=await repository.getExecution(tx,org,id);if(!row)throw new AutomationError('AUTOMATION_EXECUTION_NOT_FOUND',404);const nodes=await repository.listNodeExecutions(tx,org,id),outbox=await repository.listExecutionOutbox(tx,org,id),context=await repository.getExecutionContext(tx,org,id);const diagnostic=context.conversationId?await readAttendanceDiagnostic(tx,{organizationId:org,channelId:row.channelId,conversationId:context.conversationId}):undefined;return {...execution(row),...(diagnostic?{attendanceDiagnostic:diagnostic}:{}),conversationRef:context.conversationId,contactRef:context.contactId,state:redact(row.state),errorCode:row.errorCode,input:redact(row.input),durationMs:(row.completedAt?new Date(row.completedAt):new Date()).getTime()-new Date(row.startedAt).getTime(),nodes:nodes.map(node=>({...node,attempt:Math.floor(node.ordinal/1000)+1,durationMs:node.completedAt?Math.max(0,new Date(node.completedAt).getTime()-new Date(node.startedAt).getTime()):null,input:redact(node.input),output:redact(node.output),startedAt:iso(node.startedAt),completedAt:node.completedAt?iso(node.completedAt):null})),outbox:outbox.map(item=>({...item,lastError:item.lastError,createdAt:iso(item.createdAt),updatedAt:iso(item.updatedAt)}))};}),
    runOnce:async(org:string,jadeVoice?:JadeVoiceRuntime)=>{
      if(options.enabled===false)return {processed:false};
      const separate=options.boxRouting!==undefined||jadeVoice?.scope.organizationId===org,token=randomUUID();
      const outside=separate?await options.transact(org,tx=>repository.claimExecution(tx,org,token,120000)):null;
      if(separate&&!outside)return {processed:false};
      let boxDirectory:BoxDirectorySnapshot|undefined;
      if(outside&&options.boxRouting&&(Object.keys(outside.state??{}).length===0||!outside.state.boxDirectory&&outside.state.steps===0&&!outside.state.waiting&&outside.state.stack?.length===0)){
        try{boxDirectory=await options.boxRouting!.prepareSession(org,outside.automationId,outside.version,outside.channelId);}
        catch(error){await options.transact(org,tx=>repository.failExecution(tx,org,outside.id,token,error instanceof Error?error.message.slice(0,120):'FLOW_BOX_DIRECTORY_FAILED',false));return {processed:true,executionId:outside.id,status:'FAILED' as const};}
      }
      // Media reads and speech provider I/O must finish before acquiring channel locks.
      const prepared=outside&&jadeVoice?await jadeVoice.prepareInput(outside):undefined;
      return options.transact(org,async tx=>{const leaseToken=token,claimed=outside??await repository.claimExecution(tx,org,leaseToken,120000);if(!claimed)return {processed:false};
      if(outside){
        await lockAttendanceChannel(tx,org,claimed.channelId);
        const held=await tx.query(`SELECT id FROM automation_executions WHERE organization_id=$1 AND id=$2 AND status='RUNNING'
          AND lease_token=$3 AND lease_expires_at>clock_timestamp() FOR NO KEY UPDATE`,[org,claimed.id,token]);
        if(!held.rowCount)return {processed:false};
      }
      try{const root=await resolve(tx,org,claimed.automationId,claimed.version),kind=String(claimed.input.eventType??'MESSAGE') as 'MESSAGE'|'RESUME'|'TIMER';
        if(boxDirectory)await options.boxRouting!.assertSession(tx,org,claimed.automationId,claimed.version,claimed.channelId,boxDirectory);
        const dependencies=publishedDependencyPolicy(root.graph)===1?await prepareSubflowSnapshot(tx,org,root,repository,'HISTORICAL'):undefined;
        const rawWait=claimed.input.inputWait;
        const inputWait=rawWait&&typeof rawWait==='object'&&!Array.isArray(rawWait)&&typeof (rawWait as Record<string,unknown>).waitId==='string'
          ?rawWait as {waitId:string;admittedAt?:number}:undefined;
        const speechWait=Object.hasOwn(claimed.input,'jadeAudioWait');
        if(speechWait&&(!inputWait?.waitId||inputWait.waitId!==claimed.input.jadeAudioWait))throw Error('JADE_VOICE_WAIT_CHANGED');
        const media=kind==='MESSAGE'&&(Object.hasOwn(claimed.input,'inputMedia')||speechWait)
          ?Object.hasOwn(claimed.input,'centralMediaReferenceId')
            ?await readCanonicalCentralInputMedia(tx,org,claimed.channelId,claimed.conversationId,{type:'MEDIA',referenceId:claimed.input.centralMediaReferenceId})
            :await readCanonicalInputMedia(tx,org,claimed.channelId,claimed.conversationId,String(claimed.input.messageId??'')):undefined;
        const voice=media?.source==='CANONICAL_MESSAGE'&&media.kind==='audio'&&(speechWait||prepared)
          ?{messageId:media.messageId,mediaId:media.mediaId,text:prepared?await prepared.validate(tx,media):null}:undefined;
        const result=await executeAutomation(dependencies?.root??root,{text:String(claimed.input.text??''),eventType:kind,now:new Date(),payload:claimed.input,...(voice?{jadeVoice:voice}:{}),...(boxDirectory?{boxDirectory}:{}),...(media?{media}:{}),...(inputWait?{inputWait}:{})},dependencies?.resolve??((id,v)=>resolve(tx,org,id,v)),Object.keys(claimed.state??{}).length?claimed.state as RuntimeState:undefined);
        if(jadeVoice&&(!voice||voice.text))markJadeReplies(jadeVoice.scope,claimed,root.graph,result);
        await repository.saveExecutionResult(tx,claimed,result);return {processed:true,executionId:claimed.id,status:result.status};
      }catch(error){await repository.failExecution(tx,org,claimed.id,leaseToken,error instanceof Error?error.message.slice(0,120):'AUTOMATION_EXECUTION_FAILED',false);return {processed:true,executionId:claimed.id,status:'FAILED' as const};}});
    },
    cancel:(org:string,id:string)=>options.transact(org,async tx=>{if(!await repository.cancelExecution(tx,org,id))throw new AutomationError('AUTOMATION_EXECUTION_NOT_CANCELABLE',409);return {ok:true};}),
    retry:(org:string,id:string)=>options.transact(org,async tx=>{const row=await repository.getExecution(tx,org,id);if(!row)throw new AutomationError('AUTOMATION_EXECUTION_NOT_FOUND',404);if(row.status==='UNKNOWN')throw new AutomationError('AUTOMATION_EXECUTION_RECONCILIATION_REQUIRED',409);if(!await repository.retryExecution(tx,org,id))throw new AutomationError('AUTOMATION_EXECUTION_NOT_RETRYABLE',409);return {ok:true};}),
    reconcile:(org:string,id:string,actorId:string,input:{outboxId:string;outcome:'CONFIRMED_SENT'|'CONFIRMED_NOT_SENT'|'UNRESOLVED';evidenceCode:string;providerReference?:string})=>options.transact(org,async tx=>{const row=await repository.getExecution(tx,org,id);if(!row)throw new AutomationError('AUTOMATION_EXECUTION_NOT_FOUND',404);if(!await repository.reconcileUnknownOutbox(tx,{org,executionId:id,actorId,...input}))throw new AutomationError('AUTOMATION_EFFECT_NOT_RECONCILABLE',409);return {ok:true,outcome:input.outcome,automaticResend:false};}),
    resume:(org:string,id:string,eventKey:string,payload:Record<string,unknown>)=>options.transact(org,async tx=>{if(!await repository.resumeExecution(tx,{org,id,eventId:randomUUID(),eventKey,payload,manual:true}))throw new AutomationError('AUTOMATION_EXECUTION_NOT_RESUMABLE',409);return {ok:true};}),
    releaseDueWaits:(org:string,limit=100)=>options.enabled===false?Promise.resolve(0):options.transact(org,tx=>repository.releaseDueWaits(tx,org,limit)),
  };
}

export type OutboxDispatchResult={kind:'SENT';remoteReference?:string;resumePayload?:Record<string,unknown>;commit?:(tx:TenantTransaction)=>Promise<void>}|{kind:'NOT_SENT';retryAt:Date;error:string}|{kind:'FAILED';error:string;resumePayload?:Record<string,unknown>;commit?:(tx:TenantTransaction)=>Promise<void>}|{kind:'UNKNOWN';error:string};
export interface ExternalEffectDispatcher {dispatch(item:OutboxRow):Promise<OutboxDispatchResult>}
export function createOutboxDispatcher(options:AutomationServiceOptions,external:ExternalEffectDispatcher,kinds:OutboxKind[]=['SEND_TEXT','HANDOFF','RESUME_EVENT']){const repository=options.repository??createPostgresAutomationRepository();
  const settleTerminal=async(tx:TenantTransaction,org:string,item:OutboxRow,leaseToken:string,result:Extract<OutboxDispatchResult,{kind:'SENT'|'FAILED'}>)=>{
    const terminal=result.kind==='SENT'
      ?{status:'SENT' as const,...(result.remoteReference?{remoteReference:result.remoteReference}:{})}
      :{status:'FAILED' as const,error:result.error};
    if(await repository.settleOutbox(tx,org,item.id,leaseToken,terminal))return;
    // Domain handoffs commit their pause/session/receipt together before returning.
    // Only acknowledge proven terminal state; all writes still require the CAS.
    // In particular, AI budget commits and execution resumes must roll back on loss.
    if(item.kind==='HANDOFF'&&item.organizationId===org&&item.leaseToken===leaseToken&&result.commit===undefined&&result.resumePayload===undefined
      &&await repository.hasCommittedHandoffResult(tx,item,terminal))return;
    throw new AutomationError('AUTOMATION_EFFECT_SETTLEMENT_LOST',409);
  };
  return {runOnce:async(org:string)=>{
  if(options.enabled===false)return {processed:false};
  const leaseToken=randomUUID(),item=await options.transact(org,tx=>repository.claimOutbox(tx,org,leaseToken,120000,kinds));if(!item)return {processed:false};
  // The row is already UNKNOWN before the external call. A process crash can therefore never cause a blind replay.
  let result:OutboxDispatchResult;try{result=await external.dispatch(item);}catch{result={kind:'UNKNOWN',error:'AUTOMATION_EFFECT_UNKNOWN'};}
  if(result.kind==='UNKNOWN'){const diagnostic=unknownOutboxDiagnostic(result.error);await options.transact(org,tx=>repository.recordUnknownOutbox(tx,org,item.id,leaseToken,diagnostic));return {processed:true,id:item.id,status:'UNKNOWN' as const};}
  if(result.kind==='SENT'){
    try{
      await options.transact(org,async tx=>{
        if(result.commit)await result.commit(tx);
        if(result.resumePayload){
          const resumed=await repository.resumeExecution(tx,{org,id:item.executionId,eventId:randomUUID(),eventKey:`io:${item.id}`,payload:result.resumePayload,...(item.kind==='IO_CONVERSATION'||item.kind==='SEND_MEDIA'?{effectReceiptId:item.id}:{})});
          if(!resumed&&item.kind==='IO_HTTP'&&(item.payload.requestProfile==='N8N_AGENT_HML'||item.payload.jadeConfigVersion===1))
            throw new AutomationError('AUTOMATION_AGENT_AUTHORITY_CHANGED',409);
        }
        await settleTerminal(tx,org,item,leaseToken,result);
      });
    }catch(error){
      if(!(error instanceof AutomationError)||error.code!=='AUTOMATION_AGENT_AUTHORITY_CHANGED')throw error;
      // The resume was rolled back. Keep the claimed effect in UNKNOWN for review.
      await options.transact(org,tx=>repository.recordUnknownOutbox(tx,org,item.id,leaseToken,error.code));
      return {processed:true,id:item.id,status:'UNKNOWN' as const};
    }
  }
  else if(result.kind==='NOT_SENT')await options.transact(org,tx=>repository.settleOutbox(tx,org,item.id,leaseToken,{status:'PENDING',error:result.error,availableAt:result.retryAt}));
  else await options.transact(org,async tx=>{if(result.commit)await result.commit(tx);if(result.resumePayload)await repository.resumeExecution(tx,{org,id:item.executionId,eventId:randomUUID(),eventKey:`io:${item.id}`,payload:result.resumePayload,...(item.kind==='IO_CONVERSATION'||item.kind==='SEND_MEDIA'?{effectReceiptId:item.id}:{})});await settleTerminal(tx,org,item,leaseToken,result);});
  return {processed:true,id:item.id,status:result.kind};
}};}
