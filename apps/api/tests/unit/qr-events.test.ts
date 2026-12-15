import { describe, expect, it } from 'vitest';
import { normalizeQrEvent, normalizeQrHistoryEvent } from '../../src/modules/messaging/qr-events.js';

const envelope = (data: unknown, event = 'messages.upsert') => ({ event, instance: 'jrc-private-instance', data });
const message = { key: { id: 'qr-message-1', remoteJid: '15550000001@s.whatsapp.net', fromMe: false }, messageTimestamp: 1789470000, pushName: 'Contato de teste', message: { conversation: 'Olá JRC' } };
describe('eventos QR canônicos', () => {
  it('retains verified numeric declarations only for opted-in received files',()=>{
    const decode=(fileLength:unknown,enabled=true)=>normalizeQrEvent(envelope({...message,message:{documentMessage:{fileLength}}}),'jrc-private-instance',false,enabled)[0];
    for(const n of [16777215,16777217]){
      for(const value of [n,String(n),{low:n,high:0,unsigned:true}])
        expect(decode(value)).toMatchObject({media:{descriptor:{declaredBytes:n}}});
    }
    for(const value of [undefined,-1,'2.4',{low:5,high:-1},'999999999999999999'])
      expect(decode(value)).not.toHaveProperty('media.descriptor.declaredBytes');
    expect(decode(16777217,false)).not.toHaveProperty('media.descriptor.declaredBytes');
  });
  it('projects an opted-in individual inbound contact card without storing its vCard or permitting outbound cards', () => {
    const item={...message,message:{contactMessage:{displayName:'Synthetic sensitive name',vcard:'BEGIN:VCARD\nTEL:synthetic-sensitive\nEND:VCARD'}}};
    const decoded=normalizeQrEvent(envelope(item),'jrc-private-instance',false,true);
    expect(decoded).toMatchObject([{kind:'message',upstreamMessageId:message.key.id,arrivalNotice:'CONTACT_CARD',
      content:{type:'TEXT',text:'Cartão de contato recebido pelo WhatsApp. O conteúdo do cartão está indisponível no Atendimento.'}}]);
    expect(JSON.stringify(decoded)).not.toContain('synthetic-sensitive');
    expect(JSON.stringify(decoded)).not.toContain('Synthetic sensitive name');
    expect(()=>normalizeQrEvent(envelope(item),'jrc-private-instance')).toThrow();
    expect(()=>normalizeQrEvent(envelope({...item,key:{...item.key,fromMe:true}}),'jrc-private-instance',false,true)).toThrow();
    expect(()=>normalizeQrEvent(envelope({...item,key:{id:message.key.id,remoteJid:message.key.remoteJid}}),'jrc-private-instance',false,true)).toThrow();
  });
  it('preserves only the inbound content of opted-in mixed group sender-key messages', () => {
    const key = { ...message.key, remoteJid: '100-200@g.us', participant: '15550000001@s.whatsapp.net' };
    const distribution = { senderKeyDistributionMessage: { groupId: key.remoteJid, axolotlSenderKeyDistributionMessage: 'synthetic-key-material' } };
    const group = (content: object, fromMe = false) => envelope({ ...message, key: { ...key, fromMe }, message: content });
    const read = (content: object) => normalizeQrEvent(group(content), 'jrc-private-instance', true);
    for (const [content, kind] of [[{ conversation: 'Texto de teste' }, 'group-text'],
      [{ imageMessage: { caption: 'Legenda de teste' } }, 'group-media']] as const) {
      const mixed = { ...distribution, ...content };
      expect(read(mixed)).toEqual([{...read(content)[0],mixedSenderKey:true}]);
      expect(read(mixed)[0]?.kind).toBe(kind);
      expect(normalizeQrEvent(group(mixed), 'jrc-private-instance')).toEqual([]);
      expect(normalizeQrEvent(group(mixed, true), 'jrc-private-instance', true)).toEqual([]);
    }
    expect(read(distribution)).toEqual([]);
    expect(read({ ...distribution, conversation: 'synthetic', protocolMessage: {} })).toEqual([]);
    expect(read({ ...distribution, conversation: 'synthetic', reactionMessage: {} })).toEqual([]);
  });
  it('mantém os dois links de um contato sem nome, incluindo a mensagem com prévia', () => {
    const firstUrl = 'https://one.example.invalid/';
    const secondUrl = 'https://two.example.invalid/path';
    const timestamp = message.messageTimestamp;
    const entries = [
      { key: { ...message.key, id: 'first-link' }, messageTimestamp: timestamp, message: { conversation: firstUrl } },
      {
        key: { ...message.key, id: 'second-link' }, messageTimestamp: timestamp + 60,
        message: { extendedTextMessage: { text: secondUrl, matchedText: secondUrl, title: 'Prévia sintética' } },
      },
    ];
    const expected = [firstUrl, secondUrl].map((url, index) => ({
      kind: 'message', externalId: '15550000001', displayName: null,
      upstreamMessageId: entries[index]!.key.id, content: { type: 'TEXT', text: url },
      occurredAt: new Date((timestamp + 60 * index) * 1000),
    }));
    expect(normalizeQrEvent(envelope(entries), 'jrc-private-instance')).toEqual(expected);
  });
  it('recebe documento com legenda no envelope suportado pela Evolution sem perder a identidade de mídia', () => {
    const raw = { ...message, message: { documentWithCaptionMessage: { message: { documentMessage: { fileName: 'proposta.pdf', caption: 'Documento sintético', mimetype: 'application/pdf' } } } } };
    expect(normalizeQrEvent(envelope(raw), 'jrc-private-instance')).toMatchObject([{
      kind: 'media', upstreamMessageId: message.key.id, externalId: '15550000001', caption: 'Documento sintético',
      media: { kind: 'document', source: 'QR', sourceKey: message.key.id, fileName: 'proposta.pdf', descriptor: { messageId: message.key.id } },
    }]);
  });
  it('preserva direção e ordem em lote misto com documento aninhado', () => {
    const raw = { ...message, key: { ...message.key, id: 'document-out', fromMe: true }, message: { ephemeralMessage: { message: { documentWithCaptionMessage: { message: { documentMessage: { fileName: 'arquivo.pdf', caption: 'Legenda' } } } } } } };
    const result = normalizeQrEvent(envelope([message, raw]), 'jrc-private-instance');
    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({ kind: 'outbound-media', upstreamMessageId: 'document-out', displayName: null, caption: 'Legenda' });
  });
  it('não habilita mídia histórica implicitamente ao normalizar documentos novos', () => {
    const raw = { ...message, message: { documentWithCaptionMessage: { message: { documentMessage: { caption: 'Histórico sintético' } } } } };
    expect(() => normalizeQrHistoryEvent(envelope([raw], 'messages.set'), 'jrc-private-instance')).toThrow('QR_HISTORY_CONTENT_UNSUPPORTED');
  });
  it('preserves the authenticated source timestamp for ordering connection facts', () => {
    const occurredAt = '2026-01-01T10:00:00.123Z';
    expect(normalizeQrEvent({ ...envelope({ state: 'close' }, 'connection.update'), date_time: occurredAt }, 'jrc-private-instance'))
      .toEqual([{ kind: 'connection', state: 'DISCONNECTED', observedAt: new Date(occurredAt) }]);
  });
  it.each([
    [401,'LOGGED_OUT'], [403,'FORBIDDEN'], [408,'TRANSPORT_LOSS_OR_TIMEOUT'], [411,'MULTIDEVICE_MISMATCH'],
    [428,'TRANSPORT_CLOSED'], [440,'SESSION_REPLACED'], [500,'BAD_SESSION'], [503,'PROVIDER_UNAVAILABLE'],
    [515,'RESTART_REQUIRED'], [599,'UNKNOWN'],
  ] as const)('keeps only the numeric disconnect code %i and its normalized reason', (statusReason, reason) => {
    const raw = {state:'close',statusReason,disconnectionObject:{message:'synthetic-private'},wuid:'15555550100@s.whatsapp.net'};
    expect(normalizeQrEvent(envelope(raw,'connection.update'),'jrc-private-instance')).toEqual([
      {kind:'connection',state:'DISCONNECTED',disconnect:{providerCode:statusReason,reason}},
    ]);
    expect(normalizeQrEvent(envelope({...raw,state:'open',wuid:null},'connection.update'),'jrc-private-instance'))
      .toEqual([{kind:'connection',state:'CONNECTED'}]);
  });
  it('does not infer a disconnect reason from default, malformed or out-of-range codes', () => {
    for (const statusReason of [200,'401',null,{statusCode:401},399,440.5,600]) {
      expect(normalizeQrEvent(envelope({state:'close',statusReason},'connection.update'),'jrc-private-instance'))
        .toEqual([{kind:'connection',state:'DISCONNECTED'}]);
    }
  });
  it('rejects malformed connection clocks rather than treating them as legacy facts', () => {
    for (const date_time of ['invalid', ['2026-01-01T10:00:00Z'], null, '2026-02-30T10:00:00Z']) {
      expect(() => normalizeQrEvent({ ...envelope({ state: 'open' }, 'connection.update'), date_time }, 'jrc-private-instance'))
        .toThrow('QR_CONNECTION_TIMESTAMP_INVALID');
    }
  });
  it('does not confuse the Evolution source clock domain with broker wall clock time', () => {
    // The pinned source can label local ISO time as Z. Ordering is within an authenticated binding.
    const date_time = new Date(Date.now() + 3600000).toISOString();
    expect(normalizeQrEvent({ ...envelope({ state: 'open' }, 'connection.update'), date_time }, 'jrc-private-instance'))
      .toMatchObject([{ kind: 'connection', observedAt: new Date(date_time) }]);
  });
  it('normalizes historical text chronologically with explicit provenance and original direction',()=>{
    const history=normalizeQrHistoryEvent(envelope([
      {...message,key:{...message.key,id:'later',fromMe:true},messageTimestamp:1789470100},message
    ],'messages.set'),'jrc-private-instance');
    expect(history.map(e=>e.kind==='identity-pending'?e.event.upstreamMessageId:e.upstreamMessageId)).toEqual(['qr-message-1','later']);
    expect(history).toMatchObject([{kind:'message',historical:true},{kind:'outbound',historical:true}]);
    expect(normalizeQrEvent(envelope(message),'jrc-private-instance')[0]).not.toHaveProperty('historical');
  });
  it('bounds history before normalization and never interprets another event as historical',()=>{
    expect(()=>normalizeQrHistoryEvent(envelope(Array(101).fill(message),'messages.set'),'jrc-private-instance')).toThrow('QR_HISTORY_BATCH_LIMIT');
    expect(()=>normalizeQrHistoryEvent(envelope(message),'jrc-private-instance')).toThrow('QR_HISTORY_EVENT_INVALID');
  });
  it('requires an explicit direction for historical facts',()=>{
    const {fromMe:_fromMe,...key}=message.key;
    expect(()=>normalizeQrHistoryEvent(envelope([{...message,key}],'messages.set'),'jrc-private-instance')).toThrow('QR_HISTORY_EVENT_INVALID');
  });
  it('rejects group media before the live normalizer can silently omit it from a mixed history batch',()=>{
    const groupMedia={...message,key:{...message.key,remoteJid:'100-200@g.us',participant:'15550000001@s.whatsapp.net'},message:{imageMessage:{caption:'Synthetic'}}};
    expect(()=>normalizeQrHistoryEvent(envelope([message,groupMedia],'messages.set'),'jrc-private-instance')).toThrow('QR_HISTORY_CONTENT_UNSUPPORTED');
  });
  it('preserves a valid unresolved LID message without inventing a phone or rejecting the whole batch',()=>{
    const unresolved={...message,key:{...message.key,remoteJid:'123:7@lid'}};
    const events=normalizeQrEvent(envelope([unresolved,{...message,key:{...message.key,id:'second'}}]),'jrc-private-instance');
    expect(events[0]).toMatchObject({kind:'identity-pending',lid:'123@lid',event:{kind:'message',upstreamMessageId:'qr-message-1',content:{type:'TEXT',text:'Olá JRC'}}});
    expect(events[0]).not.toHaveProperty('externalId');
    expect(events[1]).toMatchObject({kind:'message',upstreamMessageId:'second',externalId:'15550000001'});
  });
  it('keeps the authenticated LID/PN pair in both addressing modes',()=>{
    for(const key of [{remoteJid:'123@lid',remoteJidAlt:'15550000002@s.whatsapp.net'},
      {remoteJid:'15550000002@s.whatsapp.net',remoteJidAlt:'123@lid'}]){
      expect(normalizeQrEvent(envelope({...message,key:{...message.key,...key}}),'jrc-private-instance')[0])
        .toMatchObject({kind:'message',externalId:'15550000002',lid:'123@lid'});
    }
  });
  it('uses only the authenticated instance owner identifier for identity observations', () => {
    expect(normalizeQrEvent(envelope({ state: 'open', wuid: '15555550100:9@s.whatsapp.net', phone: '15555550199' }, 'connection.update'), 'jrc-private-instance'))
      .toEqual([{ kind: 'connection', state: 'CONNECTED', identity: '15555550100' }]);
    expect(normalizeQrEvent(envelope({ state: 'open', wuid: '123@lid', phone: '15555550199' }, 'connection.update'), 'jrc-private-instance'))
      .toEqual([{ kind: 'connection', state: 'CONNECTED' }]);
  });
  it('normaliza conexão e desconexão do canal',()=>{
    expect(normalizeQrEvent(envelope({state:'open'},'connection.update'),'jrc-private-instance')).toEqual([{kind:'connection',state:'CONNECTED'}]);
    expect(normalizeQrEvent(envelope({state:'close'},'connection.update'),'jrc-private-instance')).toEqual([{kind:'connection',state:'DISCONNECTED'}]);
  });
  it('normaliza texto e número sem aceitar empresa informada pelo remetente', () => {
    expect(normalizeQrEvent({ ...envelope(message), organizationId: 'attacker' }, 'jrc-private-instance')).toEqual([
      { kind: 'message', upstreamMessageId: 'qr-message-1', externalId: '15550000001', displayName: 'Contato de teste', content: { type: 'TEXT', text: 'Olá JRC' }, occurredAt: new Date(1789470000000) },
    ]);
  });
  it('recusa evento de outra instância', () => {
    expect(() => normalizeQrEvent(envelope(message), 'other-instance')).toThrow('QR_INSTANCE_MISMATCH');
  });
  it('retém saída observada sem afirmar que fromMe identifica um humano', () => {
    expect(normalizeQrEvent(envelope({ ...message, source: 'android', key: { ...message.key, fromMe: true } }), 'jrc-private-instance')).toEqual([
      { kind: 'outbound', upstreamMessageId: 'qr-message-1', externalId: '15550000001', displayName: null, content: { type: 'TEXT', text: 'Olá JRC' }, occurredAt: new Date(1789470000000) },
    ]);
  });
  it('retém mídia fromMe compatível sem autoria inventada', () => {
    const raw = { ...message, key: { ...message.key, fromMe: true, remoteJid: '123@lid', remoteJidAlt: '15550000002@s.whatsapp.net' }, message: { imageMessage: { caption: 'Imagem sintética' } } };
    expect(normalizeQrEvent(envelope(raw), 'jrc-private-instance')[0]).toMatchObject({ kind: 'outbound-media', externalId: '15550000002', displayName: null, caption: 'Imagem sintética', media: { source: 'QR', sourceKey: 'qr-message-1', kind: 'image', descriptor: { messageId: 'qr-message-1' } } });
  });
  it('recusa identidade de grupo inválida e mantém históricos sem disparar atendimento', () => {
    expect(()=>normalizeQrEvent(envelope({ ...message, key: { ...message.key, remoteJid: 'group@g.us' } }), 'jrc-private-instance')).toThrow('QR_EVENT_INVALID');
    expect(normalizeQrEvent(envelope(message, 'messages.set'), 'jrc-private-instance')).toEqual([]);
  });
  it('preserva grupo e participante sem criar número de contato individual', () => {
    const events=normalizeQrEvent(envelope({...message,key:{...message.key,remoteJid:'100-200@g.us',participant:'15550000001@s.whatsapp.net'}}),'jrc-private-instance');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({kind:'group-text',groupJid:'100-200@g.us',participantJid:'15550000001@s.whatsapp.net',fromMe:false,content:{type:'TEXT',text:'Olá JRC'}});
    expect(events[0]).not.toHaveProperty('externalId');
  });
  it('usa número alternativo validado quando o evento usa LID', () => {
    const value = { ...message, key: { ...message.key, remoteJid: '123@lid', remoteJidAlt: '15550000002@s.whatsapp.net' } };
    expect(normalizeQrEvent(envelope(value), 'jrc-private-instance')[0]).toMatchObject({ externalId: '15550000002' });
  });
  it('normaliza estado entregue e rejeita timestamps inválidos', () => {
    expect(normalizeQrEvent(envelope({ keyId: 'qr-message-1', status: 'DELIVERY_ACK' }, 'messages.update'), 'jrc-private-instance')[0]).toMatchObject({ kind: 'status', upstreamMessageId: 'qr-message-1', state: 'DELIVERED' });
    expect(() => normalizeQrEvent(envelope({ ...message, messageTimestamp: -1 }), 'jrc-private-instance')).toThrow('QR_EVENT_INVALID');
  });
});
