import { describe, expect, it } from 'vitest';
import { projectHttpResponse } from '../../src/modules/automations/http-projection.js';
import { normalizeJadeResponse, type JadeResponseContext } from '../../src/modules/automations/jade-response.js';

const scope = {
  organizationId: 'org-test', inboxId: 'inbox-test', conversationId: 'chat-test', messageId: 'turn-test',
  workflowId: 'flow-test', profileId: 'profile-test', botId: 'bot-test', queueId: 'queue-test',
  authenticated: true, owner: 'BOT' as const,
};
const groups = ['TRABALHE_CONOSCO', 'PRIVACIDADE', 'JRC_CONVERSAS'];
const routes = ['SUPORTE', 'FINANCEIRO'].map(destination => ({
  ...scope, destination, contextProfileId: scope.profileId, legacyLabel: 'alias-' + destination,
}));
const context: JadeResponseContext = {scope, tenantId: 'tenant-test', groups, routes};
const reply = {
  message_id: scope.messageId, conversation_id: scope.conversationId, ok_ligo: 'SIM',
  acao: 'RESPONDER', mensagem: 'Mensagem de teste', tem_mensagem_2: 'NAO',
  ignorar_ligo: 'NAO', transferir_ligo: 'NAO', encerrar_ligo: 'NAO', estado_conversa: 'BOT_ACTIVE',
  handoff_status: 'NONE', handoff_request_id: '', destino: '', destination_ligo: '', fila_destino: '',
};
const normalize = (changes: Record<string, unknown> = {}, trusted = context) =>
  normalizeJadeResponse(trusted, {status: 200, body: JSON.stringify({...reply, ...changes})});
const handoff = (destino = 'SUPORTE') => ({
  acao: 'TRANSFERIR_HUMANO', transferir_ligo: 'SIM',
  destino, destination_ligo: 'alias-' + destino, estado_conversa: 'HANDOFF_PENDING',
  handoff_status: 'PENDING', handoff_request_id: scope.messageId, resumo_handoff: 'Privado',
});
const close = {acao: 'ENCERRAR', encerrar_ligo: 'SIM', estado_conversa: 'CLOSED'};
const result = (kind: string, changes: Record<string, string> = {}, status = 200) =>
  ({status, fields: {kind, texto: '', complemento: '', setor: '', grupo: '', ...changes}});

