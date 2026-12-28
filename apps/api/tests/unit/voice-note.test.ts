import { expect, it, vi } from 'vitest';
import { MetaCloudClient, validateVoiceNote } from '@jrc/providers';
import { ChatwootClient } from '../../src/modules/integrations/chatwoot-client.js';
import { executeAutomation } from '../../src/modules/automations/engine.js';
import type { PublishedAutomation } from '../../src/modules/automations/types.js';
import { AutomationEntryConfigSchema, MediaEffectConfigSchema } from '@jrc/contracts';

const opus = (channels = 1) => {
  const bytes = new Uint8Array(47);
  bytes.set(Buffer.from('OggS')); bytes[5] = 2;
  bytes.set([1,19],26); bytes.set(Buffer.from('OpusHead'),28);
  bytes[36] = 1; bytes[37] = channels;
  return {kind:'audio' as const, fileName:'test.ogg',mimeType:'audio/ogg',bytes};
};
it('checks the identification packet before sending a voice note',()=>{
  expect(()=>validateVoiceNote(opus())).not.toThrow();
  for(const invalid of [opus(2), {...opus(),bytes:new Uint8Array(130)}, {...opus(),mimeType:'audio/mpeg'},
    {...opus(),bytes:opus().bytes.slice(0,42)}, {...opus(),caption:'caption'}])
    expect(()=>validateVoiceNote(invalid)).toThrow();
});
it('sends the voice flag only for explicitly requested audio via Cloud API',async()=>{
  const fetch=vi.fn(async(_url:unknown,_init:RequestInit={})=>new Response(JSON.stringify({messages:[{id:'wamid.synthetic'}]})));
  const client=new MetaCloudClient({accessToken:'synthetic',graphVersion:'v23.0',phoneNumberId:'123456789',wabaId:'987654321',fetch});
  const recipient='1'.repeat(11);
  await client.sendMedia(recipient,{kind:'audio',id:'123456',voice:true});
  await client.sendMedia(recipient,{kind:'audio',id:'123456'});
  await expect(client.sendMedia(recipient,{kind:'image',id:'123456',voice:true})).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls.map(call=>JSON.parse(String(call[1].body)).audio)).toEqual([{id:'123456',voice:true},{id:'123456'}]);
});
it('marks the outgoing JRC attachment, preserves ordinary audio and prevents forged incoming notes',async()=>{
  const fetch=vi.fn(async(_url:unknown,_init:RequestInit={})=>new Response(JSON.stringify({id:12})));
  const client=new ChatwootClient({baseUrl:'https://example.test',token:'synthetic',fetch});
  const outgoing={incoming:false,brokerMessageId:'synthetic'};
  await client.sendMedia(1,2,opus(),{...outgoing,voice:true});
  await client.sendMedia(1,2,opus(),outgoing);
  await expect(client.sendMedia(1,2,opus(),{...outgoing,voice:true,incoming:true})).rejects.toThrow();
  await expect(client.sendMedia(1,2,opus(2),{...outgoing,voice:true})).rejects.toThrow();
  expect(fetch.mock.calls.map(call=>(call[1].body as FormData).get('is_voice_message'))).toEqual(['true',null]);
});

const id='11111111-1111-4111-8111-111111111111';
const message={source:'SIMULATION_FIXTURE' as const,kind:'audio' as const,fileName:'sample.ogg'};
const media={mediaEffectVersion:2,channelId:id,target:'resultado',timeoutMs:12000,mediaId:id,mediaRevision:1,caption:'Bem-vindo',voice:true};
const entry={entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',audioInputVersion:1};
const flow=(data:Record<string,unknown>):PublishedAutomation=>({
  automationId:id,version:1,runtimeStateVersion:2,graph:{
    nodes:[{id:'start',type:'start',data},{id:'media',type:'media',data:media},{id:'end',type:'end',data:{}}]
      .map(n=>({...n,label:n.id,position:{x:0,y:0}})),
    edges:[{id:'begin',source:'start',target:'media',port:'next'},...['success','error','timeout'].map(port=>({id:port,source:'media',target:'end',port}))]
  },
});
it('rejects missing text alternatives and unsupported mode combinations',()=>{
  expect(MediaEffectConfigSchema.safeParse(media).success).toBe(true);
  expect(MediaEffectConfigSchema.safeParse({...media,caption:' '}).success).toBe(false);
  expect(AutomationEntryConfigSchema.safeParse({...entry,audioReplyMode:'GUESS'}).success).toBe(false);
  expect(AutomationEntryConfigSchema.safeParse({...entry,keywords:{terms:['abc'],mode:'EXACT',quantifier:'ANY',ignoreCase:true,ignoreAccents:true}}).success).toBe(false);
});
it('uses explicit audio preference only for that conversation',async()=>{
  const root=flow({...entry,audioReplyMode:'PREFERENCE'});
  const events={eventType:'MESSAGE' as const,now:new Date(),text:'áudio'};
  const choice=await executeAutomation(root,events,async()=>root,{runtimeStateVersion:2,automationId:id,version:1,
    nodeId:'media',variables:{preferenciaResposta:'Áudio'},steps:1,stack:[]});
  expect(choice.effects.map(effect=>effect.kind)).toEqual(['SEND_MEDIA']);
  const other=await executeAutomation(root,events,async()=>root);
  expect(other.effects.map(effect=>effect.kind)).toEqual(['SEND_TEXT']);
});
it('lets Flow read an already verified transcript only on a central opt-in',async()=>{
 const ref={source:'CENTRAL_ATTACHMENT_REFERENCE' as const,referenceId:id,kind:'audio' as const,fileName:'audio'};
 const input={eventType:'MESSAGE' as const,now:new Date(),text:'Uma visita',media:ref};
 const enabled=flow({...entry,audioTranscription:'JRC_READY'});
 expect((await executeAutomation(enabled,input,async()=>enabled)).state.variables.message).toBe('Uma visita');
 expect((await executeAutomation(flow(entry),input,async()=>enabled)).state.variables.message).toBe('');
 expect((await executeAutomation(enabled,{...input,media:message},async()=>enabled)).state.variables.message).toBe('');
});
it.each([['MATCH','SEND_MEDIA'],['TEXT','SEND_TEXT'],['PREFERENCE','SEND_TEXT']])('accepts a first audio only by opt in and applies %s',async(audioReplyMode,kind)=>{
  const root=flow({...entry,audioReplyMode});
  const input={eventType:'MESSAGE' as const,now:new Date(),text:'',media:message};
  const result=await executeAutomation(root,input,async()=>root);
  expect(result.effects.map(effect=>effect.kind)).toEqual([kind]);
  expect(result.effects[0]?.payload).toMatchObject(kind==='SEND_TEXT'?{text:media.caption}:{voice:true});
  expect(JSON.stringify(result.effects)).not.toContain(message.fileName);
  const textOnly=await executeAutomation(root,{eventType:'MESSAGE',now:new Date(),text:'Oi'},async()=>root);
  expect(textOnly.effects.map(effect=>effect.kind)).toEqual(['SEND_TEXT']);
  await expect(executeAutomation(flow({}),input,async()=>root)).rejects.toThrow('AUTOMATION_INPUT_MEDIA_VERSION_MISMATCH');
});
