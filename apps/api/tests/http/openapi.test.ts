import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { buildApp } from '../../src/app.js';
import {
  createOpenApiDocument,
  serializeOpenApiDocument,
} from '../../src/http/openapi.js';

const EXPECTED_OPERATIONS = [
  'GET /v1/automations/authors',
  'PUT /v1/automations/authors',
  'GET /v1/automations/ligo/history',
  'POST /v1/automations/ligo/import',
  'GET /v1/guided-setups/availability',
  'GET /v1/guided-setups',
  'POST /v1/guided-setups',
  'GET /v1/guided-setups/{id}',
  'PUT /v1/guided-setups/{id}',
  'POST /v1/guided-setups/{id}/cancel',
  'POST /v1/guided-setups/{id}/check',
  'POST /v1/guided-setups/{id}/package-bindings',
  'POST /v1/guided-setups/{id}/test',
  'POST /v1/guided-setups/{id}/proof',
  'POST /v1/guided-setups/{id}/activate',
  'POST /v1/guided-setups/{id}/reconcile',
  'POST /v1/guided-setups/{id}/deactivate',
  'POST /v1/automation-packages/preview',
  'POST /v1/automation-packages',
  'GET /v1/automation-packages/{id}',
  'POST /v1/automation-packages/{id}/publish',
  'GET /v1/automations/{id}/package',

  'GET /v1/executions/{id}/playground',
  'POST /v1/executions/{id}/simulate',
  'GET /v1/delegated-flows/{id}/executions',
  'GET /v1/delegated-flows/{id}/executions/{executionId}',
  'POST /v1/webhooks/whatsapp/{id}',
  'POST /v1/media-custody/receipts',
  'GET /v1/media-custody/receipts/{id}',
  'GET /v1/media-custody/receipts/{id}/retention',
  'POST /v1/partner-webhook-deliveries/{id}/replay',
  'GET /v1/partner-webhook-delivery-stats',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/campaign-transport',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/campaign-intents',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{conversationId}/campaign-messages/{messageId}',
  'POST /v1/messaging/channels/{id}/partner-text',
  'POST /v1/messaging/channels/{id}/media',
  'GET /v1/messaging/channels/{id}/media/{mediaId}',
  'POST /v1/messaging/channels/{id}/partner-media',
  'POST /v1/messaging/instances/{id}/partner-activate',
  'GET /v1/partner-webhooks', 'POST /v1/partner-webhooks', 'DELETE /v1/partner-webhooks/{id}',
  'GET /v1/partner-events', 'GET /v1/partner-webhook-deliveries',
  'GET /v1/channels/{id}/history-import/capability',
  'POST /v1/channels/{id}/history-import',
  'GET /v1/channels/{id}/history-import/by-request/{requestId}',
  'GET /v1/channels/{id}/history-import/{operationId}',
  'POST /v1/channels/{id}/history-import/{operationId}/advance',
  'POST /v1/channels/{id}/history-import/{operationId}/cancel',
  'GET /v1/integrations/chatwoot/jobs/summary',
  'GET /v1/platform/organizations/{id}/chatwoot/jobs/summary',
  'GET /v1/automations/{id}/resource-channels',
  'GET /v1/automations/{id}/channels/{channelId}/action-catalog',
  'GET /v1/automations/{id}/channels/{channelId}/box-routing',
  'PUT /v1/automations/{id}/channels/{channelId}/box-routing',
  'POST /v1/automations/{id}/channels/{channelId}/action-resources',
  'GET /v1/automations/{id}/channels/{channelId}/media',
  'POST /v1/automations/{id}/channels/{channelId}/media',
  'POST /v1/automations/{id}/channels/{channelId}/media/{mediaId}/revoke',
  'GET /v1/delegated-flows/{id}/resource-channels',
  'GET /v1/delegated-flows/{id}/channels/{channelId}/box-routing',
  'PUT /v1/delegated-flows/{id}/channels/{channelId}/box-routing',
  'GET /v1/delegated-flows/{id}/channels/{channelId}/action-catalog',
  'POST /v1/delegated-flows/{id}/channels/{channelId}/action-resources',
  'GET /v1/delegated-flows/{id}/channels/{channelId}/media',
  'POST /v1/delegated-flows/{id}/channels/{channelId}/media/{mediaId}/revoke',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}/attendance',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}/takeovers',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}/takeovers/cancel',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}/takeovers/{takeoverId}',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}/takeovers/{takeoverId}/complete',
  "POST /v1/flow-delegations/native-cutovers/{id}/reopen-proof",
  "DELETE /v1/flow-delegations/native-credentials/{id}",
  "DELETE /v1/flow-delegations/native-installation-grants/{id}",
  "DELETE /v1/flow-delegations/native-installations/{id}",
  "DELETE /v1/flow-delegations/native-registration-challenges/{id}",
  "DELETE /v1/flow-delegations/native-registrations/{id}",
  "DELETE /v1/flow-delegations/native-sessions/{id}",
  "DELETE /v1/flow-delegations/sessions/{id}",
  "GET /v1/automations/{id}/ai-credentials",
  "GET /v1/delegated-flows",
  "GET /v1/delegated-flows/integrations/{integrationId}/cutover",
  "GET /v1/delegated-flows/nodes",
  "GET /v1/delegated-flows/status",
  "GET /v1/delegated-flows/targets",
  "GET /v1/delegated-flows/{id}",
  "GET /v1/delegated-flows/{id}/ai-credentials",
  "GET /v1/delegated-flows/{id}/channels/{targetId}/local-attendance-catalog",
  "GET /v1/delegated-flows/{id}/handoff-connections",
  "GET /v1/delegated-flows/{id}/http-credentials",
  "GET /v1/delegated-flows/{id}/integrations/{targetId}/attendance-catalog",
  "GET /v1/delegated-flows/{id}/local-handoff-channels",
  "GET /v1/delegated-flows/{id}/scope",
  "GET /v1/delegated-flows/{id}/subflow-catalog",
  "GET /v1/delegated-flows/{id}/versions",
  "GET /v1/delegated-flows/{id}/versions-page",
  "GET /v1/flow-delegations/native-context",
  "GET /v1/flow-delegations/native-registration-challenges/{id}",
  "GET /v1/flow-delegations/targets",
  "POST /v1/delegated-flows",
  "POST /v1/delegated-flows/import-preview",
  "POST /v1/delegated-flows/integrations/{integrationId}/cutover/prepare",
  "POST /v1/delegated-flows/integrations/{integrationId}/cutover/reconcile",
  "POST /v1/delegated-flows/{id}/bindings",
  "POST /v1/delegated-flows/{id}/channels/{channelId}/media",
  "POST /v1/delegated-flows/{id}/publish",
  "POST /v1/delegated-flows/{id}/simulate",
  "POST /v1/delegated-flows/{id}/validate",
  "POST /v1/flow-delegations/executor-profiles",
  "POST /v1/flow-delegations/native-credentials",
  "POST /v1/flow-delegations/native-installation-grants",
  "POST /v1/flow-delegations/native-installation-grants/{id}/claim",
  "POST /v1/flow-delegations/native-installations/{id}/renew",
  "POST /v1/flow-delegations/native-registration-challenges",
  "POST /v1/flow-delegations/native-registrations",
  "POST /v1/flow-delegations/native-sessions",
  "POST /v1/flow-delegations/sessions",
  "PUT /v1/credentials/{id}/ai-policy",
  "PUT /v1/delegated-flows/{id}",
  "PUT /v1/flow-delegations/member-grants",
  'GET /v1/channels/{id}/whatsapp-group-automation','PUT /v1/channels/{id}/whatsapp-group-automation',
  'POST /v1/channels/{id}/whatsapp-group-automation/pause','POST /v1/channels/{id}/whatsapp-group-automation/resume',
  'POST /v1/channels/{id}/whatsapp-group-automation/dispatch-attempts/{attemptId}/abandon',
  'POST /v1/channels/{id}/whatsapp-group-automation/observations/{observationId}/abandon',
  'GET /v1/channels/central/inboxes', 'GET /v1/channels/central/inboxes/{inboxId}/preview',
  'GET /v1/channels/central/operations/{operationId}', 'GET /v1/channels/central/operations/by-key/{key}',
  'GET /v1/channels/{id}/central-operation', 'POST /v1/channels/central/operations/{operationId}/advance',
  'POST /v1/channels/central/operations/{operationId}/rollback', 'POST /v1/channels/central/operations/{operationId}/cancel',
  'GET /v1/channels/{id}/operation-profile',
  'GET /v1/messaging/conversations/{id}',
  'GET /v1/messaging/conversations/{id}/qr-outbound-observations',
  'GET /v1/channels/{id}/whatsapp-groups',
  'GET /v1/channels/{id}/whatsapp-group-events-configuration',
  'POST /v1/channels/{id}/whatsapp-groups/refresh',
  'PUT /v1/channels/{id}/whatsapp-groups/selection',
  'GET /v1/messaging/conversations/{id}/qr-dispatch-attempts',
  'POST /v1/messaging/qr-outbound-observations/{id}/abandon',
  'POST /v1/messaging/qr-dispatch-attempts/{id}/abandon',
  'GET /v1/attendance/local-channels',
  'GET /v1/attendance/local-channels/{channelId}/catalog',
  'GET /v1/attendance/local-channels/{channelId}/queue',
  'GET /v1/attendance/local-teams',
  'POST /v1/attendance/local-teams',
  'PUT /v1/attendance/local-teams/{teamId}',
  'PUT /v1/attendance/local-teams/{teamId}/members',
  'POST /v1/attendance/local-conversations/{conversationId}/assignment',
  'POST /v1/platform/groups/{id}/company-removal-preview',
  'POST /v1/platform/groups/{id}/company-removals',
  'GET /v1/platform/groups/{id}/company-removals',
  'GET /v1/platform/group-company-removals/{operationId}',
  'POST /v1/platform/organizations/{id}/deletion/{operationId}/reconcile',
  'POST /v1/platform/organizations/{id}/channels/{channelId}/deletion/{operationId}/reconcile',
  'POST /v1/channels/{id}/deletion/{operationId}/reconcile',
  'GET /v1/channels/{id}/deletion-preview',
  'POST /v1/channels/{id}/deletion',
  'GET /v1/channels/{id}/deletion/{operationId}',
  'GET /v1/platform/organizations/{id}/deletion-preview',
  'POST /v1/platform/organizations/{id}/deletion',
  'GET /v1/platform/organizations/{id}/deletion/{operationId}',
  'GET /v1/platform/organizations/{id}/channels/{channelId}/deletion-preview',
  'POST /v1/platform/organizations/{id}/channels/{channelId}/deletion',
  'GET /v1/platform/organizations/{id}/channels/{channelId}/deletion/{operationId}',
  'GET /v1/support/tickets', 'POST /v1/support/tickets', 'GET /v1/support/tickets/{id}',
  'POST /v1/support/tickets/{id}/replies', 'PATCH /v1/support/tickets/{id}',
  'GET /v1/platform/support/tickets', 'GET /v1/platform/support/tickets/{id}',
  'POST /v1/platform/support/tickets/{id}/replies', 'PATCH /v1/platform/support/tickets/{id}',
  'GET /v1/platform/users/{id}/password-reset-preview', 'POST /v1/platform/users/{id}/password-reset',
  'GET /v1/platform/groups', 'POST /v1/platform/groups', 'PUT /v1/platform/groups/{id}/organizations',
  'PATCH /v1/platform/groups/{id}', 'GET /v1/platform/groups/{id}/removal-preview', 'DELETE /v1/platform/groups/{id}',
  'GET /v1/platform/commercial-plans', 'POST /v1/platform/commercial-plans',
  'POST /v1/platform/commercial-plans/{id}/versions',
  'GET /v1/platform/organizations/{id}/commercial-plan', 'PUT /v1/platform/organizations/{id}/commercial-plan',
  'GET /v1/integrations/chatwoot/connections/{id}/attendance-catalog',
  'GET /v1/platform/organizations/{id}/channels',
  'POST /v1/platform/organizations/{id}/channels/{channelId}/archive',
  'POST /v1/automations/{id}/archive',
  'POST /v1/channels/{id}/archive',
  'DELETE /v1/integrations/chatwoot/connections/{id}',
  'DELETE /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}',
  'GET /v1/automation-nodes',
  'POST /v1/automation-imports',
  'POST /v1/automation-imports/preview',
  'GET /v1/credentials', 'POST /v1/credentials', 'GET /v1/credentials/{id}', 'PUT /v1/credentials/{id}',
  'DELETE /v1/credentials/{id}', 'POST /v1/credentials/{id}/test',
  'GET /v1/credentials/{id}/openai-models', 'POST /v1/credentials/{id}/openai-model',
  'PUT /v1/credentials/{id}/http-policy',
  'GET /v1/webhooks', 'POST /v1/webhooks', 'DELETE /v1/webhooks/{id}', 'POST /hooks/{token}',
  'GET /v1/automations/status', 'GET /v1/automations', 'POST /v1/automations', 'GET /v1/automations/{id}',
  'GET /v1/automations/{id}/subflow-catalog',
  'GET /v1/automations/{id}/http-credentials',
  'GET /v1/automations/migrations/legacy', 'POST /v1/automations/migrations/legacy',
  'POST /v1/automations/migrations/legacy/{id}/cutover', 'POST /v1/automations/migrations/legacy/{id}/rollback',
  'PUT /v1/automations/{id}', 'POST /v1/automations/{id}/validate', 'POST /v1/automations/{id}/simulate', 'POST /v1/automations/{id}/jade-lab', 'POST /v1/automations/{id}/grouped-preview',
  'POST /v1/automations/{id}/publish', 'GET /v1/automations/{id}/versions', 'GET /v1/automations/{id}/bindings',
  'POST /v1/automations/{id}/bindings', 'PATCH /v1/automations/{id}/bindings/{bindingId}',
  'GET /v1/executions', 'GET /v1/executions/{id}', 'POST /v1/executions/{id}/cancel',
  'POST /v1/executions/{id}/retry', 'POST /v1/executions/{id}/resume',
  'POST /v1/executions/{id}/reconcile', 'GET /v1/operations/health',
  'GET /v1/flows', 'GET /v1/flows/status', 'GET /v1/flows/channels', 'GET /v1/flows/library',
  'GET /v1/flows/{id}', 'GET /v1/flows/{id}/export', 'GET /v1/flows/{id}/runs',
  'GET /v1/flows/chatwoot/inboxes', 'GET /v1/flows/{id}/chatwoot/runs', 'POST /v1/flows/{id}/validate',
  'POST /v1/flows', 'PUT /v1/flows/{id}', 'POST /v1/flows/{id}/publish',
  'POST /v1/flows/{id}/bind', 'POST /v1/flows/{id}/unbind', 'POST /v1/flows/import-preview',
  'POST /v1/flows/{id}/simulate', 'POST /v1/flows/{id}/chatwoot/bind', 'POST /v1/flows/chatwoot/{id}/disable',
  'POST /v1/flows/chatwoot/{id}/events',
  'POST /v1/flows/chatwoot/{id}/reconcile',
  'GET /v1/integrations/chatwoot/embed-apps/{id}', 'POST /v1/integrations/chatwoot/embed-apps/{id}/install',
  'GET /v1/integrations/chatwoot/connections/{id}/operator-grants',
  'GET /v1/integrations/chatwoot/control/resources', 'GET /v1/integrations/chatwoot/control/onboarding',
  'POST /v1/integrations/chatwoot/embed-apps', 'GET /v1/embed/apps/{id}/policy',
  'POST /v1/embed/authorizations', 'GET /v1/embed/authorizations/{id}',
  'POST /v1/embed/authorizations/{id}/approve', 'POST /v1/embed/authorizations/{id}/deny', 'POST /v1/embed/authorizations/{id}/exchange',
  'GET /v1/embed/connections/{id}/status', 'POST /v1/embed/connections/{id}/pair',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/status',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/pair-operations/{operationId}',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/pair',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/disconnect',
  'POST /v1/integrations/chatwoot/control/connections/{integrationId}/confirm-identity',
  'PUT /v1/integrations/chatwoot/control/connections/{integrationId}/agents',
  'GET /v1/integrations/chatwoot/control/connections/{integrationId}/history-sync/v2/progress',
  'POST /v1/integrations/chatwoot/control/onboarding', 'GET /v1/integrations/chatwoot/control/onboarding/{operationId}',
  'POST /v1/integrations/chatwoot/control/onboarding/{operationId}/recover',
  'GET /v1/integrations/chatwoot/control/context', 'GET /v1/integrations/chatwoot/control/routing-context', 'POST /v1/integrations/chatwoot/control-credentials',
  'PUT /v1/integrations/chatwoot/connections/{id}/operator-grants',
  'GET /v1/integrations/chatwoot/destination', 'PUT /v1/integrations/chatwoot/destination',
  'POST /v1/platform/organizations/{id}/chatwoot/destination/approve',
  'GET /v1/integrations/chatwoot', 'POST /v1/integrations/chatwoot/{id}/events',
  'PUT /v1/integrations/chatwoot/account', 'POST /v1/integrations/chatwoot/connections', 'PATCH /v1/integrations/chatwoot/connections/{id}',
  'GET /v1/integrations/chatwoot/connections/{id}/agents','POST /v1/integrations/chatwoot/connections/{id}/agents',
  'POST /v1/integrations/chatwoot/connections/{id}/reconcile','POST /v1/integrations/chatwoot/connections/{id}/retry',
  'GET /v1/integrations/chatwoot/inboxes','GET /v1/integrations/chatwoot/jobs','GET /v1/integrations/chatwoot/sources',
  'POST /v1/integrations/chatwoot/jobs/{id}/reconcile','POST /v1/integrations/chatwoot/jobs/{id}/retry',
  'POST /v1/messaging/channels/{id}/text','POST /v1/messaging/instances/{id}/activate','GET /v1/messaging/media/{id}','POST /v1/messaging/messages/{id}/retry',
  'GET /v1/platform/organizations/{id}/chatwoot','PUT /v1/platform/organizations/{id}/chatwoot/account',
  'POST /v1/platform/organizations/{id}/chatwoot/connections','PATCH /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}',
  'GET /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}/agents','POST /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}/agents',
  'POST /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}/reconcile','POST /v1/platform/organizations/{id}/chatwoot/connections/{resourceId}/retry',
  'GET /v1/platform/organizations/{id}/chatwoot/inboxes','GET /v1/platform/organizations/{id}/chatwoot/jobs','GET /v1/platform/organizations/{id}/chatwoot/sources',
  'POST /v1/platform/organizations/{id}/chatwoot/jobs/{resourceId}/reconcile','POST /v1/platform/organizations/{id}/chatwoot/jobs/{resourceId}/retry',
  'POST /v1/platform/organizations/{id}/chatwoot/provision','POST /v1/platform/organizations/{id}/chatwoot/provision/reconcile','POST /v1/platform/organizations/{id}/chatwoot/provision/resume',
  'GET /v1/platform/auth/config', 'GET /v1/instances/{id}/workspace', 'PUT /v1/instances/{id}/settings',
  'POST /v1/platform/auth/login', 'GET /v1/platform/auth/session', 'POST /v1/platform/auth/logout',
  'GET /v1/platform/organizations', 'POST /v1/platform/organizations', 'PATCH /v1/platform/organizations/{id}',
  'GET /v1/platform/organizations/{id}/memberships', 'PUT /v1/platform/organizations/{id}/memberships',
  'GET /v1/platform/organizations/{id}/monitor', 'POST /v1/platform/organizations/{id}/support-acknowledgment',
  'POST /v1/meta-onboarding/inboxes', 'PUT /v1/meta-onboarding/inboxes/{id}/connection',
  'GET /v1/meta-onboarding', 'POST /v1/meta-onboarding/start', 'POST /v1/meta-onboarding/complete',
  'POST /v1/meta-onboarding/{id}/refresh', 'POST /v1/meta-onboarding/{id}/register', 'POST /v1/meta-onboarding/{id}/revoke',
  'GET /v1/organization/operations',
  'GET /v1/organization/overview',
  'POST /v1/auth/login',
  'POST /v1/auth/select-organization',
  'POST /v1/auth/refresh',
  'POST /v1/auth/logout',
  'POST /v1/console/auth/select-organization',
  'POST /v1/console/auth/restore',
  'POST /v1/console/auth/switch-organization',
  'POST /v1/console/auth/logout',
  'POST /v1/api-keys',
  'GET /v1/api-keys',
  'DELETE /v1/api-keys/{id}',
  'GET /v1/channels',
  'GET /v1/channels/{id}',
  'POST /v1/channels',
  'POST /v1/channels/{id}/pair',
  'PATCH /v1/channels/{id}',
  'GET /v1/channels/{id}/status',
  'GET /v1/channels/{id}/history-sync/v2/progress',
  'POST /v1/channels/{id}/reconnect',
  'POST /v1/channels/{id}/disconnect',
  'GET /v1/channels/{id}/automation',
  'PUT /v1/channels/{id}/automation',
  'PUT /v1/channels/{id}/destination',
  'GET /v1/provider-accounts',
  'POST /v1/instances',
  'GET /v1/instances',
  'GET /v1/instances/{id}',
  'POST /v1/instances/{id}/connect',
  'GET /v1/instances/{id}/status',
  'POST /v1/instances/{id}/disconnect',
  'GET /v1/messaging/channels',
  'GET /v1/messaging/channels/{id}/templates',
  'GET /v1/messaging/channels/{id}/templates/{templateId}/status',
  'POST /v1/messaging/channels/{id}/templates',
  'GET /v1/messaging/channels/{id}/conversations',
  'GET /v1/messaging/conversations/{id}/messages',
  'POST /v1/messaging/channels/{id}/messages',
  'POST /v1/attendance/conversations/{id}/resume',
  'GET /v1/attendance/conversations/{id}/resume-context',
  'GET /v1/attendance/resume-operations/{id}',
  'PATCH /v1/messaging/conversations/{id}/mode',
  'PATCH /v1/messaging/channels/{id}/automation',
  'GET /v1/webhooks/meta',
  'POST /v1/webhooks/meta',
  'GET /v1/webhooks/meta/partner',
  'POST /v1/webhooks/meta/partner',
] as const;

