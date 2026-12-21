import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { DatabaseError } from "pg";
import {createHash} from 'node:crypto';
import {OriginReceiptError,type OriginReceiptInput} from '../../modules/messaging/origin-receipt.js';
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  BindChatwootAccountSchema,
  ChatwootStatusSchema,
  ConnectChatwootSchema,
  IntegrationJobsQuerySchema,
  IntegrationJobsSchema,
  IntegrationDeliverySummarySchema,
  ReconcileIntegrationJobSchema,
  MessagingChannelViewSchema,
  IdempotencyHeadersSchema,
  PROBLEM_CONTENT_TYPE,
  ProblemDetailsSchema,
  DestinationRequestSchema,
  ChatwootDestinationSchema,
  attendanceCatalogSchema,
} from "@jrc/contracts";
import { ChatwootDestinationError } from '../../modules/integrations/chatwoot-destination.js';
import {
  authenticateRequest,
  type AuthenticationOptions,
} from "../plugins/authentication.js";
import type { Role } from "../plugins/authorization.js";
import { ChatwootError } from "../../modules/integrations/chatwoot-client.js";
import {
  IntegrationError,
  type ChatwootService,
} from "../../modules/integrations/chatwoot-service.js";
import { tenantOperationalProblem } from "../../modules/tenancy/operational-limits.js";
import type { createQrMessagingService } from "../../modules/messaging/qr-service.js";

export interface IntegrationRouteOptions extends AuthenticationOptions {
  service?: ChatwootService | undefined;
  qr?: ReturnType<typeof createQrMessagingService> | undefined;
  resolveCurrentRole(userId: string, org: string): Promise<Role | null>;
}
const params = z.strictObject({ id: z.uuid() }),
  empty = z.strictObject({});
const agentInboxQuery = z.strictObject({ expectedInboxId: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() });
const org = (request: FastifyRequest) => request.authentication!.organizationId;
const actor = (request: FastifyRequest) =>
  request.authentication!.actorId ?? undefined;

// Only constant domain codes enter logs. A batch may contain valid messages without a durable receipt.
const qrIngressStatuses = new Map<string, number>([
  ['QR_CONNECTION_TIMESTAMP_INVALID', 422],
  ['QR_HISTORY_ID_CONFLICT', 409],
  ['GROUP_INGRESS_CUSTODY_CHANGED', 409],
  ['HISTORY_SYNC_SCOPE_CHANGED', 409],
  ['EVOLUTION_ENGINE_DISABLED', 409],
  ['QR_ADMISSION_BUSY', 503],
  ['QR_HISTORY_ACK_PENDING', 503],
  ['QR_IDENTITY_BACKLOG_FULL', 503],
  ['QR_HISTORY_CONTENT_UNSUPPORTED', 503],
  ['QR_CONTENT_UNSUPPORTED', 503],
  ['QR_EVENT_INVALID', 503],
  ['QR_HISTORY_EVENT_INVALID', 503],
  ['QR_HISTORY_BATCH_LIMIT', 503],
  ['QR_INSTANCE_MISMATCH', 503],
  ['GROUP_IDENTITY_REQUIRED', 503],
  ['GROUP_RUNTIME_UNAVAILABLE', 503],
  ['ORIGIN_RECEIPT_UNAVAILABLE', 503],
]);

const qrDatabaseFailures = new Map([
  ['57014', 'DB_QUERY_CANCELLED'],
  ['55P03', 'DB_LOCK_UNAVAILABLE'],
  ['40P01', 'DB_TRANSACTION_CONFLICT'],
  ['40001', 'DB_TRANSACTION_CONFLICT'],
  ['08000', 'DB_CONNECTION_FAILURE'],
  ['08001', 'DB_CONNECTION_FAILURE'],
  ['08003', 'DB_CONNECTION_FAILURE'],
  ['08006', 'DB_CONNECTION_FAILURE'],
  ['53300', 'DB_CONNECTION_LIMIT'],
  ['57P03', 'DB_CONNECTION_FAILURE'],
  ['57P01', 'DB_ADMIN_SHUTDOWN'],
  ['57P02', 'DB_CRASH_SHUTDOWN'],
  ['08007', 'DB_TRANSACTION_OUTCOME_UNKNOWN'],
  ['25P03', 'DB_IDLE_TRANSACTION_TIMEOUT'],
]);

