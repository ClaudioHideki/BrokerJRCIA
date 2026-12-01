import {beforeEach,describe,expect,it,vi} from 'vitest';
const fixture=vi.hoisted(()=>({qr:false,configurationScope:vi.fn(()=> 'synthetic-fleet-scope'),end:vi.fn(async()=>undefined)}));
vi.mock('pg',()=>({Pool:class{end=fixture.end;}}));
vi.mock('../../src/modules/integrations/runtime.js',()=>({loadIntegrationConfig:()=>fixture.qr?{qr:{webhookOrigin:'https://broker.example.test'}}:{}}));
vi.mock('../../src/modules/evolution-fleet/runtime.js',()=>({createEvolutionFleetRuntime:()=>({configurationScope:fixture.configurationScope})}));
vi.mock('../../src/modules/automations/repository.js',()=>({createPostgresAutomationRepository:vi.fn(()=>({}))}));
vi.mock('../../src/modules/automations/service.js',()=>({createExecutionService:()=>({releaseDueWaits:vi.fn()})}));
vi.mock('../../src/commands/automation-worker.js',()=>({scanOperationalOrganizations:vi.fn(async()=>undefined)}));
import {createPostgresAutomationRepository} from '../../src/modules/automations/repository.js';
import {runSchedulerWorker} from '../../src/commands/scheduler-worker.js';
beforeEach(()=>{fixture.qr=false;vi.clearAllMocks();});
describe('scheduler capture authority composition',()=>{
  it('keeps the restrictive default when group configuration is absent',async()=>{
    await runSchedulerWorker({DATABASE_URL:'postgresql://jrc_app@localhost/synthetic'});
    expect(createPostgresAutomationRepository).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(fixture.configurationScope).not.toHaveBeenCalled();
  });

  it.each([
    { configured: undefined, expected: new Set<string>() },
    { configured: '11111111-1111-4111-8111-111111111111, AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
      expected: new Set(['11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']) },
  ])('passes the encryption key, canonical fleet scope and configured group pause $configured', async ({ configured, expected }) => {
    fixture.qr = true;
    const key = Buffer.alloc(32, 4).toString('base64');
    await runSchedulerWorker({
      DATABASE_URL: 'postgresql://jrc_app@localhost/synthetic',
      INTEGRATION_ENCRYPTION_KEY: key,
      ...(configured ? { WHATSAPP_GROUP_PAUSED_ORGANIZATIONS: configured } : {}),
    });
    expect(fixture.configurationScope).toHaveBeenCalledExactlyOnceWith('https://broker.example.test');
    expect(createPostgresAutomationRepository).toHaveBeenCalledExactlyOnceWith({
      encryptionKey: key,
      configurationScope: 'synthetic-fleet-scope',
      pausedOrganizations: expected,
    });
  });
});