function operations(document: Record<string, unknown>): string[] {
  const paths = document.paths as Record<string, Record<string, unknown>>;
  return Object.entries(paths)
    .flatMap(([path, methods]) => Object.keys(methods)
      .filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
      .map((method) => `${method.toUpperCase()} ${path}`))
    .sort();
}

describe('OpenAPI público da JRC', () => {
  const apps: Array<ReturnType<typeof buildApp>> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map(async (app) => app.close()));
  });

  it('documenta tenant e administração JRC sem expor operações internas do motor', async () => {
    const document = await createOpenApiDocument();
    const serialized = JSON.stringify(document);

    expect(operations(document as unknown as Record<string, unknown>)).toEqual(
      [...EXPECTED_OPERATIONS].sort(),
    );
    expect(document.paths).not.toHaveProperty('/v1/instances/{id}/deprovision');
    expect(serialized).not.toMatch(/Evolution|reconcileProvisioning|deprovisionInstance|lookupInstance/i);
    for (const [path, method] of [
      ['/v1/media-custody/receipts','post'],
      ['/v1/media-custody/receipts/{id}','get'],
      ['/v1/media-custody/receipts/{id}/retention','get'],
      ['/v1/partner-webhook-deliveries/{id}/replay','post'],
      ['/v1/partner-webhook-delivery-stats','get'],
    ] as const) expect(document.paths[path]?.[method]?.security).toEqual([{jrcApiKeyAuth:[]}]);
  });

  it('declara autenticação, paginação, request id e respostas problem+json', async () => {
    const document = await createOpenApiDocument();
    const components = document.components as {
      securitySchemes?: Record<string, unknown>;
      schemas?: Record<string, unknown>;
    };
    const listInstances = document.paths['/v1/instances']?.get as {
      parameters?: Array<{ name?: string; schema?: { default?: number; maximum?: number } }>;
      responses?: Record<string, {
        content?: Record<string, unknown>;
        headers?: Record<string, unknown>;
      }>;
      security?: Array<Record<string, unknown>>;
    };

    expect(components.securitySchemes).toMatchObject({
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      csrfHeaderAuth: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
      jrcApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-JRC-API-Key' },
      refreshCookieAuth: { type: 'apiKey', in: 'cookie', name: '__Host-jrc_refresh' },
    });
    expect(listInstances.security).toEqual([{ bearerAuth: [] }, { jrcApiKeyAuth: [] }]);
    expect(listInstances.parameters).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'limit', schema: expect.objectContaining({ default: 20, maximum: 100 }) }),
      expect.objectContaining({ name: 'cursor' }),
    ]));
    expect(listInstances.responses?.['400']?.content).toHaveProperty('application/problem+json');
    expect(listInstances.responses?.['200']?.headers).toMatchObject({
      'Cache-Control': { $ref: '#/components/headers/CacheControl' },
      Pragma: { $ref: '#/components/headers/Pragma' },
    });
    expect(components.schemas).toHaveProperty('ProblemDetails');
    expect(components.schemas?.['ProblemDetails']).toMatchObject({
      additionalProperties: false,
      properties: { correlationId: { type: 'string', format: 'uuid' } },
    });
    expect(listInstances.responses?.['400']?.content?.['application/problem+json'])
      .toMatchObject({ schema: { $ref: '#/components/schemas/ProblemDetails' } });
    expect(document.components?.headers).toHaveProperty('XRequestId');
    expect(document.paths['/v1/console/auth/select-organization']?.post?.security).toEqual([]);
    expect(document.paths['/v1/console/auth/restore']?.post?.security).toEqual([
      { refreshCookieAuth: [], csrfHeaderAuth: [] },
    ]);
    expect(document.paths['/v1/console/auth/switch-organization']?.post?.security).toEqual([
      { bearerAuth: [], refreshCookieAuth: [], csrfHeaderAuth: [] },
    ]);
    expect(document.paths['/v1/console/auth/logout']?.post?.security).toEqual([
      { refreshCookieAuth: [], csrfHeaderAuth: [] },
      {},
    ]);
    expect(document.paths['/v1/console/auth/switch-organization']?.post?.responses)
      .toHaveProperty('409');
    expect(document.paths['/v1/automations/migrations/legacy']?.get?.security)
      .toEqual([{ bearerAuth: [] }]);
    expect(document.paths['/v1/automations/migrations/legacy']?.post?.parameters)
      .toContainEqual(expect.objectContaining({ name: 'idempotency-key', required: true }));
    expect(document.paths['/v1/automations/migrations/legacy/{id}/cutover']?.post?.responses)
      .toHaveProperty('409');
    expect(document.paths['/v1/automations/migrations/legacy/{id}/rollback']?.post?.responses?.['409']
      ?.content?.['application/problem+json'])
      .toMatchObject({ schema: { $ref: '#/components/schemas/ProblemDetails' } });
    expect(
      document.paths['/v1/console/auth/switch-organization']?.post?.responses?.['409']
        ?.content?.['application/problem+json'],
    ).toMatchObject({
      schema: { $ref: '#/components/schemas/ConsoleOrganizationSwitchRejectedProblem' },
    });
  });

  it('documenta a fronteira de origem e os cookies seguros da sessão web', async () => {
    const document = await createOpenApiDocument();
    const components = document.components as {
      headers?: Record<string, unknown>;
      securitySchemes?: Record<string, { description?: string }>;
    };
    const consoleOperations = [
      document.paths['/v1/console/auth/select-organization']?.post,
      document.paths['/v1/console/auth/restore']?.post,
      document.paths['/v1/console/auth/switch-organization']?.post,
      document.paths['/v1/console/auth/logout']?.post,
    ] as Array<{
      parameters?: Array<{ $ref?: string }>;
      responses?: Record<string, { headers?: Record<string, unknown> }>;
    }>;

    expect(components.securitySchemes?.refreshCookieAuth?.description).toContain(
      'HttpOnly, Secure, SameSite=Strict, Path=/',
    );
    expect(components.securitySchemes?.csrfHeaderAuth?.description).toContain(
      'cookie __Host-jrc_csrf',
    );
    expect(components.headers).toHaveProperty('SetCookie');
    for (const operation of consoleOperations) {
      expect(operation.parameters).toContainEqual({ $ref: '#/components/parameters/ConsoleOrigin' });
    }
    for (const operation of consoleOperations.slice(0, 3)) {
      expect(operation.responses?.['200']?.headers).toMatchObject({
        'Set-Cookie': { $ref: '#/components/headers/SetCookie' },
      });
    }
    expect(consoleOperations[3]?.responses?.['204']?.headers).toMatchObject({
      'Set-Cookie': { $ref: '#/components/headers/SetCookie' },
    });
  });

  it('gera JSON ordenado e idêntico ao artefato versionado', async () => {
    const first = serializeOpenApiDocument(await createOpenApiDocument());
    const second = serializeOpenApiDocument(await createOpenApiDocument());
    const committed = await readFile(resolve('docs/api/openapi.json'), 'utf8');

    expect(second).toBe(first);
    expect(committed).toBe(first);
  });
  it('documents the scoped control key without broadening legacy integration authentication', async () => {
    const document = await createOpenApiDocument();
    expect(document.paths['/v1/integrations/chatwoot/control/context']?.get?.security).toEqual([{ bearerAuth: [] }, { jrcApiKeyAuth: [] }]);
    expect(document.paths['/v1/integrations/chatwoot/control/routing-context']?.get?.security).toEqual([{ jrcApiKeyAuth: [] }]);
    expect(document.paths['/v1/integrations/chatwoot/control-credentials']?.post?.security).toEqual([{ bearerAuth: [] }]);
    expect(document.paths['/v1/integrations/chatwoot']?.get?.security).toEqual([{ bearerAuth: [] }]);
  });

  it('documents actual control failures and optional audit attribution without weakening campaign attribution', async () => {
    const document = await createOpenApiDocument() as any;
    const pair = document.paths['/v1/integrations/chatwoot/control/connections/{integrationId}/pair'].post;
    for (const status of ['400', '401', '403', '404', '409', '502', '503']) {
      expect(pair.responses[status]?.content['application/problem+json']).toBeDefined();
    }
    // Upstream 429 becomes 502; the public-ingress limiter excludes control routes.
    for (const [path, methods] of Object.entries(document.paths) as Array<[string, any]>) {
      if (path.startsWith('/v1/integrations/chatwoot/control/')) {
        for (const operation of Object.values(methods) as any[]) expect(operation.responses['429'], path).toBeUndefined();
      }
    }
    expect(pair.parameters).toContainEqual(expect.objectContaining({ name: 'X-JRC-External-Actor', in: 'header', required: false }));
    const campaign = document.paths['/v1/integrations/chatwoot/control/connections/{integrationId}/campaign-intents'].post;
    expect(campaign.parameters.filter((p: any) => p.name.toLowerCase() === 'x-jrc-external-actor'))
      .toEqual([expect.objectContaining({ required: true, schema: expect.objectContaining({ pattern: '^[1-9]\\d{0,15}$' }) })]);
  });

  it('documents NICO takeovers with only the bound service key accepted by their handlers', async () => {
    const document = await createOpenApiDocument();
    const prefix = '/v1/integrations/chatwoot/control/connections/{integrationId}/conversations/{remoteConversationId}';
    for (const [method, suffix] of [
      ['get', '/attendance'], ['post', '/takeovers'], ['post', '/takeovers/cancel'],
      ['get', '/takeovers/{takeoverId}'], ['post', '/takeovers/{takeoverId}/complete'],
    ]) {
      expect(document.paths[prefix + suffix]?.[method]?.security).toEqual([{ jrcApiKeyAuth: [] }]);
    }
  });

  it('mantém a Swagger UI desabilitada por padrão', async () => {
    const app = buildApp({ nodeEnv: 'test' });
    apps.push(app);

    const response = await app.inject({ method: 'GET', url: '/documentation' });

    expect(response.statusCode).toBe(404);
  });
});
