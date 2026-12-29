import {expect,it} from 'vitest';
import {humanNotice,queueText,selfServiceGate} from '../../src/modules/automations/branef-hours.js';
import {withQueueNotice} from '../../src/modules/automations/branef-queue-notice.js';

const night=new Date('2026-12-25T16:00:00-03:00');
it('preserves other flow calendars and checks Sao Paulo at transfer',()=>{
 const root='8e6c59d4-7aee-47dc-9873-ad8ad59ba242';
 expect(selfServiceGate(root,'collect_schedule')).toBe(true);
 expect(selfServiceGate(root,'holiday')).toBe(false);
 expect(selfServiceGate('other','collect_schedule')).toBe(false);
 for(const time of ['24T16:59','25T15:59','28T09:00'])
   expect(humanNotice({},new Date('2026-12-'+time+':00-03:00'))).toBe(queueText);
 for(const time of ['24T17:00','25T16:00','26T12:00','27T14:00','28T08:59'])
   expect(humanNotice({},new Date('2026-12-'+time+':00-03:00'))).not.toBe(queueText);
});
it('one notice, one matching link, no guessed destination or leak',()=>{
 for(const [system,group] of Object.entries({sivisa_plus:{alagoinhas:17,itabuna:5,maringa:18},
   sisvisa:{bahia:15,avisa:4,serr:21,sgf:20,sisgtes:16},pgcp:{sesab:2,saeb:14,sedur:11}})){
   for(const [location,id] of Object.entries(group)){
     const text=humanNotice({system,location},night);
     expect(text.match(/https:/g)).toHaveLength(1);
     expect(text.endsWith('?id='+id)).toBe(true);
   }
 }
 expect(humanNotice({system:'pgcp',location:'maringa'},night)).not.toContain('https:');
 const integrationId='740ad381-064e-4c83-8cac-0f4eb53c55f0',scope='org/ch/'+integrationId+'/3/13';
 const payload={handoffVersion:1,destination:{integrationId,accountId:3,inboxId:13},target:{teamId:2},
   intakeRequest:{input:{system:'pgcp',location:'saeb',email:'private@example.invalid'}}};
 const effects=[{nodeId:'team',ordinal:0,kind:'HANDOFF' as const,payload}];
 const sent=withQueueNotice('org','ch',effects,scope,night);
 expect(sent).toHaveLength(2);
 expect(sent[0]!.payload.text).toContain('?id=14');
 expect(sent[0]!.payload.text).not.toContain('@');
 expect(withQueueNotice('org','ch',sent,scope,night)).toEqual(sent);
 expect(withQueueNotice('other','ch',effects,scope,night)).toEqual(effects);
});
