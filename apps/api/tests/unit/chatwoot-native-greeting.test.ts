import { describe, expect, it } from 'vitest';
import { parseChatwootReply } from '../../src/modules/integrations/chatwoot-events.js';
import { classifyChatwootAttendanceEvent } from '../../src/modules/integrations/chatwoot-attendance-events.js';

const scope = { organizationId: 'tenant-test', integrationId: 'integration-test', accountId: 101, inboxId: 102 };
const message = {
  event: 'message_created',
  id: 103,
  account: { id: 101 },
  inbox: { id: 102 },
  conversation: { id: 104, inbox_id: 102 },
  message_type: 'template',
  content_type: 'text',
  private: false,
  content: 'Saudação sintética',
  content_attributes: {},
  attachments: [],
  sender: null,
};

describe('native Chatwoot greeting', () => {
  it('admits the scoped greeting for transport without interrupting attendance', () => {
    const enabledScope = { ...scope, nativeGreetingEnabled: true };
    expect(classifyChatwootAttendanceEvent(message, enabledScope)).toMatchObject({
      kind: 'AUTOMATED_REPLY',
      nativeGreeting: true,
      interruptsBot: false,
      mayForwardReply: true,
      remoteMessageId: 103,
      remoteConversationId: 104,
    });
  });

  it('converts the admitted template to one text reply', () => {
    expect(parseChatwootReply(message, { ...scope, nativeGreetingEnabled: true })).toEqual({
      messageId: 103,
      conversationId: 104,
      content: { type: 'TEXT', text: message.content },
    });
    expect(parseChatwootReply(message, scope)).toBeNull();
  });

  it.each([
    { private: true },
    { content: '' },
    { content_type: 'input_email' },
    { sender: { id: 1, type: 'user' } },
    { attachments: [{ id: 1, file_type: 'image' }] },
    { content_attributes: { jrc_broker_message_id: 'echo' } },
  ])('ignores an ineligible greeting: %j', patch => {
    expect(classifyChatwootAttendanceEvent({ ...message, ...patch }, { ...scope, nativeGreetingEnabled: true }))
      .toMatchObject({ kind: 'SYSTEM_MESSAGE', mayForwardReply: false });
  });

  it('ignores the same template when the inbox is not opted in', () => {
    expect(classifyChatwootAttendanceEvent(message, scope)).toMatchObject({
      kind: 'SYSTEM_MESSAGE',
      interruptsBot: false,
      mayForwardReply: false,
    });
  });
});
