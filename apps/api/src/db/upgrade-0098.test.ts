import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { plan0098 } from './upgrade-0098.js';

const names = ['0096_chatwoot_live_claim_streak', '0097_qr_dispatch_trace', '0098_human_group_ingress'];
const expected = Array.from({ length: 98 }, (_, i) => ({
  name: names[i - 95] ?? String(i + 1).padStart(4, '0'),
  hash: createHash('sha256').update(String(i)).digest('hex'),
  createdAt: 1000 + i,
}));
const approved = expected.slice(-2).map(m => m.hash);

describe('bounded 0096 to 0098 upgrade', () => {
  it('only plans the two complete approved migrations on a matching baseline', () => {
    expect(plan0098(expected, expected.slice(0, 96), approved)).toEqual('PENDING');
    expect(plan0098(expected, expected, approved)).toEqual('CURRENT');
  });
  it('rejects drift, partial application, future migrations and changed approved hashes', () => {
    expect(() => plan0098(expected, expected.slice(0, 97), approved)).toThrow();
    expect(() => plan0098(expected, [{ ...expected[0]!, hash: approved[0]! }, ...expected.slice(1, 96)], approved)).toThrow();
    expect(() => plan0098([...expected, { ...expected[97]!, name: '0099_other' }], expected, approved)).toThrow();
    expect(() => plan0098(expected, expected.slice(0, 96), [approved[1]!, approved[0]!])).toThrow();
  });
});
