import {CampaignIntentInputSchema,CampaignIntentResponseSchema,CampaignTransportSchema,CampaignReceiptSchema} from '../../modules/integrations/chatwoot-campaign-service.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ControlResourcesSchema, OnboardingListSchema, ProblemDetailsSchema } from '@jrc/contracts';
import { ControlContextSchema, ControlIdempotencyKeySchema, IssueControlCredentialSchema, IssuedControlCredentialSchema, OperatorGrantsSchema, PROBLEM_CONTENT_TYPE, OnboardingInputSchema, OnboardingOperationSchema, OnboardingRecoverySchema, ConnectionHealthSchema, ConnectionResponseSchema, InstanceMutationResponseSchema, ConfirmIdentitySchema, ControlAgentsSchema, PairOperationSchema } from '@jrc/contracts';
import { authenticateRequest, type AuthenticationOptions } from '../plugins/authentication.js';
import type { ChatwootControlAuth } from '../../modules/integrations/chatwoot-control-auth.js';
import { IntegrationError } from '../../modules/integrations/integration-error.js';
import { ChatwootError } from '../../modules/integrations/chatwoot-client.js';
import { tenantOperationalProblem } from '../../modules/tenancy/operational-limits.js';
import { IdempotencyConflictError } from '../../modules/instances/idempotency.js';
import type { OnboardingService } from '../../modules/integrations/chatwoot-onboarding.js';
import type { ChatwootControlService } from '../../modules/integrations/chatwoot-control-service.js';
import { InstanceServiceError } from '../../modules/instances/service.js';
import { OperatorGrantViewSchema } from '@jrc/contracts';
import { registerNicoTakeoverRoutes } from './nico-takeovers.js';
import { ControlRoutingQuerySchema, ControlRoutingContextSchema } from '@jrc/contracts';
import type { NicoTakeovers } from '../../modules/integrations/nico-takeover-types.js';
import { HistorySyncControlProgressSchema } from '@jrc/contracts';
import {LineCommand} from '../../modules/meta-onboarding/line-policy.js';
import type {createMetaLineService} from '../../modules/meta-onboarding/line-service.js';

