import {randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {createMetaOnboardingWebhook} from '../../src/modules/meta-onboarding/webhook.js';
import {readStandby,createStandbyIngestor} from '../../src/modules/meta-onboarding/standby.js';
import {observations, parseControl, observerChannel} from '../../src/modules/meta-onboarding/observation.js';

const message={id:'wamid.test',type:'text',from:'12025550123',timestamp:'1700000000',text:{body:'teste'}};
const value={messaging_product:'whatsapp',metadata:{phone_number_id:'67890'},standby:{messages:[message]}};
const entry=(field:string)=>({id:'12345',changes:[{field,value}]});

it('keeps the business side separate and does not expose media keys, tokens or form secrets',()=>{
 const metadata={id:'wamid.external',timestamp:message.timestamp};
 const build=(m:unknown)=>observations({message_echoes:[{...metadata,message:m}]},'test');
 expect(build({to:message.from,type:'text',text:{body:'Business'}}).echoes[0]).toMatchObject({text:'Business',from:message.from});
 expect(build({to:message.from,type:'document',document:{filename:'file.pdf',link:'private',id:'secret'}}).echoes[0]?.text).toContain('file.pdf');
 expect(JSON.stringify(build({to:message.from,type:'image',image:{link:'private',id:'secret'}}))).not.toMatch(/secret|private/);
 expect(build({to:'invalid',type:'text',text:{body:'invalid'}}).echoes).toHaveLength(0);
 const form=observations({messages:[{...message,type:'interactive',interactive:{type:'nfm_reply',nfm_reply:{response_json:'secret'}}}]},'test');
 expect(form.incoming[0]?.text).toContain('Formulário');expect(JSON.stringify(form)).not.toContain('secret');
});
it('pins a handover to the recipient asset and never accepts sender metadata as authority',()=>{
 const c={messaging_product:'whatsapp',type:'control_taken',sender:{phone_number:message.from},recipient:{phone_number_id:'67890'},
   timestamp:message.timestamp,control_taken:{new_owner_role:'escalation',previous_owner_role:'customer_service',metadata:'private'}};
 expect(parseControl(c,'67890','org')).toMatchObject({kind:'control_taken'});
 expect(parseControl(c,'12345','org')).toBeUndefined();
 expect(JSON.stringify(parseControl(c,'67890','org'))).not.toContain('private');
 const org=randomUUID(),channel=randomUUID(),target=[org,channel,randomUUID(),'31','2','12345','123456'].join('/');
 expect(observerChannel(org,channel,{META_OBSERVER_GUARD:target})).toBe(true);
 expect(observerChannel(org,randomUUID(),{META_OBSERVER_GUARD:target})).toBe(false);
});

it('dispatches passive changes separately, after all normal changes even across entries',async()=>{
 const calls:string[]=[];
 const webhook=createMetaOnboardingWebhook({
  ingestMessages:async p=>{expect(p).toEqual({object:'whatsapp_business_account',entry:[entry('messages')]});calls.push('normal')},
  ingestStandby:async(waba,v)=>{expect(waba).toBe('12345');expect(v).toEqual(value);calls.push('passive')},
  findWaba:async()=>[],managementUpdated:vi.fn(),refreshConnection:vi.fn()
 });
 await webhook({object:'whatsapp_business_account',entry:[entry('standby'),entry('unknown'),entry('messages')]});
 expect(calls).toEqual(['normal','passive']);
});

it('isolates inbound text from statuses, business echoes, invalid identities and malformed siblings',()=>{
 const invalid=[null,{}, {...message,from:undefined,from_user_id:'US.123'}, {...message,timestamp:'99999999999'},
  {...message,id:''},{...message,text:{body:'bad\0value'}},{...message,type:'unknown'}];
 expect(readStandby({...value,standby:{message_echoes:[message],statuses:[message]}})).toEqual([]);
 expect(readStandby({...value,standby:{messages:[...invalid,message,message]}})).toEqual([
  {id:message.id,from:message.from,text:'teste',occurredAt:new Date(1700000000000)}
 ]);
 expect(readStandby({...value,messaging_product:'other'})).toEqual([]);
 expect(readStandby({...value,standby:undefined,messages:[message]})).toEqual([]);
});
it('mirrors selections and media labels without fetching files, submitting flows or saving the raw payload',()=>{
 const data=[{type:'interactive',interactive:{type:'list_reply',list_reply:{title:'Ajuda',id:'private'}}},
  {type:'image',image:{caption:'foto',id:'private'}},{type:'button',button:{text:'OK',payload:'private'}}];
 const result=readStandby({...value,standby:{messages:data.map((item,i)=>({...message,id:'wamid.'+i,...item}))}});
 expect(result.map(x=>x.text)).toEqual(['Ajuda','[Imagem] foto','OK']);
 expect(JSON.stringify(result)).not.toContain('private');
});
it('requires explicit scope and does not even query unrelated assets',async()=>{
 const transact=vi.fn(async()=>{throw Error('unexpected query')});
 const target=[randomUUID(),randomUUID(),randomUUID(),'42','1','12345','67890'].join('/');
 for(const [scope,phone] of [[undefined,'67890'],[target,'67891']] as const){
  await createStandbyIngestor({scope,transact})('12345',{...value,metadata:{phone_number_id:phone}});
 }
 await createStandbyIngestor({scope:target,transact})('11111',value);
 expect(transact).not.toHaveBeenCalled();
 expect(()=>createStandbyIngestor({scope:'*',transact})).toThrow('INVALID_META_STANDBY_TARGET');
});
