import {describe, expect, it} from 'vitest';
import {canReuse} from '../../src/modules/integrations/permanent-reentry.js';

describe('permanent remote conversation', () => {
  const scope = {organizationId:'tenant',channelId:'channel',integrationId:'integration',accountId:11,inboxId:21};
  const remote = {id:42,account_id:11,inbox_id:21,status:'pending',meta:{sender:{id:7},assignee:null,team:null}};
  const config = 'tenant/channel/integration/11/21';
  it('requires opt-in for the precise scope and checks the sender and conversation', () => {
    expect(canReuse(config,scope,remote,42,7)).toBe(true);
    for (const key of Object.keys(scope))
      expect(canReuse(config,{...scope,[key]:'other'},remote,42,7)).toBe(false);
    expect(canReuse(undefined,scope,remote,42,7)).toBe(false);
    expect(canReuse(config,scope,remote,43,7)).toBe(false);
    expect(canReuse(config,scope,remote,42,8)).toBe(false);
  });
  it('preserves a live handoff', () => {
    for (const status of ['open','snoozed'])
      expect(canReuse(config,scope,{...remote,status},42,7)).toBe(false);
    for (const key of ['assignee','team'])
      expect(canReuse(config,scope,{...remote,meta:{...remote.meta,[key]:{id:2}}},42,7)).toBe(false);
  });
});