export interface ChatwootControlRouteOptions extends AuthenticationOptions { metaLine?:ReturnType<typeof createMetaLineService>; service: ChatwootControlAuth; onboarding?: OnboardingService | undefined; facade?: ChatwootControlService | undefined; takeovers?: NicoTakeovers | undefined }
export async function registerChatwootControlRoutes(app: FastifyInstance, options: ChatwootControlRouteOptions) {
  app.decorateRequest('authentication', null);
  app.addHook('onRequest', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.setErrorHandler((error, request, reply) => {
    const operational = tenantOperationalProblem(error, request.id);
    const known = error instanceof IntegrationError || error instanceof IdempotencyConflictError || error instanceof InstanceServiceError;
    const candidate = error as { validation?: unknown; code?: string; statusCode?: number };
    const clientStatus=candidate.statusCode===400||candidate.statusCode===413||candidate.statusCode===415?candidate.statusCode:undefined;
    const status = operational?.status ?? (known ? error.status : candidate.validation || error instanceof z.ZodError ? 400 : clientStatus ?? (candidate.code === '23505' ? 409 : error instanceof ChatwootError ? 502 : 503));
    const code = operational?.code ?? (known || error instanceof ChatwootError ? error.code : clientStatus||status === 400 ? 'INVALID_REQUEST' : status === 409 ? 'CONTROL_RESOURCE_CONFLICT' : 'CONTROL_UNAVAILABLE');
    return reply.code(status).type(PROBLEM_CONTENT_TYPE).send({ type: 'about:blank', status, title: code, code, requestId: request.id });
  });
  const authentication = authenticateRequest(options);
  const feature = async () => { if (!options.service.enabled) throw new IntegrationError('CHATWOOT_CONTROL_DISABLED', 404); };
  const portal = async (req: FastifyRequest, _reply: FastifyReply) => {
    if (req.authentication?.kind !== 'JWT') throw new IntegrationError('CHATWOOT_CONTROL_FORBIDDEN', 403);
  };
  const empty = z.strictObject({});
  const mutationHeaders = z.object({ 'idempotency-key': ControlIdempotencyKeySchema }).passthrough();
  const read = [authentication, feature], manage = [authentication, feature, portal];
  registerNicoTakeoverRoutes(app, options.service, options.takeovers, read);
  app.get('/v1/integrations/chatwoot/control/context', {
    preHandler: read, schema: { querystring: empty, response: { 200: ControlContextSchema } },
  }, req => options.service.context(req.authentication!));
  const onboarding = () => { if (!options.onboarding) throw new IntegrationError('ONBOARDING_NOT_CONFIGURED', 503); return options.onboarding; };
  app.get('/v1/integrations/chatwoot/control/resources', {
    preHandler: read, schema: { querystring: empty, response: { 200: ControlResourcesSchema } },
  }, req => options.service.resources(req.authentication!));
  app.get('/v1/integrations/chatwoot/control/onboarding', {
    preHandler: read, schema: { querystring: z.strictObject({ includeHumanAttendance: z.literal('true').optional() }), response: { 200: OnboardingListSchema } },
  }, async req => onboarding().list(await options.service.authorize(req.authentication!, 'chatwoot:manage'),
    (req.query as { includeHumanAttendance?: string }).includeHumanAttendance === 'true'));
  const attributedActor = (req: FastifyRequest) => req.headers['x-jrc-external-actor'] === undefined ? undefined : z.string().regex(/^[A-Za-z0-9:_-]{1,80}$/).parse(req.headers['x-jrc-external-actor']);
  if(options.metaLine)app.post('/v1/integrations/chatwoot/control/meta-lines/:inboxId',{
    preHandler:read,bodyLimit:128*1024,schema:{querystring:empty,params:z.strictObject({inboxId:z.string().regex(/^[1-9][0-9]{0,14}$/)}),body:LineCommand},
  },async req=>{
    if(req.authentication?.kind!=='API_KEY')throw new IntegrationError('CHATWOOT_CONTROL_FORBIDDEN',403);
    const input=LineCommand.parse(req.body);
    const scope=input.action==='template'||input.action==='reply'?'chatwoot:manage':'chatwoot:read';
    const principal=await options.service.authorize(req.authentication,scope,undefined,attributedActor(req));
    return options.metaLine!(principal,Number((req.params as {inboxId:string}).inboxId),input);
  });
  const facade = () => { if (!options.facade) throw new IntegrationError('CHATWOOT_CONTROL_NOT_CONFIGURED', 503); return options.facade; };
  app.get('/v1/integrations/chatwoot/control/routing-context', {
    preHandler: read, schema: { querystring: ControlRoutingQuerySchema, response: { 200: ControlRoutingContextSchema } },
  }, async req => {
    if (req.authentication?.kind !== 'API_KEY') throw new IntegrationError('CHATWOOT_CONTROL_FORBIDDEN', 403);
    const input = ControlRoutingQuerySchema.parse(req.query);
    return facade().routingContext(await options.service.authorize(req.authentication, 'chatwoot:read'), input.integrationIds.split(','));
  });
  const connectionParams = z.strictObject({ integrationId: z.uuid() });
  const integrationId = (req: FastifyRequest) => (req.params as { integrationId: string }).integrationId;
  app.get('/v1/integrations/chatwoot/control/connections/:integrationId/campaign-transport', {
    preHandler:read,schema:{querystring:empty,params:connectionParams,response:{200:CampaignTransportSchema}},
  },async req=>facade().campaignTransport(await options.service.authorize(req.authentication!,'chatwoot:read',integrationId(req)),integrationId(req)));
  app.post('/v1/integrations/chatwoot/control/connections/:integrationId/campaign-intents', {
    preHandler:[...read,async req=>{
      if(req.authentication?.kind!=='API_KEY'||!req.authentication.scopes.includes('chatwoot:manage'))throw new IntegrationError('CHATWOOT_CONTROL_FORBIDDEN',403);
      z.string().regex(/^[1-9]\d{0,15}$/).parse(req.headers['x-jrc-external-actor']);
    }],schema:{querystring:empty,params:connectionParams,headers:z.object({'idempotency-key':ControlIdempotencyKeySchema,'x-jrc-external-actor':z.string().regex(/^[1-9]\d{0,15}$/)}).passthrough(),body:CampaignIntentInputSchema,response:{200:CampaignIntentResponseSchema,201:CampaignIntentResponseSchema}},
  },async(req,reply)=>{
    const p=await options.service.authorize(req.authentication!,'chatwoot:manage',integrationId(req),attributedActor(req));
    const result=await facade().reserveCampaignIntent(p,integrationId(req),CampaignIntentInputSchema.parse(req.body),String(req.headers['idempotency-key']));
    return reply.code(result.replayed?200:201).send(result);
  });
  app.get('/v1/integrations/chatwoot/control/connections/:integrationId/conversations/:conversationId/campaign-messages/:messageId', {
    preHandler:read,schema:{querystring:empty,params:z.strictObject({integrationId:z.uuid(),conversationId:z.coerce.number().int().positive(),messageId:z.coerce.number().int().positive()}),response:{200:CampaignReceiptSchema}},
  },async req=>{
    const p=req.params as {integrationId:string;conversationId:number;messageId:number};
    return facade().campaignReceipt(await options.service.authorize(req.authentication!,'chatwoot:read',p.integrationId),p.integrationId,p.conversationId,p.messageId);
  });
  app.get('/v1/integrations/chatwoot/control/connections/:integrationId/status', {
    preHandler: read, schema: { querystring: empty, params: connectionParams, response: { 200: ConnectionHealthSchema } },
  }, async req => facade().status(await options.service.authorize(req.authentication!, 'chatwoot:read', integrationId(req)), integrationId(req)));
  app.get('/v1/integrations/chatwoot/control/connections/:integrationId/history-sync/v2/progress',{
    preHandler:read,schema:{params:connectionParams,querystring:empty,response:{200:HistorySyncControlProgressSchema}},
  },async req=>facade().historyProgress(await options.service.authorize(req.authentication!,'chatwoot:read',integrationId(req)),integrationId(req)));
  app.get('/v1/integrations/chatwoot/control/connections/:integrationId/pair-operations/:operationId', {
    preHandler: read, schema: { querystring: empty, params: z.strictObject({ integrationId: z.uuid(), operationId: z.uuid() }),
      response: { 200: PairOperationSchema, 409: ProblemDetailsSchema } },
  }, async req => {
    const { integrationId: id, operationId } = req.params as { integrationId: string; operationId: string };
    const principal = await options.service.authorize(req.authentication!, 'chatwoot:pair', id);
    return facade().pairOperation(principal, id, operationId);
  });
  app.post('/v1/integrations/chatwoot/control/connections/:integrationId/pair', {
    preHandler: read, schema: { querystring: empty, params: connectionParams, headers: mutationHeaders, body: empty, response: { 200: ConnectionResponseSchema, 202: ConnectionResponseSchema } },
  }, async (req, reply) => {
    const p = await options.service.authorize(req.authentication!, 'chatwoot:pair', integrationId(req), attributedActor(req));
    const result = await facade().pair(p, integrationId(req), String(req.headers['idempotency-key']));
    return reply.code(result.pending && result.action.type === 'NONE' && result.action.reason === 'CONNECTION_PENDING' ? 202 : 200).send(result);
  });
  app.post('/v1/integrations/chatwoot/control/connections/:integrationId/disconnect', {
    preHandler: read, schema: { querystring: empty, params: connectionParams, headers: mutationHeaders, body: empty, response: { 200: InstanceMutationResponseSchema, 202: InstanceMutationResponseSchema } },
  }, async (req, reply) => {
    const p = await options.service.authorize(req.authentication!, 'chatwoot:disconnect', integrationId(req), attributedActor(req));
    const result = await facade().disconnect(p, integrationId(req), String(req.headers['idempotency-key']));
    return reply.code(result.pending ? 202 : 200).send(result);
  });
  app.post('/v1/integrations/chatwoot/control/connections/:integrationId/confirm-identity', {
    preHandler: read, schema: { querystring: empty, params: connectionParams, headers: mutationHeaders, body: ConfirmIdentitySchema, response: { 200: z.strictObject({ ok: z.literal(true) }) } },
  }, async req => facade().confirmIdentity(await options.service.authorize(req.authentication!, 'chatwoot:manage', integrationId(req), attributedActor(req)), integrationId(req), ConfirmIdentitySchema.parse(req.body).observedRevision, String(req.headers['idempotency-key'])));
  app.put('/v1/integrations/chatwoot/control/connections/:integrationId/agents', {
    preHandler: read, schema: { querystring: empty, params: connectionParams, headers: mutationHeaders, body: ControlAgentsSchema, response: { 200: z.strictObject({ ok: z.literal(true) }) } },
  }, async req => facade().agents(await options.service.authorize(req.authentication!, 'chatwoot:manage', integrationId(req), attributedActor(req)), integrationId(req), ControlAgentsSchema.parse(req.body).agentIds, String(req.headers['idempotency-key'])));
  app.post('/v1/integrations/chatwoot/control/onboarding', {
    preHandler: read, schema: { querystring: empty, headers: mutationHeaders, body: OnboardingInputSchema, response: { 202: OnboardingOperationSchema } },
  }, async (req, reply) => {
    const principal = await options.service.authorize(req.authentication!, 'chatwoot:manage', undefined, attributedActor(req));
    return reply.code(202).send(await onboarding().start(principal, OnboardingInputSchema.parse(req.body), String(req.headers['idempotency-key'])));
  });
  app.get('/v1/integrations/chatwoot/control/onboarding/:operationId', {
    preHandler: read, schema: { querystring: empty, params: z.strictObject({ operationId: z.uuid() }), response: { 200: OnboardingOperationSchema } },
  }, async req => onboarding().get(await options.service.authorize(req.authentication!, 'chatwoot:read'), (req.params as { operationId: string }).operationId));
  app.post('/v1/integrations/chatwoot/control/onboarding/:operationId/recover', {
    preHandler: read, schema: { querystring: empty, headers: mutationHeaders, params: z.strictObject({ operationId: z.uuid() }), body: OnboardingRecoverySchema, response: { 202: OnboardingOperationSchema } },
  }, async (req, reply) => {
    const principal = await options.service.authorize(req.authentication!, 'chatwoot:manage', undefined, attributedActor(req));
    return reply.code(202).send(await onboarding().recover(principal, (req.params as { operationId: string }).operationId, OnboardingRecoverySchema.parse(req.body).action, String(req.headers['idempotency-key'])));
  });
  app.post('/v1/integrations/chatwoot/control-credentials', {
    preHandler: manage, schema: { querystring: empty, headers: mutationHeaders, body: IssueControlCredentialSchema, response: { 201: IssuedControlCredentialSchema } },
  }, async (req, reply) => reply.code(201).send(await options.service.issueCredential(req.authentication!, IssueControlCredentialSchema.parse(req.body), String(req.headers['idempotency-key']))));
  app.get('/v1/integrations/chatwoot/connections/:id/operator-grants', {
    preHandler: manage, schema: { querystring: empty, params: z.strictObject({ id: z.uuid() }), response: { 200: OperatorGrantViewSchema } },
  }, req => options.service.operatorGrants(req.authentication!, (req.params as { id: string }).id));
  app.put('/v1/integrations/chatwoot/connections/:id/operator-grants', {
    preHandler: manage, schema: { querystring: empty, headers: mutationHeaders, params: z.strictObject({ id: z.uuid() }), body: OperatorGrantsSchema, response: { 200: z.strictObject({ ok: z.literal(true) }) } },
  }, req => options.service.setOperatorGrants(req.authentication!, (req.params as { id: string }).id, OperatorGrantsSchema.parse(req.body), String(req.headers['idempotency-key'])));
}
