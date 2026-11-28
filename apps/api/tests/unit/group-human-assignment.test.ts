import {expect,it} from 'vitest';
import {groupConversationStatus} from '../../src/modules/integrations/chatwoot-group-worker.js';

it('opens a human inbox only for an admitted incoming group with automatic assignment',()=>{
  const inbox={greeting_enabled:false,enable_auto_assignment:true};
  expect(groupConversationStatus(inbox,true)).toBe('open');
  expect(()=>groupConversationStatus(inbox,false)).toThrow('CHATWOOT_ATTENDANCE_POLICY_REQUIRES_CONFIGURATION');
  expect(()=>groupConversationStatus({...inbox,greeting_enabled:true},true)).toThrow('CHATWOOT_ATTENDANCE_POLICY_REQUIRES_CONFIGURATION');
  expect(groupConversationStatus({...inbox,enable_auto_assignment:false},true)).toBe('pending');
});
