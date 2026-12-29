import {FlowAuthorChangeSchema,type FlowAuthors} from '../../modules/automations/flow-authors.js';
import { AttendanceError } from '../../modules/attendance/types.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { LigoOriginSchema, AutomationExecutionQuerySchema,AUTOMATION_NODE_CATALOG_V1, AutomationGraphV1Schema, IdempotencyHeadersSchema, ActionResourceWriteSchema,
  ActionCatalogPageSchema, AutomationResourceChannelsSchema, AutomationMediaAssetSchema, nodeDiagnosticsToStrings, type NodeDiagnostic } from '@jrc/contracts';
import { MediaError, SUPPORTED_UPLOAD_MIME_TYPES } from '@jrc/providers';
import {tenantOperationalProblem} from '../../modules/tenancy/operational-limits.js';
import { z } from 'zod';
import {GroupedInputSchema} from '../../modules/automations/grouped-flow.js';
import {JadeLabInput,type createJadeLab} from '../../modules/automations/jade-lab.js';
import { SimulationInputSchema } from '../../modules/automations/simulation.js';
import type { Role } from '../plugins/authorization.js';
import { authenticateRequest, type AuthenticationOptions } from '../plugins/authentication.js';
import { AutomationError, type AutomationService, type createExecutionService } from '../../modules/automations/service.js';
import type { LegacyFlowMigrationService } from '../../modules/automations/legacy-migration.js';
import { IdempotencyConflictError } from '../../modules/instances/idempotency.js';
import {BoxRoutingConfigSchema,type AutomationGraphV1} from '@jrc/contracts';

import {withoutKnowledge} from '../../modules/automations/knowledge-view.js';

