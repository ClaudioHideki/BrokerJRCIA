import { expect, it, vi } from 'vitest';
import { OnboardingInputSchema } from '@jrc/contracts';
import { createOnboardingService, type OnboardingOptions } from '../../src/modules/integrations/chatwoot-onboarding.js';
import type { ChatwootControlPrincipal } from '../../src/modules/integrations/chatwoot-control-auth.js';
const existing = { name: 'Comercial', source: { kind: 'EXISTING', instanceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, agentIds: [1], replaceExistingWebhook: false };
it('requires a provider account for a new instance and rejects arbitrary tenant/account/role fields', () => {
  expect(OnboardingInputSchema.safeParse(existing).success).toBe(true);
  expect(OnboardingInputSchema.safeParse({ ...existing, source: { kind: 'NEW', instanceName: 'Comercial' } }).success).toBe(false);
  for (const extra of [{ organizationId: 'other' }, { accountId: 9 }, { role: 'OWNER' }, { token: 'synthetic' }])
    expect(OnboardingInputSchema.safeParse({ ...existing, ...extra }).success).toBe(false);
});
it('requires explicit webhook replacement and uses bounded unique agent IDs', () => {
  expect(OnboardingInputSchema.safeParse({ ...existing, replaceExistingWebhook: undefined }).success).toBe(false);
  expect(OnboardingInputSchema.safeParse({ ...existing, agentIds: [1, 1] }).success).toBe(false);
  expect(OnboardingInputSchema.safeParse({ ...existing, agentIds: [-1] }).success).toBe(false);
});

it('records human attendance only for an explicit new intent and preserves the legacy input hash', () => {
  expect(OnboardingInputSchema.parse(existing)).toEqual(existing);
  expect(OnboardingInputSchema.parse({ ...existing, agentIds: [], humanAttendance: true })).toMatchObject({ humanAttendance: true, agentIds: [] });
  expect(OnboardingInputSchema.safeParse({ ...existing, humanAttendance: 'true' }).success).toBe(false);
});

it('returns the persisted purpose in a new read while preserving old operations and API responses', async () => {
  const common = { state: 'SUCCEEDED', stage: 'DONE', instance_id: null, integration_id: null, inbox_id: '31', last_error: null };
  const rows = [
    { ...common, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', input: { ...existing, humanAttendance: true } },
    { ...common, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', input: existing },
  ];
  const query = vi.fn().mockResolvedValue({ rows });
  const options = {
    transact: async (_org: string, work: (tx: { query: typeof query }) => Promise<unknown>) => work({ query }),
    auth: { revalidate: vi.fn() },
  } as unknown as OnboardingOptions;
  const principal = { organizationId: 'org', accountId: 5, destinationRevision: 2, chatwootOrigin: 'https://synthetic.example' } as ChatwootControlPrincipal;
  expect((await createOnboardingService(options).list(principal, true)).data.map(op => op.humanAttendance)).toEqual([true, undefined]);
  expect((await createOnboardingService(options).list(principal)).data.every(op => !('humanAttendance' in op))).toBe(true);
  expect(query).toHaveBeenCalledWith(expect.any(String), ['org', 5, 2, 'https://synthetic.example']);
});
