import {randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {createMetaOnboardingWebhook} from '../../src/modules/meta-onboarding/webhook.js';
import {readStandby,createStandbyIngestor} from '../../src/modules/meta-onboarding/standby.js';

const message={id:'wamid.test',type:'text',from:'12025550123',timestamp:'1700000000',text:{body:'teste'}};
const value={messaging_product:'whatsapp',metadata:{phone_number_id:'67890'},standby:{messages:[message]}};
const entry=(field:string)=>({id:'12345',changes:[{field,value}]});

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
