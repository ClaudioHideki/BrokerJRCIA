import { describe, expect, it } from 'vitest';
import { confirmedGreetingProtocol } from '../../src/modules/automations/attendance-greeting.js';
import { executeAutomation } from '../../src/modules/automations/engine.js';
import type { AutomationGraphV1 } from '@jrc/contracts';

const ids = { accountId: 3, inboxId: 13, conversationId: 12, contactId: 81, messageId: 502 };
const conversation = { id: 12, account_id: 3, inbox_id: 13, meta: { sender: { id: 81 } },
  branef_resolution: { enabled: true, state: 'open', protocol: 'JRC-12-502' } };

describe('first reply with the JRC attendance protocol', () => {
  it.each([true, false])('gates only the first message before the menu (enabled=%s)', async enabled => {
    const graph: AutomationGraphV1 = {
      nodes: [
        { id:'start', type:'start', label:'Início', position:{x:0,y:0}, data:{} },
        { id:'hello', type:'message', label:'Saudação', position:{x:0,y:1}, data:{text:'Olá!',jrcAttendanceProtocol:enabled} },
        { id:'menu', type:'menu', label:'Sistema', position:{x:0,y:2},
          data:{text:'Selecione',options:[{label:'SISVISA',value:'1'}]} },
      ],
      edges:[{ id:'a',source:'start',target:'hello',port:'next' },{ id:'b',source:'hello',target:'menu',port:'next' }],
    };
    const root = { automationId:'11111111-1111-4111-8111-111111111111',version:1,graph };
    const result = await executeAutomation(root, { text:'oi', eventType:'MESSAGE', now:new Date() }, async () => root);
    expect(result.effects.map(effect => effect.nodeId)).toEqual(['hello','menu']);
    expect(result.effects[0]?.payload).toEqual(enabled ? {text:'Olá!',jrcAttendanceProtocol:true} : {text:'Olá!'});
    expect(result.effects[1]?.payload).not.toHaveProperty('jrcAttendanceProtocol');
  });
  it('uses the number registered for this exact incoming message', () => {
    expect(confirmedGreetingProtocol(ids, conversation)).toBe('JRC-12-502');
  });
  it.each([{ messageId: 503 }, { conversationId: 13 }, { inboxId: 14 }, { accountId: 4 }, { contactId: 82 }])(
    'rejects a protocol for another episode or destination (%j)', difference => {
      expect(() => confirmedGreetingProtocol({ ...ids, ...difference }, conversation)).toThrow();
    });
  it('refuses closed or disabled attendances', () => {
    for (const change of [{ state: 'confirmed' }, { enabled: false }]) {
      expect(() => confirmedGreetingProtocol(ids, { ...conversation,
        branef_resolution: { ...conversation.branef_resolution, ...change } })).toThrow();
    }
  });
});
