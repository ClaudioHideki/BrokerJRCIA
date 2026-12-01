import { describe, expect, it, vi } from 'vitest';
import { readPausedOrganizations } from '../../src/modules/whatsapp-groups/operational-pause.js';
import { createWhatsAppGroupCatalog } from '../../src/modules/whatsapp-groups/service.js';
import { createGroupAutomationRuntime } from '../../src/modules/whatsapp-groups/automation-runtime.js';

const org = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const encryptionKey = Buffer.alloc(32).toString('base64');

describe('organization operational pauses', () => {
  it('defaults to enabled and accepts only explicit organization UUIDs', () => {
    expect(readPausedOrganizations(undefined).size).toBe(0);
    expect(readPausedOrganizations(org).has(org)).toBe(true);
    expect(readPausedOrganizations(org).has(other)).toBe(false);
    expect(() => readPausedOrganizations('*')).toThrow();
  });

  it('holds automatic group catalogs and rejects manual refresh before network or storage', async () => {
    const transact = vi.fn().mockRejectedValue(new Error('unexpected transaction'));
    const readIdentity = vi.fn(), readGroups = vi.fn();
    const catalog = createWhatsAppGroupCatalog({ encryptionKey, transact, readIdentity, readGroups, pausedOrganizations: new Set([org]) });
    await expect(catalog.refreshDueForCentral(org)).resolves.toEqual({ processed: false });
    await expect(catalog.refreshDueForAutomation(org)).resolves.toEqual({ processed: false });
    await expect(catalog.refresh({ organizationId: org, actorId: 'actor' }, 'channel')).rejects.toMatchObject({ code: 'GROUP_OPERATIONS_PAUSED' });
    expect(transact).not.toHaveBeenCalled();
    expect(readIdentity).not.toHaveBeenCalled();
    expect(readGroups).not.toHaveBeenCalled();
    await expect(catalog.refreshDueForCentral(other)).rejects.toThrow('unexpected transaction');
  });

  it('holds existing group WhatsApp dispatch and automation effects before claiming them', async () => {
    const transact = vi.fn().mockRejectedValue(new Error('unexpected transaction'));
    const runtime = createGroupAutomationRuntime({ encryptionKey, configurationScope: 'synthetic', transact,
      readIdentity: vi.fn(), sendText: vi.fn(), pausedOrganizations: new Set([org]) });
    await expect(runtime.dispatchOnce(org)).resolves.toEqual({ processed: false });
    await expect(runtime.enqueueEffectsOnce(org)).resolves.toEqual({ processed: false });
    expect(transact).not.toHaveBeenCalled();
    await expect(runtime.dispatchOnce(other)).rejects.toThrow('unexpected transaction');
  });

});
