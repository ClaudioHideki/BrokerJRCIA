import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import type {TenantTransaction} from '../../src/db/tenant-transaction.js';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';
import {createCentralDispatcher} from '../../src/modules/messaging/central-dispatcher.js';
import type {MessageContent} from '../../src/modules/messaging/types.js';

vi.mock('../../src/modules/messaging/central-transport.js',()=>{
 const context=async()=>({binding:{channelId:'channel',origin:'https://central.example.test',accountId:7,inboxId:9,
  destinationRevision:1,credentialVersion:1,ownerRevision:1},account:{}});
 return {readCentralTransportBinding:context,readCentralTransportContext:context};
});
vi.mock('../../src/modules/integrations/chatwoot-attendance-store.js',()=>({confirmChatwootMirrorAttempt:vi.fn()}));

const voice={type:'MEDIA',kind:'audio',voice:true,mediaId:'media',fileName:'voice.ogg'} as const;
const bytes=Buffer.from('synthetic');

// Exercise both paths of a lost POST receipt through the dispatcher, without a live central or DB.
async function reconcile(content:MessageContent,remoteText:string|null,options:{
 ack?:boolean;fileType?:string;wrongBytes?:boolean;missingAttachment?:boolean;
}={}){
 const receipt={id:'attempt',channel_id:'channel',integration_id:'integration',conversation_id:'conversation',
  remote_conversation_id:'101',message_id:'message',sender_id:'501',dispatch_proof:'proof',state:'UNKNOWN',
  ack_message_id:options.ack?'401':null,created_at:new Date(),origin:'https://central.example.test',
  destination_revision:1,credential_version:1,owner_revision:1};
 const attachment={id:111,message_id:401,account_id:7,file_type:options.fileType??'audio',file_size:bytes.length};
 const remote={id:401,account_id:7,inbox_id:9,conversation_id:101,content:remoteText,content_type:'text',
  attachments:content.type==='MEDIA'&&!options.missingAttachment?[attachment]:[],sender:{id:501,type:'user'},
  content_attributes:{jrc_broker_message_id:'message',jrc_broker_dispatch_proof:'proof'},
  message_type:1,private:false,status:'sent',created_at:Math.floor(Date.now()/1000)};
 const requests:string[]=[];
 const client=new ChatwootClient({baseUrl:receipt.origin,token:'synthetic',fetch:async(_url,init)=>{
  requests.push(String(init?.method));
  return Response.json({payload:[remote]});
 }});
 vi.spyOn(client,'attendanceConversation').mockResolvedValue({inbox_id:9} as Awaited<ReturnType<typeof client.attendanceConversation>>);
 const image=attachment.file_type==='image';
 const download=vi.spyOn(client,'downloadAttachment').mockResolvedValue({kind:image?'image':'audio',mimeType:image?'image/png':'audio/ogg',
  fileName:image?'image.png':'voice.ogg',bytes:options.wrongBytes?Buffer.from('different'):bytes});
 const sql:string[]=[];
 const tx={query:async(statement:string)=>{
  sql.push(statement);
  if(statement.startsWith('SELECT * FROM chatwoot_mirror_attempts'))return {rows:[receipt]};
  if(statement.startsWith('SELECT content'))return {rows:[{content,state:'UNKNOWN'}]};
  if(statement.startsWith('select m.sha256'))return {rows:[{sha256:createHash('sha256').update(bytes).digest('hex'),byte_size:bytes.length}]};
  return {rows:[]};
 }} as unknown as TenantTransaction;
 const dispatcher=createCentralDispatcher({enabled:true,client:()=>client,transact:async(_org,work)=>work(tx)});
 await dispatcher.runOnce('org');
 expect(requests).toEqual(['GET']);
 return {confirmed:sql.some(s=>s.startsWith('DELETE FROM messaging_outbox')),download};
}

it.each([true,false])('confirms an uncaptioned voice note with null content only after checking the attachment (ack=%s)',async ack=>{
 const result=await reconcile(voice,null,{ack});
 expect(result.download).toHaveBeenCalledWith(7,9,101,401,111);
 expect(result.confirmed).toBe(true);
});
it('accepts captions only when they match the sent media and rejects missing or altered attachments',async()=>{
 expect((await reconcile(voice,'')).confirmed).toBe(true);
 for(const change of [{missingAttachment:true},{fileType:'image'},{wrongBytes:true}]){
  expect((await reconcile(voice,null,change)).confirmed).toBe(false);
 }
 const image={type:'MEDIA',kind:'image',mediaId:'media',fileName:'image.png'} as const;
 expect((await reconcile(image,null,{fileType:'image'})).confirmed).toBe(true);
 expect((await reconcile({...image,caption:'required'},null,{fileType:'image'})).confirmed).toBe(false);
 expect((await reconcile({...image,caption:'required'},'required',{fileType:'image'})).confirmed).toBe(true);
});
it('rejects a text receipt without content and still requires an exact match',async()=>{
 for(const text of [null,'',' ']){
  expect((await reconcile({type:'TEXT',text:text??''},text)).confirmed).toBe(false);
 }
 expect((await reconcile({type:'TEXT',text:'hello'},null)).confirmed).toBe(false);
 expect((await reconcile({type:'TEXT',text:'hello'},'hello')).confirmed).toBe(true);
});