describe('Jade response for the Flow HTTP v2 node', () => {
  it('accepts blank optional selectors and projects only the two explicit texts in order', () => {
    expect(normalize({tenant_id: context.tenantId, mensagem_2: 'Outra', tem_mensagem_2: 'SIM', extra: 'privado'}))
      .toEqual(result('REPLY', {texto: reply.mensagem, complemento: 'Outra'}));
    expect(normalize({mensagem_2: 'Anterior'})).toEqual(result('REPLY', {texto: reply.mensagem}));
  });

  it('allows closing without text or with a single text', () => {
    expect(normalize({...close, mensagem: ''})).toEqual(result('END'));
    expect(normalize(close)).toEqual(result('END', {texto: reply.mensagem}));
    expect(normalize({...close, tem_mensagem_2: 'SIM', mensagem_2: 'Segunda'})).toEqual(result('BLOCKED'));
  });

  it.each(['destino', 'destination_ligo', 'fila_destino', 'crossbot_context_uri'])(
    'retains both reply and close for review when the receipt also selects %s', key => {
      for (const action of [{}, close]) {
        expect(normalize({...action, [key]: 'SUPORTE'})).toEqual(result('REVIEW_ROUTE'));
      }
      expect(normalize({...close, [key]: '', mensagem: ''})).toEqual(result('END'));
    });

  it.each(['HUMAN', 'PENDING', 'UNCERTAIN'] as const)('holds when the owner is %s', owner => {
    expect(normalize(handoff(), {...context, scope: {...scope, owner}})).toEqual(result('HOLD'));
  });

  it('never emits a reply or proposes a transfer on suppression or human takeover', () => {
    for (const patch of [{acao: 'IGNORAR'}, {ignorar_ligo: 'SIM'}, {current_agent: 'HUMAN'},
      {estado_conversa: 'HUMAN_ACTIVE'}]) {
      expect(normalize(patch)).toEqual(result('HOLD'));
      expect(normalize({...handoff(), ...patch})).toEqual(result('HOLD'));
    }
  });

  it.each(['SUPORTE', 'FINANCEIRO'])('authorizes %s without forwarding handoff text or a queue', setor => {
    expect(normalize(handoff(setor))).toEqual(result('HANDOFF', {setor}));
    expect(normalize({...handoff(setor), fila_destino: setor})).toEqual(result('HANDOFF', {setor}));
  });

  it('requires the exact scoped alias, pending handoff and correlated request', () => {
    for (const change of [{destino: 'OUTRO'}, {destination_ligo: ''}, {destination_ligo: 'alias-FINANCEIRO'},
      {fila_destino: 'OUTRO'}, {handoff_status: 'NONE'}, {handoff_request_id: 'outro'},
      {handoff_request_id: ''}, {transferir_ligo: 'NAO'}, {encerrar_ligo: 'SIM'}, {estado_conversa: 'BOT_ACTIVE'}])
      expect(normalize({...handoff(), ...change})).toEqual(result('BLOCKED'));
    for (const k of ['organizationId', 'inboxId', 'profileId', 'contextProfileId', 'botId', 'workflowId',
      'queueId', 'legacyLabel'])
      expect(normalize(handoff(), {...context, routes: routes.map(route => ({...route, [k]: 'outro'}))}))
        .toEqual(result('BLOCKED'));
    expect(normalize(handoff(), {...context, routes: [...routes, ...routes]})).toEqual(result('BLOCKED'));
    expect(normalize(handoff(), {...context, routes: []})).toEqual(result('BLOCKED'));
  });

  it.each(groups)('only projects the explicitly approved internal group %s', grupo => {
    const group = {acao: 'ENTRAR_GRUPO', destino: grupo};
    expect(normalize(group)).toEqual(result('GROUP', {grupo}));
    expect(normalize(group, {...context, groups: []})).toEqual(result('REVIEW_ROUTE'));
    for (const change of [{destination_ligo: 'outra'}, {crossbot_context_uri: 'interno'}, {fila_destino: 'outra'}])
      expect(normalize({...group, ...change})).toEqual(result('REVIEW_ROUTE'));
    expect(normalize({...group, transferir_ligo: 'SIM'})).toEqual(result('BLOCKED'));
  });

  it('keeps unrecognized groups, external bots and mixed reply selectors under review', () => {
    expect(normalize({acao: 'ENTRAR_GRUPO', destino: 'OUTRO'}, {...context, groups: ['OUTRO']}))
      .toEqual(result('REVIEW_ROUTE'));
    expect(normalize({acao: 'TRANSFERIR_BOT', destino: 'COMERCIAL'})).toEqual(result('REVIEW_ROUTE'));
    expect(normalize({destino: 'SUPORTE'})).toEqual(result('REVIEW_ROUTE'));
  });

  it('maps the normalized body to the HTTP v2 targets and withholds a 202 from the Flow', () => {
    const mappings = [
      {path: 'kind', target: 'decisaoJade'}, {path: 'texto', target: 'textoJade'},
      {path: 'complemento', target: 'complementoJade'}, {path: 'setor', target: 'setorJade'},
      {path: 'grupo', target: 'grupoJade'},
    ];
    const project = ({status, fields}: ReturnType<typeof normalize>) =>
      projectHttpResponse({status, body: JSON.stringify(fields)}, mappings);
    expect(project(normalize(handoff()))).toEqual({status: 200, fields: {
      decisaoJade: 'HANDOFF', textoJade: '', complementoJade: '', setorJade: 'SUPORTE', grupoJade: '',
    }});
    expect(project(normalize({erro: 'indeterminado'}))).toBeNull();
  });
});