function qrIngressFailure(error: unknown): {failureCode: string; sqlState?: string} {
  if (error instanceof DatabaseError && error.code) {
    const failureCode = qrDatabaseFailures.get(error.code);
    if (failureCode) return {failureCode, sqlState: error.code};
  }
  // pg-pool emits this exact Error without a code when an enqueued connect expires.
  if (error instanceof Error && error.message === 'timeout exceeded when trying to connect') {
    return {failureCode: 'DB_POOL_ACQUIRE_TIMEOUT'};
  }
  if (error instanceof Error && error.message === 'Connection terminated due to connection timeout') {
    return {failureCode: 'DB_CONNECT_TIMEOUT'};
  }
  return {failureCode: 'UNCLASSIFIED'};
}

export async function registerIntegrationRoutes(
  app: FastifyInstance,
  options: IntegrationRouteOptions,
): Promise<void> {
  app.decorateRequest("authentication", null);
  app.setErrorHandler((error, request, reply) => {
    const operational = tenantOperationalProblem(error, request.id);
    if (operational)
      return reply
        .code(operational.status)
        .type(PROBLEM_CONTENT_TYPE)
        .send(operational);
    const qrRoute = request.routeOptions.url === '/v1/webhooks/whatsapp/:id';
    const reason = qrRoute && error instanceof Error ? error.message : '';
    const qrStatus = qrIngressStatuses.get(reason);
    if (qrStatus !== undefined && qrStatus < 500) error = new IntegrationError(reason, qrStatus);
    const candidate = error as {
      validation?: unknown;
      code?: string;
      status?: number;
      statusCode?: number;
    };
    const status =
      error instanceof IntegrationError || error instanceof ChatwootDestinationError || error instanceof OriginReceiptError
        ? error.status
        : candidate.validation || error instanceof z.ZodError
          ? 400
          : candidate.code === "23505"
            ? 409
            : error instanceof ChatwootError
              ? 502
              : [400, 401, 403, 413, 415].includes(
                    candidate.statusCode ?? candidate.status ?? 0,
                  )
                ? (candidate.statusCode ?? candidate.status)!
                : 503;
    const code =
      error instanceof IntegrationError || error instanceof ChatwootError || error instanceof ChatwootDestinationError || error instanceof OriginReceiptError
        ? error.code
        : candidate.code === "23505"
          ? "INTEGRATION_ALREADY_BOUND"
          : status === 400
            ? "INVALID_REQUEST"
            : status === 401
              ? "INVALID_WEBHOOK_SIGNATURE"
              : "INTEGRATION_UNAVAILABLE";
    if (qrRoute && (qrStatus !== undefined || status === 503)) {
      const channel = params.safeParse(request.params);
      request.log.warn({
        channelId: channel.success ? channel.data.id : undefined,
        ...(qrStatus !== undefined ? {failureCode: reason} : qrIngressFailure(error)),
        statusCode: status,
        elapsedMs: reply.elapsedTime,
      }, 'QR webhook refused');
    }
    return reply.code(status).type(PROBLEM_CONTENT_TYPE).send({
      type: "about:blank",
      title: code,
      status,
      code,
      requestId: request.id,
    });
  });
  const service = () => {
    if (!options.service)
      throw new IntegrationError("CHATWOOT_NOT_CONFIGURED", 503);
    return options.service;
  };
  const guard =
    (write: boolean) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      const a = request.authentication;
      const role =
        a?.kind === "JWT"
          ? await options.resolveCurrentRole(a.actorId, a.organizationId)
          : null;
      if (!role || (write && !["OWNER", "ADMIN"].includes(role)))
        return reply.code(403).type(PROBLEM_CONTENT_TYPE).send({
          type: "about:blank",
          title: "Forbidden",
          status: 403,
          code: "FORBIDDEN",
          requestId: request.id,
        });
    };
  const read = [authenticateRequest(options), guard(false)],
    write = [authenticateRequest(options), guard(true)];
  const api = app.withTypeProvider<ZodTypeProvider>();
  const partnerActivationGuard = async (request: FastifyRequest, reply: FastifyReply) => {
    const principal = request.authentication;
    if (principal?.kind === 'API_KEY' && ['instances:write','messaging:send'].every(scope => principal.scopes.includes(scope))) return;
    return reply.code(403).type(PROBLEM_CONTENT_TYPE).send({type:'about:blank',title:'Forbidden',status:403,code:'FORBIDDEN',requestId:request.id});
  };
  api.post('/v1/messaging/instances/:id/partner-activate', {
    preHandler: [authenticateRequest(options), partnerActivationGuard],
    schema: {params, querystring:empty, body:empty, headers:IdempotencyHeadersSchema,
      response:{200:MessagingChannelViewSchema,400:ProblemDetailsSchema,401:ProblemDetailsSchema,403:ProblemDetailsSchema,
        404:ProblemDetailsSchema,409:ProblemDetailsSchema,413:ProblemDetailsSchema,415:ProblemDetailsSchema,
        422:ProblemDetailsSchema,429:ProblemDetailsSchema,500:ProblemDetailsSchema,502:ProblemDetailsSchema,503:ProblemDetailsSchema}},
  }, async (request,reply) => {
    reply.header('Cache-Control','no-store');
    if (!options.qr) throw new IntegrationError('QR_NOT_CONFIGURED',503);
    const channel = await options.qr.activate(org(request),request.params.id);
    return {...channel,instanceId:request.params.id};
  });
  api.get('/v1/integrations/chatwoot/connections/:id/attendance-catalog',{
    preHandler:write,schema:{params,querystring:empty,response:{200:attendanceCatalogSchema}},
  },async(request,reply)=>{
    reply.header('Cache-Control','no-store');
    return service().attendanceCatalog(org(request),request.params.id);
  });
  api.get('/v1/integrations/chatwoot/destination', {
    preHandler: read, schema: { querystring: empty, response: { 200: ChatwootDestinationSchema.nullable() } },
  }, async request => (await service().destinations.get(org(request))) ?? null);
  api.put('/v1/integrations/chatwoot/destination', {
    preHandler: write, schema: { querystring: empty, body: DestinationRequestSchema, response: { 200: ChatwootDestinationSchema } },
  }, request => service().destinations.request(org(request), request.body));
  api.post(
    "/v1/integrations/chatwoot/connections/:id/retry",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: z.strictObject({
          replaceExistingWebhook: z.boolean().default(false),
        }),
        response: { 200: ChatwootStatusSchema },
      },
    },
    (request) =>
      service().retryConnection(
        org(request),
        request.params.id,
        request.body.replaceExistingWebhook,
        actor(request),
      ),
  );
  api.post(
    "/v1/integrations/chatwoot/jobs/:id/reconcile",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: ReconcileIntegrationJobSchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (request) =>
      service().reconcileJob(
        org(request),
        request.params.id,
        request.body.reason,
        request.body.remoteId,
        actor(request),
      ),
  );
  api.get(
    "/v1/integrations/chatwoot/sources",
    { preHandler: write, schema: { querystring: empty } },
    (request) => service().sources(org(request)),
  );
  api.get(
    "/v1/integrations/chatwoot",
    {
      preHandler: read,
      schema: { querystring: empty, response: { 200: ChatwootStatusSchema } },
    },
    (request) =>
      options.service
        ? options.service.status(org(request))
        : {
            configured: false,
            baseUrl: null,
            provisioningAvailable: false,
            account: null,
            connections: [],
            jobs: {},
          },
  );
  api.put(
    "/v1/integrations/chatwoot/account",
    {
      preHandler: write,
      schema: {
        querystring: empty,
        body: BindChatwootAccountSchema,
        response: { 200: ChatwootStatusSchema },
      },
    },
    (request) =>
      service().bindAccount(org(request), request.body, actor(request)),
  );
  api.get(
    "/v1/integrations/chatwoot/inboxes",
    {
      preHandler: write,
      schema: {
        querystring: empty,
        response: {
          200: z.object({
            data: z.array(
              z.object({
                id: z.number().int(),
                name: z.string(),
                hasWebhook: z.boolean(),
              }),
            ),
          }),
        },
      },
    },
    (request) => service().inboxes(org(request)),
  );
  api.post(
    "/v1/integrations/chatwoot/connections",
    {
      preHandler: write,
      schema: {
        querystring: empty,
        body: ConnectChatwootSchema,
        response: { 200: ChatwootStatusSchema },
      },
    },
    (request) => service().connect(org(request), request.body, actor(request), request.authentication!),
  );
  api.get(
    "/v1/integrations/chatwoot/connections/:id/agents",
    { preHandler: write, schema: { params, querystring: agentInboxQuery } },
    (request) => service().agents(org(request), request.params.id, request.query.expectedInboxId),
  );
  api.post(
    "/v1/integrations/chatwoot/connections/:id/agents",
    {
      preHandler: write,
      schema: {
        params,
        querystring: agentInboxQuery,
        body: z.strictObject({
          userIds: z.array(z.number().int().positive()).min(1).max(100),
        }),
      },
    },
    (request) =>
      service().addAgents(
        org(request),
        request.params.id,
        request.body.userIds,
        actor(request),
        async () => {
          const identity = request.authentication;
          const role = identity?.kind === 'JWT' ? await options.resolveCurrentRole(identity.actorId, identity.organizationId) : null;
          if (!role || !['OWNER', 'ADMIN'].includes(role)) throw new IntegrationError('CHATWOOT_CONTROL_FORBIDDEN', 403);
        },
        request.query.expectedInboxId,
      ),
  );
  api.post(
    "/v1/integrations/chatwoot/connections/:id/reconcile",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: empty,
        response: { 200: ChatwootStatusSchema },
      },
    },
    (request) => service().reconcileConnection(org(request), request.params.id),
  );
  api.delete('/v1/integrations/chatwoot/connections/:id',{preHandler:write,schema:{params,querystring:empty}},request=>service().removeUnusedConnection(org(request),request.params.id,actor(request)));
  api.patch(
    "/v1/integrations/chatwoot/connections/:id",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: z.strictObject({ enabled: z.boolean() }),
        response: { 200: ChatwootStatusSchema },
      },
    },
    (request) =>
      service().setEnabled(
        org(request),
        request.params.id,
        request.body.enabled,
        actor(request),
      ),
  );
  api.get('/v1/integrations/chatwoot/jobs/summary',{
    preHandler:read,schema:{querystring:empty,response:{200:IntegrationDeliverySummarySchema}},
  },request=>service().jobsSummary(org(request)));
  api.get(
    "/v1/integrations/chatwoot/jobs",
    {
      preHandler: read,
      schema: { querystring: IntegrationJobsQuerySchema, response: { 200: IntegrationJobsSchema } },
    },
    (request) => {
      const { searchId } = request.query;
      return searchId ? service().jobs(org(request), searchId) : service().jobs(org(request));
    },
  );
  api.post(
    "/v1/integrations/chatwoot/jobs/:id/retry",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: z.strictObject({ reason: z.string().trim().min(5).max(500) }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    (request) =>
      service().retryJob(
        org(request),
        request.params.id,
        request.body.reason,
        actor(request),
      ),
  );
  api.post(
    "/v1/messaging/instances/:id/activate",
    {
      preHandler: write,
      schema: {
        params,
        querystring: empty,
        body: empty,
        response: { 200: MessagingChannelViewSchema },
      },
    },
    (request) => {
      if (!options.qr) throw new IntegrationError("QR_NOT_CONFIGURED", 503);
      return options.qr.activate(org(request), request.params.id);
    },
  );
  if (options.qr) await app.register(async scope=>{
    // This map belongs only to this route instance. No completed receipt,
    // bearer or payload is cached. Different bytes must reach the SQL fence.
    type Admission = ReturnType<ReturnType<typeof createQrMessagingService>['ingest']>;
    const inFlight = new Map<string,Admission>();
    // Isolated parser keeps exact bytes for the opt-in receipt hash without changing other APIs.
    scope.addContentTypeParser('application/json',{parseAs:'buffer',bodyLimit:1_048_576},(_request,body,done)=>done(null,body));
    scope.withTypeProvider<ZodTypeProvider>().post(
      "/v1/webhooks/whatsapp/:id",
      { bodyLimit: 1_048_576, schema: {
        description:'Authenticated QR transport ingress. Optional origin-receipt headers require one individual TEXT projection; ACK means durable Broker custody, not WhatsApp delivery. Both headers are required together; SHA256 covers the exact UTF-8 JSON request bytes. Legacy callers retain their accepted response.',
        params, querystring: empty,
        headers:z.looseObject({authorization:z.string().optional(),'x-jrc-origin-event-id':z.uuid().optional(),
          'x-jrc-origin-content-sha256':z.string().regex(/^[a-f0-9]{64}$/u).optional()}),
        response:{200:z.union([z.strictObject({status:z.enum(['accepted','duplicate']),sourceEventId:z.uuid(),durablyAccepted:z.literal(true)}),
          z.strictObject({status:z.literal('accepted')})]),400:ProblemDetailsSchema,401:ProblemDetailsSchema,409:ProblemDetailsSchema,
          413:ProblemDetailsSchema,415:ProblemDetailsSchema,422:ProblemDetailsSchema,503:ProblemDetailsSchema},
      } },
      async (request, reply) => {
        reply.header('Cache-Control','no-store');
        if(!Buffer.isBuffer(request.body))throw new OriginReceiptError('ORIGIN_PAYLOAD_INVALID',400);
        let payload:unknown;
        try{payload=JSON.parse(request.body.toString('utf8'));}catch{throw new OriginReceiptError('ORIGIN_PAYLOAD_INVALID',400);}
        const eventId=request.headers['x-jrc-origin-event-id'],digest=request.headers['x-jrc-origin-content-sha256'];
        let metadata:OriginReceiptInput|undefined;
        if(eventId!==undefined||digest!==undefined){
          if(typeof eventId!=='string'||!z.uuid().safeParse(eventId).success||typeof digest!=='string'||!/^[a-f0-9]{64}$/u.test(digest)
            ||createHash('sha256').update(request.body).digest('hex')!==digest)throw new OriginReceiptError('ORIGIN_RECEIPT_INVALID',400);
          metadata={sourceEventId:eventId,contentSha256:digest};
        }
        const authorization=typeof request.headers.authorization==='string'?request.headers.authorization:undefined;
        const key=metadata&&authorization ? createHash('sha256')
          .update(JSON.stringify([request.params.id,metadata.sourceEventId,metadata.contentSha256,authorization]))
          .digest('hex') : undefined;
        const pending=key?inFlight.get(key):undefined;
        const admission=pending??options.qr!.ingest(request.params.id,authorization,payload,metadata);
        if(key&&!pending)inFlight.set(key,admission);
        let receipt:Awaited<Admission>;
        try {
          receipt=await admission;
        } finally {
          if(key&&!pending)inFlight.delete(key);
        }
        if(metadata){
          if(!receipt||receipt.sourceEventId!==metadata.sourceEventId||receipt.durablyAccepted!==true)
            throw new OriginReceiptError('ORIGIN_RECEIPT_UNAVAILABLE',503);
          return reply.code(200).send(pending?{...receipt,status:'duplicate'}:receipt);
        }
        return reply.code(200).send({ status: "accepted" });
      },
    );
  });
  if (options.service)
    await app.register(async (scope) => {
      scope.addContentTypeParser(
        "application/json",
        { parseAs: "buffer", bodyLimit: 1_048_576 },
        (_request, body, done) => done(null, body),
      );
      scope.post<{ Params: { id: string }; Body: Buffer }>(
        "/v1/integrations/chatwoot/:id/events",
        async (request, reply) => {
          const id = z.uuid().parse(request.params.id);
          if (!Buffer.isBuffer(request.body))
            throw new IntegrationError("INVALID_WEBHOOK_PAYLOAD", 400);
          const timestamp = request.headers["x-chatwoot-timestamp"],
            signature = request.headers["x-chatwoot-signature"];
          await options.service!.ingest(
            id,
            request.body,
            typeof timestamp === "string" ? timestamp : undefined,
            typeof signature === "string" ? signature : undefined,
          );
          return reply.code(200).send({ status: "accepted" });
        },
      );
    });
}
