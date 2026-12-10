import {describe,expect,it} from 'vitest';
import {chatCsatInvitation,chatCsatRating} from '../../src/modules/integrations/chatwoot-chat-csat.js';

describe('native in-chat CSAT evidence',()=>{
 const invitation={message_type:'template',content_type:'input_csat',private:false,sender:null,
  content_attributes:{branef_csat_chat:true,branef_protocol:'JRC-51-70',branef_attendance_id:4}};
 it('recognizes the native invitation only with its attendance and protocol',()=>{
  expect(chatCsatInvitation(invitation)).toEqual({protocol:'JRC-51-70',attendanceId:4});
  expect(chatCsatInvitation({...invitation,content_attributes:JSON.stringify(invitation.content_attributes)}))
   .toEqual({protocol:'JRC-51-70',attendanceId:4});
  for(const changed of [{private:true},{sender:{id:2,type:'user'}},{message_type:'incoming'},
   {content_attributes:{branef_csat_chat:true}}, {content_attributes:{branef_csat_chat:false}}])
   expect(chatCsatInvitation({...invitation,...changed})).toBeUndefined();
 });
 it('keeps a support request, menu choice outside the score and media outside CSAT',()=>{
  expect(chatCsatRating({type:'TEXT',text:' 5 '})).toBe(5);
  for(const content of [{type:'TEXT',text:'oi'}, {type:'TEXT',text:'5 preciso de ajuda'},
   {type:'TEXT',text:'0'}, {type:'TEXT',text:'10'}, {type:'MEDIA',caption:'5'}])
   expect(chatCsatRating(content)).toBeUndefined();
 });
});