describe('Jade trust boundary and uncertainty', () => {
  const pending = result('BLOCKED', {}, 202);
  const blocked = result('BLOCKED');
  const first = result('REPLY', {texto: reply.mensagem});
  const raw = (body: unknown, status = 200) => normalizeJadeResponse(context, {status, body});
  const json = JSON.stringify(reply);

  it('requires an authenticated and bounded server context', () => {
    for (const change of [{authenticated: false}, {organizationId: ''}, {conversationId: ' '},
      {messageId: 'x'.repeat(181)}, {inboxId: '$$alias'}, {profileId: 'inválido\n'}, {queueId: ''}, {botId: ''}])
      expect(normalize({}, {...context, scope: {...scope, ...change}})).toEqual(blocked);
    expect(normalize({}, {...context, tenantId: ''})).toEqual(blocked);
    expect(normalize({}, {...context, routes: Array(65).fill(routes[0])})).toEqual(blocked);
    expect(normalize({}, {...context, groups: 'PRIVACIDADE'} as unknown as JadeResponseContext)).toEqual(blocked);
    expect(normalizeJadeResponse(null as unknown as JadeResponseContext, null)).toEqual(blocked);
  });

  it('requires both event IDs and rejects every foreign identity supplied in a receipt', () => {
    for (const change of [{conversation_id: undefined}, {message_id: undefined}, {conversation_id: 'outro'},
      {message_id: 'outro'}, {tenant_id: scope.organizationId}, {inbox_id: 'outra'}, {profile_id: 'outro'},
      {bot_id: 'outro'}, {workflow_id: 'outro'}, {organization_id: 'outra'}, {queue_id: 'outra'}]) {
      expect(normalize(change)).toEqual(blocked);
      expect(normalize({...handoff(), ...change})).toEqual(blocked);
    }
    expect(normalize({tenant_id: context.tenantId, inbox_id: scope.inboxId, organization_id: scope.organizationId,
      profile_id: scope.profileId, bot_id: scope.botId, workflow_id: scope.workflowId, queue_id: scope.queueId}))
      .toEqual(first);
  });

  it('holds a non-final receipt for reconciliation even if the message looks usable', () => {
    for (const status of [0, 201, 202, 204, 408, 429, 500]) expect(raw(json, status)).toEqual(pending);
    for (const change of [{erro: 'falha'}, {handoff_status: 'OTHER'}, {handoff_request_id: 'anterior'},
      {estado_conversa: 'HANDOFF_PENDING'}, {estado_conversa: 'HANDOFF_FAILED'}, {handoff_status: undefined}])
      expect(normalize(change)).toEqual(pending);
  });

  it('does not project malformed bodies, repeated outer keys or nested-only decisions', () => {
    expect(normalizeJadeResponse(context, null)).toEqual(pending);
    for (const body of [null, reply, '', '[', '[]', 'null', '42', json + json, '"' + '\ud800' + '"',
      '{"acao":"IGNORAR",' + json.slice(1), '{"ac\\u0061o":"IGNORAR",' + json.slice(1)])
      expect(raw(body)).toEqual(pending);
    expect(raw(JSON.stringify({nested: reply}))).toEqual(blocked);
    expect(normalize({ignored: {acao: 'IGNORAR'}, mensagem: 'Texto "}:{\\", áudio 🎤'}))
      .toEqual(result('REPLY', {texto: 'Texto "}:{\\", áudio 🎤'}));
  });

  it('bounds UTF-8 bytes, outer keys and total nesting depth', () => {
    const sample = JSON.stringify({...reply, extra: 'ç'});
    const exact = sample.padEnd(sample.length + 32768 - Buffer.byteLength(sample), ' ');
    expect(raw(exact)).toEqual(first);
    expect(raw(exact + ' ')).toEqual(pending);
    const extra = Object.fromEntries(Array.from({length: 128 - Object.keys(reply).length}, (_, i) => ['extra' + i, i]));
    expect(normalize(extra)).toEqual(first);
    expect(normalize({...extra, more: 0})).toEqual(pending);
    const nested = (n: number) => json.slice(0, -1) + ',"extra":' + '['.repeat(n) + '0' + ']'.repeat(n) + '}';
    expect(raw(nested(7))).toEqual(first);
    expect(raw(nested(8))).toEqual(pending);
  });

  it('accepts 4096 code units per message and withholds both if either is unsafe', () => {
    const text = '🚀'.repeat(2048);
    expect(normalize({mensagem: text, tem_mensagem_2: 'SIM', mensagem_2: text}))
      .toEqual(result('REPLY', {texto: text, complemento: text}));
    for (const mensagem of [text + 'a', '\ud800', 'x\u0000', 'x\u007f', '{{campo}}', '}}', 'Bearer teste',
      'Basic teste', 'senha=exemplo', 'token: exemplo', '-----BEGIN TEST PRIVATE KEY']) {
      expect(normalize({mensagem})).toEqual(blocked);
      expect(normalize({tem_mensagem_2: 'SIM', mensagem_2: mensagem})).toEqual(blocked);
      expect(normalize({...close, mensagem})).toEqual(blocked);
    }
  });

  it('never broadens generic n8n actions or weakens contradictory flags', () => {
    for (const changes of [{acao: 'CONTINUAR'}, {ok_ligo: 'NAO'}, {acao: 'OUTRA'}, {transferir_ligo: 'SIM'},
      {ignorar_ligo: true}, {encerrar_ligo: 'SIM'}, {tem_mensagem_2: 'SIM'}, {estado_conversa: 'CLOSED'},
      {mensagem: ''}, {mensagem: {texto: 'olá'}}, {acao: 'ENCERRAR', encerrar_ligo: 'SIM'}])
      expect(normalize(changes)).toEqual(blocked);
  });
});
