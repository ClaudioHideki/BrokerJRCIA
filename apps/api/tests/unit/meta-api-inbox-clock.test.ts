import {expect,it,vi} from 'vitest';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';
import {metaInboxClock} from '../../src/modules/integrations/meta-api-inbox-clock.js';

const scope={organizationId:'tenant',channelId:'channel',integrationId:'integration',accountId:7,inboxId:9};
const active='tenant/channel/integration/7/9';
const message={channel_provider:'META',direction:'INCOMING',source:'CONTACT',is_historical:false,created_at:new Date(1710000000000)};

it('propagates the provider clock only to the opted-in live Meta API inbox',()=>{
  expect(metaInboxClock(active,scope,message,false)).toEqual({metaReceivedAt:1710000000});
  for(const setting of [undefined,'tenant/channel/integration/7/10','other/channel/integration/7/9','tenant/channel/other/7/9']){
    expect(metaInboxClock(setting,scope,message,false)).toEqual({});
  }
  for(const changed of [{channel_provider:'BAILEYS'},{source:'OPERATOR'},{direction:'OUTGOING'},{is_historical:true}]){
    expect(metaInboxClock(active,scope,{...message,...changed},false)).toEqual({});
  }
  expect(metaInboxClock(active,scope,message,true)).toEqual({});
});

it('sends a versioned timestamp with both text and media while preserving unscoped inbox payloads',async()=>{
  const send=vi.fn(async(_input:unknown,_init?:RequestInit)=>Response.json({id:71}));
  const client=new ChatwootClient({baseUrl:'https://central.example.test',token:'synthetic',fetch:send});
  const input={incoming:true,brokerMessageId:'synthetic',metaReceivedAt:1710000000};
  await client.sendMessage(7,51,{...input,text:'Oi'});
  await client.sendMedia(7,51,{bytes:new Uint8Array([1,2]),mimeType:'audio/ogg',fileName:'voice.ogg',kind:'audio'},input);
  await client.sendMessage(7,51,{...input,incoming:false,text:'Olá'});
  const expected={jrc_broker_message_id:'synthetic',jrc_meta_clock_version:1,jrc_meta_received_at:1710000000};
  expect(JSON.parse(String(send.mock.calls[0]![1]?.body)).content_attributes).toEqual(expected);
  expect(JSON.parse(String((send.mock.calls[1]![1]?.body as FormData).get('content_attributes')))).toEqual(expected);
  expect(JSON.parse(String(send.mock.calls[2]![1]?.body)).content_attributes).toEqual({jrc_broker_message_id:'synthetic'});
});