export interface AutomationRouteOptions extends AuthenticationOptions {
  authors?:FlowAuthors;
  jadeLab?:ReturnType<typeof createJadeLab>;
  service:AutomationService;executions:ReturnType<typeof createExecutionService>;migration?:LegacyFlowMigrationService;
  resolveCurrentRole(userId:string,organizationId:string):Promise<Role|null>;
}
const empty=z.strictObject({}),params=z.strictObject({id:z.uuid()}),bindingParams=z.strictObject({id:z.uuid(),bindingId:z.uuid()});
const draft=z.strictObject({description:z.string().trim().max(150).optional(),name:z.string().trim().min(1).max(120),graph:AutomationGraphV1Schema});
const problem=(reply:FastifyReply,request:FastifyRequest,status:number,code:string,details:NodeDiagnostic[]=[])=>reply.code(status).type('application/problem+json').send({type:'about:blank',title:code,status,code,details,diagnostics:details,legacyErrors:nodeDiagnosticsToStrings(details),requestId:request.id});
export async function registerAutomationRoutes(app:FastifyInstance,options:AutomationRouteOptions){
  app.decorateRequest('authentication',null);app.addHook('onRequest',async(_request,reply)=>{reply.header('Cache-Control','no-store');});
  app.setErrorHandler((error,request,reply)=>{const operational=tenantOperationalProblem(error,request.id);if(operational)return reply.code(operational.status).type('application/problem+json').send(operational);if(error instanceof AttendanceError)return problem(reply,request,error.statusCode,error.code);if(error instanceof AutomationError)return problem(reply,request,error.statusCode,error.code,error.details);
    if(error instanceof IdempotencyConflictError)return problem(reply,request,409,error.code);
    if(error instanceof MediaError)return problem(reply,request,error.code==='MEDIA_SIZE_LIMIT'?413:422,error.code);
    const candidate=error as {validation?:unknown;statusCode?:number};const status=candidate.validation||error instanceof z.ZodError?400:candidate.statusCode===413?413:500;return problem(reply,request,status,status===400?'INVALID_REQUEST':'AUTOMATION_UNAVAILABLE');});
  const auth=authenticateRequest(options),guard=(write:boolean)=>async(request:FastifyRequest,reply:FastifyReply)=>{const identity=request.authentication;
    const role=identity?.kind==='JWT'?await options.resolveCurrentRole(identity.actorId,identity.organizationId):null;
    if(!role||(write&&!['OWNER','ADMIN'].includes(role)))return problem(reply,request,403,'FORBIDDEN');};
  const read=[auth,guard(false)],write=[auth,guard(true)],api=app.withTypeProvider<ZodTypeProvider>();
  const org=(request:FastifyRequest)=>request.authentication!.organizationId;
  const requests=new WeakMap<FastifyRequest,AutomationService>();
  const author=(required:'EDIT'|'PUBLISH')=>[auth,async(request:FastifyRequest,reply:FastifyReply)=>{
    const who=request.authentication;
    if(who?.kind!=='JWT')return problem(reply,request,403,'FORBIDDEN');
    const role=await options.resolveCurrentRole(who.actorId,who.organizationId);
    if(role==='OWNER'||role==='ADMIN'){
      requests.set(request,options.authors?.scoped(who.organizationId,who.actorId,required)??options.service);
      return;
    }
    if(role==='OPERATOR'&&options.authors){
      const permission=await options.authors.get(who.organizationId,who.actorId);
      if(permission==='PUBLISH'||(required==='EDIT'&&permission==='EDIT')){
        requests.set(request,options.authors.scoped(who.organizationId,who.actorId,required));
        return;
      }
    }
    return problem(reply,request,403,'FORBIDDEN');
  }];
  const editing=author('EDIT'),publishing=author('PUBLISH');
  // Refresh permissions after loading a sensitive page, at most once per page.
  async function canReadKnowledge(request:FastifyRequest,graphs:AutomationGraphV1[]){
    if(!graphs.some(graph=>graph?.nodes?.some(node=>node.type==='ai-generate'&&node.data.knowledge!==undefined)))return true;
    const who=request.authentication;
    if(who?.kind!=='JWT')throw new AutomationError('FORBIDDEN',403);
    const role=await options.resolveCurrentRole(who.actorId,who.organizationId);
    if(!role)throw new AutomationError('FORBIDDEN',403);
    if(role==='OWNER'||role==='ADMIN')return true;
    if(role!=='OPERATOR'||!options.authors)return false;
    const permission=await options.authors.get(who.organizationId,who.actorId);
    return permission==='EDIT'||permission==='PUBLISH';
  }
  const authoring=(req:FastifyRequest)=>{const service=requests.get(req);if(!service)throw new AutomationError('FORBIDDEN',403);return service};
  if(options.authors){
    const authors=options.authors;
    api.get('/v1/automations/authors',{preHandler:write,schema:{querystring:empty}},
      req=>authors.list(org(req),req.authentication!.actorId!));
    api.put('/v1/automations/authors',{preHandler:write,schema:{querystring:empty,body:FlowAuthorChangeSchema}},
      req=>authors.set(org(req),req.authentication!.actorId!,req.body));
  }
  const catalogQuery=z.strictObject({pageSize:z.coerce.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u).optional()});
  const catalogInput=(query:z.infer<typeof catalogQuery>)=>({...(query.pageSize===undefined?{}:{pageSize:query.pageSize}),...(query.cursor===undefined?{}:{cursor:query.cursor})});
  const resourceParams=params.extend({channelId:z.uuid()}),mediaParams=resourceParams.extend({mediaId:z.uuid()});
  api.get('/v1/automations/:id/channels/:channelId/box-routing',{preHandler:write,schema:{params:resourceParams,querystring:z.strictObject({version:z.coerce.number().int().positive(),teamId:z.coerce.number().int().positive().optional()})}},request=>options.service.boxRoutingCatalog(org(request),request.params.id,request.params.channelId,request.query.version,...(request.query.teamId===undefined?[]:[request.query.teamId])));
  api.put('/v1/automations/:id/channels/:channelId/box-routing',{preHandler:write,schema:{params:resourceParams,querystring:empty,body:z.strictObject({version:z.number().int().positive(),expectedRevision:z.number().int().nonnegative(),config:BoxRoutingConfigSchema})}},request=>options.service.saveBoxRouting(org(request),request.params.id,request.params.channelId,request.body,request.authentication!.actorId!));
  api.get('/v1/automations/:id/resource-channels',{preHandler:read,schema:{params,querystring:catalogQuery,response:{200:AutomationResourceChannelsSchema}}},request=>options.service.resourceChannels(org(request),request.params.id,catalogInput(request.query)));
  api.get('/v1/automations/:id/channels/:channelId/action-catalog',{preHandler:read,schema:{params:resourceParams,querystring:catalogQuery,response:{200:ActionCatalogPageSchema}}},request=>options.service.actionCatalog(org(request),request.params.id,request.params.channelId,catalogInput(request.query)));
  api.post('/v1/automations/:id/channels/:channelId/action-resources',{preHandler:write,schema:{params:resourceParams,querystring:empty,body:ActionResourceWriteSchema}},request=>options.service.saveActionResource(org(request),request.params.id,request.params.channelId,request.body));
  api.get('/v1/automations/:id/channels/:channelId/media',{preHandler:read,schema:{params:resourceParams,querystring:empty}},request=>options.service.mediaCatalog(org(request),request.params.id,request.params.channelId));
  api.post('/v1/automations/:id/channels/:channelId/media/:mediaId/revoke',{preHandler:write,schema:{params:mediaParams,querystring:empty,body:z.strictObject({revision:z.number().int().positive()})}},request=>options.service.revokeMedia(org(request),request.params.id,request.params.channelId,request.params.mediaId,request.body.revision));
  if(!app.hasContentTypeParser('application/octet-stream'))app.addContentTypeParser('application/octet-stream',{parseAs:'buffer',bodyLimit:16*1024*1024},(_request,body,done)=>done(null,body));
  app.post('/v1/automations/:id/channels/:channelId/media',{onRequest:write,preHandler:guard(true),bodyLimit:16*1024*1024},async(request,reply)=>{
    const input=resourceParams.parse(request.params);
    const headers=z.object({'content-type':z.literal('application/octet-stream'),'x-jrc-media-mime':z.enum(SUPPORTED_UPLOAD_MIME_TYPES),
      'x-jrc-media-kind':z.enum(['image','audio','video','document']),'x-jrc-media-name':z.string().min(1).max(765),'idempotency-key':z.uuid()}).parse(request.headers);
    empty.parse(request.query);
    if(!Buffer.isBuffer(request.body)||!request.body.byteLength)throw new AutomationError('AUTOMATION_MEDIA_UPLOAD_INVALID',400);
    let fileName:string;try{fileName=decodeURIComponent(headers['x-jrc-media-name']);}catch{throw new AutomationError('AUTOMATION_MEDIA_UPLOAD_INVALID',400);}
    const uploaded=AutomationMediaAssetSchema.parse(await options.service.uploadMedia(org(request),input.id,input.channelId,{bytes:new Uint8Array(request.body),mimeType:headers['x-jrc-media-mime'],fileName,kind:headers['x-jrc-media-kind'],idempotencyKey:headers['idempotency-key']}));
    await guard(true)(request,reply);if(reply.sent)return reply;
    return reply.code(201).send(uploaded);
  });
  api.get('/v1/automations/status',{preHandler:read,schema:{querystring:empty}},async request=>{
    const user=request.authentication!.actorId!,tenant=org(request);
    const role=await options.resolveCurrentRole(user,tenant);
    if(!role)throw new AutomationError('FORBIDDEN',403);
    if(role!=='OPERATOR'||!options.authors)return options.service.status(tenant,role);
    const grant=await options.authors.get(tenant,user);
    const status=await options.service.status(tenant,role,grant);
    return {...status,authorPermission:grant,canEdit:status.canEdit&&grant!=='READ',canSimulate:status.canSimulate&&grant!=='READ',canPublish:status.canPublish&&grant==='PUBLISH'};
  });
  api.get('/v1/automation-nodes',{preHandler:read,schema:{querystring:empty}},()=>({schemaVersion:1,data:AUTOMATION_NODE_CATALOG_V1}));
  api.get('/v1/automations',{preHandler:read,schema:{querystring:z.strictObject({q:z.string().trim().max(120).optional(),status:z.enum(['DRAFT','PUBLISHED','ARCHIVED']).optional(),pageSize:z.coerce.number().int().min(1).max(200).optional(),cursor:z.string().min(1).max(256).optional()})}},async request=>{
    const page=await options.service.list(org(request),{
    ...(request.query.q?{q:request.query.q}:{}),...(request.query.status?{status:request.query.status}:{}),
    ...(request.query.pageSize===undefined?{}:{pageSize:request.query.pageSize}),
    ...(request.query.cursor===undefined?{}:{cursor:request.query.cursor}),
    });
    if(await canReadKnowledge(request,page.data.map(row=>row.draft?.graph)))return page;
    return {...page,data:page.data.map(row=>({...row,draft:{...row.draft,graph:withoutKnowledge(row.draft.graph)}}))};
  });
  if(options.migration){const migration=options.migration;
   api.get('/v1/automations/migrations/legacy',{preHandler:read,schema:{querystring:empty}},request=>migration.status(org(request)));
   api.post('/v1/automations/migrations/legacy',{preHandler:write,schema:{headers:IdempotencyHeadersSchema,querystring:empty,body:z.strictObject({limit:z.number().int().min(1).max(200).default(50),afterId:z.uuid().optional()})}},request=>migration.migrateBatch(org(request),{limit:request.body.limit,...(request.body.afterId?{afterId:request.body.afterId}:{}),actorId:request.authentication!.actorId!}));
   api.post('/v1/automations/migrations/legacy/:id/cutover',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:empty}},request=>migration.cutover(org(request),request.params.id,request.authentication!.actorId!));
   api.post('/v1/automations/migrations/legacy/:id/rollback',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:empty}},request=>migration.rollback(org(request),request.params.id,request.authentication!.actorId!));
  }
  api.get('/v1/automations/ligo/history',{preHandler:write,schema:{querystring:empty}},r=>options.service.ligoHistory(org(r)));
  api.post('/v1/automations/ligo/import',{preHandler:write,bodyLimit:2000000,schema:{querystring:empty,body:z.strictObject({
    items:z.array(draft.extend({ligo:LigoOriginSchema})).min(1).max(100)
  })}},r=>options.service.importLigo(org(r),r.body.items));
  api.post('/v1/automations',{preHandler:editing,schema:{headers:IdempotencyHeadersSchema,querystring:empty,body:draft.extend({ligo:LigoOriginSchema.optional()})}},async(request,reply)=>reply.code(201).send(await authoring(request).create(org(request),request.body,request.headers['idempotency-key'])));
  api.get('/v1/automations/:id',{preHandler:read,schema:{params,querystring:empty}},async request=>{
    const row=await options.service.get(org(request),request.params.id);
    if(await canReadKnowledge(request,[row.draft?.graph]))return row;
    return {...row,draft:{...row.draft,graph:withoutKnowledge(row.draft.graph)}};
  });
  api.get('/v1/automations/:id/ai-credentials',{preHandler:read,schema:{params,querystring:z.strictObject({pageSize:z.coerce.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u).optional()})}},request=>options.service.aiCredentialCatalog(org(request),request.params.id,{
    ...(request.query.pageSize===undefined?{}:{pageSize:request.query.pageSize}),...(request.query.cursor===undefined?{}:{cursor:request.query.cursor}),
  }));
  api.get('/v1/automations/:id/http-credentials',{preHandler:read,schema:{params,querystring:z.strictObject({pageSize:z.coerce.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u).optional()})}},request=>options.service.httpCredentialCatalog(org(request),request.params.id,{
    ...(request.headers['x-flow-credential-base']==='1'?{includeBaseUrl:true}:{}),
    ...(request.query.pageSize===undefined?{}:{pageSize:request.query.pageSize}),...(request.query.cursor===undefined?{}:{cursor:request.query.cursor}),
  }));
  api.get('/v1/automations/:id/subflow-catalog',{preHandler:read,schema:{params,querystring:z.strictObject({pageSize:z.coerce.number().int().min(1).max(200).optional(),cursor:z.string().regex(/^[A-Za-z0-9_-]{1,256}$/u).optional()})}},request=>options.service.subflowCatalog(org(request),request.params.id,{
    ...(request.query.pageSize===undefined?{}:{pageSize:request.query.pageSize}),...(request.query.cursor===undefined?{}:{cursor:request.query.cursor}),
  }));
  api.put('/v1/automations/:id',{preHandler:editing,schema:{params,querystring:empty,body:draft.extend({revision:z.number().int().positive()})}},request=>authoring(request).save(org(request),request.params.id,request.body));
  api.post('/v1/automations/:id/validate',{preHandler:read,schema:{params,querystring:empty,body:empty}},request=>options.service.validate(org(request),request.params.id));
  api.post('/v1/automations/:id/grouped-preview',{preHandler:read,bodyLimit:65536,schema:{params,querystring:empty,body:GroupedInputSchema}},request=>options.service.previewGrouped(org(request),request.params.id,request.body));
  api.post('/v1/automations/:id/jade-lab',{preHandler:write,bodyLimit:3*1024*1024,
    schema:{params,querystring:empty,body:JadeLabInput}},async request=>{
    if(!options.jadeLab)throw new AutomationError('JADE_LAB_UNAVAILABLE',503);
    return options.jadeLab({org:org(request),actor:request.authentication!.actorId!,id:request.params.id},request.body);
  });
  api.post('/v1/automations/:id/simulate',{preHandler:editing,schema:{params,querystring:empty,body:SimulationInputSchema}},request=>authoring(request).simulate(org(request),request.params.id,request.body));
  api.post('/v1/automations/:id/publish',{preHandler:publishing,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:z.strictObject({revision:z.number().int().positive()})}},request=>authoring(request).publish(org(request),request.params.id,request.body.revision));
  api.post('/v1/automations/:id/archive',{preHandler:write,schema:{params,querystring:empty,body:z.strictObject({archived:z.boolean()})}},request=>options.service.setArchived(org(request),request.params.id,request.body.archived,request.authentication!.actorId!));
  api.get('/v1/automations/:id/versions',{preHandler:read,schema:{params,querystring:empty}},async request=>{
    const page=await options.service.versions(org(request),request.params.id);
    if(await canReadKnowledge(request,page.data.map(row=>row.graph)))return page;
    return {...page,data:page.data.map(row=>({...row,graph:withoutKnowledge(row.graph)}))};
  });
  api.get('/v1/automations/:id/bindings',{preHandler:read,schema:{params,querystring:empty}},request=>options.service.bindings(org(request),request.params.id));
  api.post('/v1/automations/:id/bindings',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:z.strictObject({expectedOwnerRevision:z.number().int().nonnegative(),expectedProfileRevision:z.number().int().positive().optional(),channelId:z.uuid(),version:z.number().int().positive().optional(),humanDestinationId:z.uuid().nullable().optional()})}},async(request,reply)=>reply.code(201).send(await options.service.bind(org(request),request.params.id,{expectedOwnerRevision:request.body.expectedOwnerRevision,...(request.body.expectedProfileRevision===undefined?{}:{expectedProfileRevision:request.body.expectedProfileRevision}),channelId:request.body.channelId,...(request.body.version===undefined?{}:{version:request.body.version}),...(request.body.humanDestinationId===undefined?{}:{humanDestinationId:request.body.humanDestinationId})})));
  api.patch('/v1/automations/:id/bindings/:bindingId',{preHandler:write,schema:{params:bindingParams,querystring:empty,body:z.strictObject({expectedOwnerRevision:z.number().int().nonnegative(),expectedProfileRevision:z.number().int().positive().optional(),status:z.enum(['ACTIVE','PAUSED','DISABLED']),revision:z.number().int().positive()})}},request=>options.service.setBindingStatus(org(request),request.params.bindingId,request.body,request.params.id));
  api.get('/v1/executions',{preHandler:read,schema:{querystring:AutomationExecutionQuerySchema}},request=>request.query.from&&request.query.to
    ?options.executions.list(org(request),request.query.automationId,request.query):options.executions.list(org(request),request.query.automationId));
  api.get('/v1/executions/:id',{preHandler:read,schema:{params,querystring:empty}},request=>options.executions.get(org(request),request.params.id));
  api.get('/v1/executions/:id/playground',{preHandler:write,schema:{params,querystring:empty}},request=>options.executions.playground(org(request),request.params.id));
  api.post('/v1/executions/:id/simulate',{preHandler:write,schema:{params,querystring:empty,body:SimulationInputSchema}},request=>options.executions.simulateHistorical(org(request),request.params.id,request.body));
  api.post('/v1/executions/:id/cancel',{preHandler:write,schema:{params,querystring:empty,body:empty}},request=>options.executions.cancel(org(request),request.params.id));
  api.post('/v1/executions/:id/retry',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:empty}},request=>options.executions.retry(org(request),request.params.id));
  api.post('/v1/executions/:id/reconcile',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:z.strictObject({outboxId:z.uuid(),outcome:z.enum(['CONFIRMED_SENT','CONFIRMED_NOT_SENT','UNRESOLVED']),evidenceCode:z.string().regex(/^[A-Z][A-Z0-9_]{2,79}$/),providerReference:z.string().max(300).optional()})}},request=>options.executions.reconcile(org(request),request.params.id,request.authentication!.actorId!,{outboxId:request.body.outboxId,outcome:request.body.outcome,evidenceCode:request.body.evidenceCode,...(request.body.providerReference===undefined?{}:{providerReference:request.body.providerReference})}));
  api.post('/v1/executions/:id/resume',{preHandler:write,schema:{params,headers:IdempotencyHeadersSchema,querystring:empty,body:z.strictObject({eventKey:z.string().min(1).max(300),text:z.string().max(4096).default('')})}},request=>options.executions.resume(org(request),request.params.id,request.body.eventKey,{text:request.body.text,eventType:'RESUME'}));
}
