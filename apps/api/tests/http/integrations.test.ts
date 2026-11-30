import { afterEach, expect, it, vi } from 'vitest';
import { issueAccessToken } from '@jrc/security';
import { IntegrationJobsSchema } from '@jrc/contracts';
import { buildApp } from '../../src/app.js';
import type { ChatwootService } from '../../src/modules/integrations/chatwoot-service.js';
const org = '4f2491a2-6853-4ac2-a7ef-c997813a9182', id = '81555d45-b1a2-4a3f-ab95-c1459b0df0d0', secret = 'integration-test-secret-at-least-32-bytes';
const apps: ReturnType<typeof buildApp>[] = [];
async function harness(role: 'OWNER'|'VIEWER' = 'OWNER') {
  const status = vi.fn().mockResolvedValue({ configured: true, baseUrl: 'https://conversas.test', provisioningAvailable: false, account: null, connections: [], jobs: {}, encrypted_token: 'secret-must-not-leak' });
  const bindAccount = vi.fn().mockImplementation(() => status());
  const jobsSummary = vi.fn().mockResolvedValue({data:[]});
  const jobs = vi.fn().mockResolvedValue({data:[]});
  const service = { status, bindAccount, jobsSummary, jobs } as unknown as ChatwootService;
  const app = buildApp({ nodeEnv: 'test', passwordVerifierInitializer: async () => ({ async verifyPasswordOrDummy() { return false; } }),
    integrations: { service, jwtSecret: secret, authenticateApiKey: async () => null, resolveCurrentRole: async () => role } });
  apps.push(app);
  return { app, status, bindAccount, jobsSummary, jobs, headers: { authorization: 'Bearer ' + await issueAccessToken({ userId: id, organizationId: org, role }, secret) } };
}
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
it.each([
  'GROUP_FIND_CONTACT', 'GROUP_CREATE_CONTACT', 'GROUP_LINK_CONTACT',
  'GROUP_INBOX_POLICY', 'GROUP_EXECUTOR_POLICY', 'GROUP_CREATE_CONVERSATION',
  'GROUP_READ_CONVERSATION', 'GROUP_SEND_MESSAGE', 'GROUP_UPDATE_STATUS',
])('lists persisted group operation %s without losing uncertain results or tenant scope', async operation => {
  const h = await harness('VIEWER');
  const job = {
    id, integrationId: org, kind: 'MIRROR_MESSAGE', historical: false,
    status: 'UNKNOWN', attempts: 1, lastError: 'GROUP_CENTRAL_CONFIRMATION_PENDING',
    operation, messageId: null, createdAt: '2026-10-20T10:00:00.000Z',
    updatedAt: '2026-10-20T10:00:01.000Z',
  };
  h.jobs.mockResolvedValue({ data: [job] });
  const response = await h.app.inject({ url: '/v1/integrations/chatwoot/jobs', headers: h.headers });
  expect(response.statusCode).toBe(200);
  expect(IntegrationJobsSchema.parse(response.json()).data).toEqual([job]);
  expect(h.jobs).toHaveBeenCalledExactlyOnceWith(org);
});
it('does not accept arbitrary operation names or a forged tenant when reading jobs', async () => {
  const h = await harness('VIEWER');
  expect((await h.app.inject({url:'/v1/integrations/chatwoot/jobs'})).statusCode).toBe(401);
  expect((await h.app.inject({url:'/v1/integrations/chatwoot/jobs?organizationId=forged',headers:h.headers})).statusCode).toBe(400);
  expect(h.jobs).not.toHaveBeenCalled();
  expect(IntegrationJobsSchema.shape.data.element.shape.operation.safeParse('UNRECOGNIZED_OPERATION').success).toBe(false);
});
it('accepts only an exact UUID filter within the authenticated tenant', async () => {
  const h = await harness('VIEWER');
  const jobsPath = '/v1/integrations/chatwoot/jobs';
  expect((await h.app.inject({ url: jobsPath + '?searchId=' + id, headers: h.headers })).statusCode).toBe(200);
  expect(h.jobs).toHaveBeenCalledExactlyOnceWith(org, id);
  expect((await h.app.inject({ url: jobsPath + '?searchId=81555d45', headers: h.headers })).statusCode).toBe(400);
  expect((await h.app.inject({ url: jobsPath + '?searchId=' + id + '&organizationId=' + id, headers: h.headers })).statusCode).toBe(400);
  expect(h.jobs).toHaveBeenCalledTimes(1);
});
it('reads delivery diagnostics only in the authenticated tenant, including for viewers',async()=>{
 const h=await harness('VIEWER');
 expect((await h.app.inject({url:'/v1/integrations/chatwoot/jobs/summary',headers:h.headers})).statusCode).toBe(200);
 expect(h.jobsSummary).toHaveBeenCalledExactlyOnceWith(org);
 expect((await h.app.inject({url:'/v1/integrations/chatwoot/jobs/summary'})).statusCode).toBe(401);
 expect((await h.app.inject({url:'/v1/integrations/chatwoot/jobs/summary?organizationId=forged',headers:h.headers})).statusCode).toBe(400);
});
it('isola organização pelo JWT e não retorna segredos internos', async () => {
  const h = await harness();
  const response = await h.app.inject({ url: '/v1/integrations/chatwoot', headers: h.headers });
  expect(response.statusCode).toBe(200);
  expect(h.status).toHaveBeenCalledWith(org);
  expect(response.body).not.toContain('secret-must-not-leak');
  expect((await h.app.inject({ url: '/v1/integrations/chatwoot?organizationId=forged', headers: h.headers })).statusCode).toBe(400);
});
it('recusa anônimo, VIEWER e empresa forjada no cadastro', async () => {
  const h = await harness('VIEWER');
  expect((await h.app.inject({ url: '/v1/integrations/chatwoot' })).statusCode).toBe(401);
  const payload = { accountId: 1, token: 'private-token' };
  expect((await h.app.inject({ method: 'PUT', url: '/v1/integrations/chatwoot/account', headers: h.headers, payload })).statusCode).toBe(403);
  expect(h.bindAccount).not.toHaveBeenCalled();
});
