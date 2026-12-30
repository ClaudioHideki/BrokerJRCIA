import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {ensureQrChannel} from '../../src/modules/messaging/qr-service.js';
import {createStandbyIngestor} from '../../src/modules/meta-onboarding/standby.js';
import {canDispatch} from '../../src/modules/meta-onboarding/observation.js';
import {createMetaIngestor} from '../../src/modules/messaging/ingest.js';
import {createPartnerWebhook} from '../../src/modules/meta-onboarding/partner-webhook.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {persistQrHistoryPage} from '../../src/modules/history-import/qr-writer.js';
import {createChatwootService,type ChatwootOptions} from '../../src/modules/integrations/chatwoot-service.js';
import {createChatwootWorker} from '../../src/modules/integrations/chatwoot-worker.js';
let db:Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async()=>{db=await attendanceDatabase();});afterAll(async()=>{await db?.dispose();});
async function fixture(supported=true,meta=false){
 const tenant=await seedAttendanceTenant(db.database,false);
 const channel=meta?tenant.channel:await db.transact(tenant.org,async tx=>{
  const provider=(await tx.query("INSERT INTO provider_accounts(organization_id,provider,name) VALUES($1,'BAILEYS','History') RETURNING id",[tenant.org])).rows[0].id;
  const instance=(await tx.query("INSERT INTO instances(organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,'History',$3,'CONNECTED') RETURNING id",[tenant.org,provider,randomUUID()])).rows[0].id;
  return(await ensureQrChannel(tx,tenant.org,instance)).id;
 });
 const calls:Array<{path:string;method:string;body:Record<string,unknown>}>=[],remote=new Map<string,number>();let integration='',loseResponse=false,loseBootstrap=false,raceLiveMap=false;
 const options:ChatwootOptions={baseUrl:`https://${tenant.org}.example.test`,publicOrigin:'https://broker.test',encryptionKey:Buffer.alloc(32,7).toString('base64'),
  transact:db.transact,resolveIntegration:async()=>tenant.org,async fetch(input,init){
   const path=new URL(String(input)).pathname,method=init?.method??'GET',body=init?.body?JSON.parse(String(init.body)):{};calls.push({path,method,body});
   if(path.endsWith('/live-ingress/v1/capability'))return new Response('{}',{status:404});
   if(path==='/api/v1/profile')return Response.json({accounts:[{id:1,role:'administrator'}]});
   if(path.endsWith('/inboxes')&&method==='POST')return Response.json({id:31,name:'History',channel_type:'Channel::Api',secret:'synthetic-callback',webhook_url:body.channel.webhook_url});
   if(path.endsWith('/jrc_history_import/inboxes/31'))return supported?Response.json({protocol:'jrc-history-import/1',account_id:1,inbox_id:31,organization_id:tenant.org,integration_id:integration,supports_text:true,supports_silent_bootstrap:true}):new Response('{}',{status:404});
   if(path.endsWith('/jrc_history_import/inboxes/31/bootstrap')){
    if(loseBootstrap){loseBootstrap=false;throw new Error('synthetic disconnect after silent bootstrap commit');}
    if(raceLiveMap)await db.transact(tenant.org,tx=>tx.query(`INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
      SELECT $1,$2,id,41,'synthetic-source',77 FROM messaging_conversations WHERE organization_id=$1 AND channel_id=$3
      ON CONFLICT(organization_id,integration_id,conversation_id) DO NOTHING`,[tenant.org,integration,channel]));
    return Response.json({protocol:'jrc-history-import/1',account_id:1,inbox_id:31,organization_id:tenant.org,integration_id:integration,
      contact_id:41,source_id:'synthetic-source',conversation_id:51,broker_contact_id:body.broker_contact_id,broker_conversation_id:body.broker_conversation_id});
   }
   if(path.endsWith('/inboxes/31'))return Response.json({id:31,name:'History',channel_type:'Channel::Api',greeting_enabled:false,enable_auto_assignment:false});
   if(path.endsWith('/inboxes/31/agent_bot'))return Response.json({});
   if(path.endsWith('/contacts/search'))return Response.json({payload:[]});
   if(path.endsWith('/contacts'))return Response.json({payload:{contact:{id:41}}});
   if(path.endsWith('/contact_inboxes'))return Response.json({source_id:'synthetic-source'});
   if(path.endsWith('/conversations')&&method==='POST')return Response.json({id:51});
   if(path.endsWith('/jrc_history_import')&&method==='POST'){
    if(!remote.has(body.broker_message_id))remote.set(body.broker_message_id,remote.size+61);
    if(loseResponse){loseResponse=false;throw new Error('synthetic disconnect after historical commit');}
    return Response.json({protocol:'jrc-history-import/1',account_id:1,inbox_id:31,conversation_id:Number(path.split('/conversations/')[1]?.split('/')[0]),organization_id:tenant.org,integration_id:integration,broker_message_id:body.broker_message_id,id:remote.get(body.broker_message_id)});
   }
   if(path.endsWith('/messages')&&method==='POST')return Response.json({id:91});
   if(method==='PATCH')return Response.json({});
   throw new Error('Unexpected synthetic route '+path);
  }};
 const service=createChatwootService(options);await service.bindAccount(tenant.org,{accountId:1,token:'synthetic-only'});await service.connect(tenant.org,{channelId:channel,name:'History'});
 integration=(await db.transact(tenant.org,tx=>tx.query('SELECT id FROM chatwoot_connections WHERE channel_id=$1',[channel]))).rows[0].id;
 const record=(id:string,fromMe=false)=>({ordinal:0,providerMessageId:id,remoteJid:'15550000001@s.whatsapp.net',fromMe,messageTimestamp:Math.floor(Date.now()/1000)-86400,text:'Archived synthetic text',displayName:'Synthetic'});
 const write=(id:string,fromMe=false)=>db.transact(tenant.org,tx=>persistQrHistoryPage(tx,tenant.org,channel,[record(id,fromMe)]));
 const jobs=()=>db.transact(tenant.org,tx=>tx.query('SELECT status,last_error,payload FROM integration_jobs WHERE integration_id=$1 ORDER BY created_at,id',[integration])).then(result=>result.rows);
 return{...tenant,integration,channel,record,write,remote,calls,options,jobs,worker:()=>createChatwootWorker(options),loseNextResponse:()=>{loseResponse=true;},loseNextBootstrap:()=>{loseBootstrap=true;},raceLiveMapping:()=>{raceLiveMap=true;}};
}
async function metaFixture(supported=true){
 const f=await fixture(supported,true);
 const phone='1'+String(Math.floor(100000000+Math.random()*900000000));
 const waba='2'+phone;
 await db.database.pool.query('UPDATE messaging_channels SET phone_number_id=$2,waba_id=$3 WHERE id=$1',[f.channel,phone,waba]);
 await db.transact(f.org,async tx=>{
  await tx.query('SELECT claim_meta_waba($1)',[waba]);
  await tx.query(`INSERT INTO meta_connections(id,organization_id,channel_id,waba_id,phone_number_id,encrypted_token,graph_version,status)
    VALUES(gen_random_uuid(),$1,$2,$3,$4,'synthetic','v26.0','READY')`,[f.org,f.channel,waba,phone]);
 });
 const scope=[f.org,f.channel,f.integration,'31','1',waba,phone].join('/');
 const message={from:'12025550123',timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'synthetic'},id:'wamid.test'};
 const metadata={phone_number_id:phone};
 const passive=(target=scope)=>createStandbyIngestor({scope:target,transact:db.transact})(waba,{
  messaging_product:'whatsapp',metadata,standby:{messages:[message,message],message_echoes:[message],statuses:[message]}
 });
 const live=()=>createMetaIngestor({transact:db.transact,bindings:{[phone]:{organizationId:f.org,channelId:f.channel}},
   repository:createPostgresMessagingRepository()})({object:'whatsapp_business_account',entry:[{id:waba,
    changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata,messages:[message]}}]}]});
 f.calls.length=0;
 const observe=(standby:unknown)=>createStandbyIngestor({scope,transact:db.transact})(waba,{messaging_product:'whatsapp',metadata,standby});
 return {...f,passive,live,scope,observe,message};
}
it('app parceiro vincula o destino e descarta reentregas antes de gravar contato e mídia',async()=>{
 const f=await metaFixture(), pool=db.database.pool;
 const [,,,,,waba,phone]=f.scope.split('/');
 await pool.query(`UPDATE messaging_channels ch SET credential_reference='meta-db:'||mc.id::text
   FROM meta_connections mc WHERE ch.id=$1 AND mc.channel_id=ch.id`,[f.channel]);
 const make=(scope:string)=>createPartnerWebhook({META_PARTNER_MODE:'LIVE',META_PARTNER_SCOPE:scope,
  META_PARTNER_TRANSPORT_SCOPE:scope,META_PARTNER_TRANSPORT_TOKEN:'e'.repeat(32),META_PARTNER_TRANSPORT_APP_ID:'44111',
  META_APP_SECRET:'a'.repeat(32),META_WEBHOOK_VERIFY_TOKEN:'b'.repeat(32),
  META_PARTNER_APP_SECRET:'c'.repeat(32),META_PARTNER_VERIFY_TOKEN:'d'.repeat(32)},db.transact)!;
 const receiver=make(f.scope+'/1');
 const body=(media:string)=>({object:'whatsapp_business_account' as const,entry:[{id:waba,changes:[{
  field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phone},
  messages:[{...f.message,type:'audio',audio:{id:media,voice:true}}]}}]}]});
 for(const [index,value] of [[0,randomUUID()],[1,randomUUID()],[2,randomUUID()],[3,'32'],[4,'2'],[7,'2']] as const){
  const parts=(f.scope+'/1').split('/');parts[index]=value;
  await expect(make(parts.join('/')).ingest(body('81900'))).rejects.toThrow('PARTNER_DESTINATION_UNAVAILABLE');
 }
 const counts=async()=> (await pool.query(`SELECT
   (SELECT count(*)::int FROM messaging_messages WHERE organization_id=$1) messages,
   (SELECT count(*)::int FROM messaging_media WHERE organization_id=$1) media,
   (SELECT count(*)::int FROM messaging_inbox_events WHERE organization_id=$1) events`,[f.org])).rows[0];
 expect(await counts()).toEqual({messages:0,media:0,events:0});
 await Promise.all(['81901','81902'].map(media=>receiver.ingest(body(media))));
 await receiver.ingest(body('81903'));
 await f.live();
 expect(await counts()).toEqual({messages:1,media:1,events:1});
 await pool.query("UPDATE meta_connections SET token_expires_at=now()-interval '1 hour' WHERE channel_id=$1",[f.channel]);
 await expect(receiver.ingest(body('81904'))).rejects.toThrow('PARTNER_DESTINATION_UNAVAILABLE');
});
describe('Meta standby with the real PostgreSQL ledger and a synthetic central',()=>{
 it('fails closed on loss of thread control and blocks even a template or an already claimed send while observing',async()=>{
  const f=await metaFixture(),repo=createPostgresMessagingRepository();
  const sender=f.message.from, [, , , , ,waba,phone]=f.scope.split('/');
  const receive=createStandbyIngestor({scope:f.scope,transact:db.transact});
  const notify=(type:string,offset:number)=>receive(waba!,{messaging_product:'whatsapp',
    sender:{phone_number:sender},recipient:{phone_number_id:phone},type,timestamp:String(Number(f.message.timestamp)+offset),
    [type]:{previous_owner_role:'utility',new_owner_role:'customer_service'}},'messaging_handovers');
  await f.live();
  const convo=(await db.database.pool.query('SELECT conversation_id FROM messaging_messages WHERE organization_id=$1',[f.org])).rows[0].conversation_id;
  const allowed=()=>db.transact(f.org,tx=>canDispatch(tx,f.org,f.channel,convo,{META_HANDOVER_TARGET:f.scope}));
  expect(await allowed()).toBe(false);
  await notify('control_passed',-10);expect(await allowed()).toBe(true);
  await notify('control_taken',-1);await notify('control_passed',-8);expect(await allowed()).toBe(false);
  const input={organizationId:f.org,channelId:f.channel,conversationId:convo,id:randomUUID(),source:'OPERATOR' as const,
   content:{type:'TEXT' as const,text:'local only'},idempotencyKey:randomUUID(),bodyHash:'synthetic-hash',policy:{requireOptIn:false}};
  const claim=await db.transact(f.org,async tx=>{
   await repo.enqueueOutgoing(tx,input);
   return (await repo.claimOutgoing(tx,{organizationId:f.org,workerId:randomUUID(),now:new Date(Date.now()+1000),leaseMs:30000,limit:1}))[0]!;
  });
  const prior=process.env.META_OBSERVER_GUARD;
  try{
   process.env.META_OBSERVER_GUARD=f.scope;
   await expect(db.transact(f.org,tx=>repo.enqueueOutgoing(tx,{...input,id:randomUUID(),idempotencyKey:randomUUID(),
    content:{type:'TEMPLATE',name:'sample',language:'pt_BR',variables:[]}}))).rejects.toThrow('META_OBSERVER_READ_ONLY');
   expect(await db.transact(f.org,tx=>repo.validateClaim(tx,{organizationId:f.org,messageId:input.id,leaseToken:claim.leaseToken})))
     .toEqual({eligible:false,reason:'META_OBSERVER_READ_ONLY'});
  }finally{if(prior===undefined)delete process.env.META_OBSERVER_GUARD;else process.env.META_OBSERVER_GUARD=prior}
 });
 it('limits the measuring window to the designated controlled sender including echoes and receipts',async()=>{
  const f=await metaFixture(),scope=f.scope.split('/');
  await createStandbyIngestor({scope:f.scope,only:'12025550121',transact:db.transact})(scope[5]!,{messaging_product:'whatsapp',
   metadata:{phone_number_id:scope[6]},standby:{messages:[f.message],statuses:[{...f.message,recipient_id:f.message.from,status:'delivered'}],
    message_echoes:[{...f.message,message:{...f.message,to:f.message.from}}]}});
  expect(await f.jobs()).toEqual([]);
  expect((await db.database.pool.query('SELECT id FROM messaging_inbox_events WHERE organization_id=$1',[f.org])).rows).toEqual([]);
 });
 it('imports an external reply once, handles out-of-order receipts without creating delivery jobs',async()=>{
  const f=await metaFixture(),id='wamid.reply',to=f.message.from,timestamp=f.message.timestamp;
  const echo=()=>f.observe({message_echoes:[{id,timestamp,message:{type:'text',to,text:{body:'External text'}}}]});
  const ack=(status:string)=>f.observe({statuses:[{id,recipient_id:to,timestamp,status}]});
  await f.passive();await f.worker().runOnce(f.org);
  await ack('delivered');await Promise.all([echo(),echo(),echo()]);
  await f.worker().runOnce(f.org);
  await ack('read');await ack('sent');await echo();await f.worker().runOnce(f.org);
  const output=f.calls.filter(x=>x.path.endsWith('/jrc_history_import')&&x.body.direction==='outgoing').map(x=>x.body);
  expect(output.map(x=>x.status)).toEqual(['delivered','read']);
  expect(output[0]).toMatchObject({content:'External text',observed:true});
  expect(f.remote.size).toBe(2);
  expect((await db.database.pool.query("SELECT source,state,is_historical FROM messaging_messages WHERE organization_id=$1 AND direction='OUTGOING'",[f.org])).rows)
    .toEqual([{source:'EXTERNAL_OBSERVED',state:'READ',is_historical:true}]);
  for(const table of ['messaging_bot_jobs','messaging_outbox','chatwoot_attendance_controls'])
   expect((await db.database.pool.query('SELECT 1 FROM '+table+' WHERE organization_id=$1',[f.org])).rows).toEqual([]);
 });
 it('isolates non-phone identities and never links hidden sender numbers by guessing',async()=>{
  const f=await metaFixture();
  await f.observe({messages:[{...f.message,from:undefined,from_user_id:'BR.abcd123456789'}]});
  await f.worker().runOnce(f.org);
  const body=f.calls.find(c=>c.path.endsWith('/bootstrap'))?.body;
  expect(body?.phone).toMatch(/^bsuid_[0-9a-f]{64}$/);
  expect(JSON.stringify(body)).not.toContain('BR.abcd123456789');
  expect(f.remote.size).toBe(1);
 });
 it('handles concurrent deliveries and a later normal copy once with no bot or outbox',async()=>{
  const f=await metaFixture();
  await Promise.all([f.passive(),f.passive(),f.passive()]);
  await f.live();
  expect(await f.jobs()).toMatchObject([{status:'HISTORY_PENDING',payload:{historical:true,metaStandby:{inbox:'31'}}}]);
  await f.worker().runOnce(f.org);
  await f.passive();await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{status:'SUCCEEDED'}]);
  expect(f.remote.size).toBe(1);
  expect(f.calls.filter(c=>c.method==='POST').map(c=>c.path.split('/').pop())).toEqual(['bootstrap','jrc_history_import']);
  expect((await db.database.pool.query(`SELECT is_historical FROM messaging_messages WHERE organization_id=$1`,[f.org])).rows).toEqual([{is_historical:true}]);
  for(const table of ['messaging_bot_jobs','messaging_outbox','chatwoot_attendance_controls']){
   expect((await db.database.pool.query('SELECT 1 FROM '+table+' WHERE organization_id=$1',[f.org])).rows).toEqual([]);
  }
 });
 it('does not mirror live messages again or import outside the authorized inbox and revision',async()=>{
  const f=await metaFixture();
  await f.passive(f.scope.replace('/31/1/','/32/1/'));await f.passive(f.scope.replace('/31/1/','/31/2/'));
  expect(await f.jobs()).toEqual([]);
  await f.live();await f.passive();
  expect(await f.jobs()).toMatchObject([{status:'PENDING'}]);
 });
 it('never falls back to a live message when the central denies the capability',async()=>{
  const f=await metaFixture(false);await f.passive();await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{last_error:'CHATWOOT_HISTORY_UNSUPPORTED'}]);
  expect(f.calls.some(c=>c.method==='POST')).toBe(false);
 });
 it('does not send a queued copy to a changed destination',async()=>{
  const f=await metaFixture();await f.passive();
  await db.database.pool.query('UPDATE chatwoot_destinations SET revision=revision+1 WHERE organization_id=$1',[f.org]);
  await f.worker().runOnce(f.org);
  expect(f.calls.some(c=>c.method==='POST')).toBe(false);
  expect(f.remote.size).toBe(0);
  expect(await f.jobs()).toMatchObject([{status:'FAILED',last_error:'CHATWOOT_HISTORY_RECEIPT_CONFLICT'}]);
 });
 it('recovers a lost import receipt with the same ID and never authorizes a reply',async()=>{
  const f=await metaFixture();await f.passive();f.loseNextResponse();
  await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{status:'HISTORY_PENDING',payload:{metaStandby:{inbox:'31'}}}]);
  await db.transact(f.org,tx=>tx.query('UPDATE integration_jobs SET available_at=now() WHERE organization_id=$1',[f.org]));
  await f.worker().runOnce(f.org);
  expect(f.remote.size).toBe(1);
  expect(await f.jobs()).toMatchObject([{status:'SUCCEEDED'}]);
  const repo=createPostgresMessagingRepository(),id=randomUUID();
  await db.transact(f.org,async tx=>{
   const convo=(await tx.query('SELECT conversation_id FROM messaging_messages WHERE organization_id=$1',[f.org])).rows[0].conversation_id;
   await repo.enqueueOutgoing(tx,{organizationId:f.org,channelId:f.channel,conversationId:convo,id,source:'OPERATOR',
    content:{type:'TEXT',text:'must stay local'},idempotencyKey:randomUUID(),bodyHash:'synthetic-hash',policy:{requireOptIn:false}});
   expect(await repo.claimOutgoing(tx,{organizationId:f.org,workerId:randomUUID(),now:new Date(Date.now()+1000),leaseMs:30000,limit:1})).toEqual([]);
   expect((await tx.query('SELECT canonical_error_code FROM messaging_messages WHERE id=$1',[id])).rows[0].canonical_error_code)
    .toBe('CUSTOMER_SERVICE_WINDOW_CLOSED');
  });
 });
});
describe('historical central import without live message side effects',()=>{
 it('keeps new historical work out of the pending lane consumed by older deployed workers',async()=>{
  const f=await fixture();await f.write('rollback-fence');
  const legacy=(await db.transact(f.org,tx=>tx.query("SELECT id FROM integration_jobs WHERE organization_id=$1 AND status='PENDING'",[f.org]))).rows;
  expect(legacy).toEqual([]);expect(await f.jobs()).toMatchObject([{status:'HISTORY_PENDING'}]);
 });
 it('uses only the explicit history endpoint for both directions and preserves original timestamps',async()=>{
  const f=await fixture();await f.write('in');await f.write('out',true);f.calls.length=0;
  const timestamps=(await db.transact(f.org,tx=>tx.query('SELECT created_at FROM messaging_messages WHERE channel_id=$1 ORDER BY sequence_number',[f.channel]))).rows.map(row=>Math.floor(row.created_at.getTime()/1000));
  await f.worker().runOnce(f.org);await f.worker().runOnce(f.org);
  const imports=f.calls.filter(call=>call.path.endsWith('/jrc_history_import'));
  expect(imports,JSON.stringify({jobs:await f.jobs(),calls:f.calls.map(call=>[call.method,call.path])})).toHaveLength(2);expect(imports.map(call=>call.body.direction)).toEqual(['incoming','outgoing']);
  expect(imports.map(call=>call.body.occurred_at)).toEqual(timestamps);
  expect(f.calls.filter(call=>call.path.endsWith('/messages'))).toEqual([]);
  expect(f.calls.filter(call=>call.method==='POST'&&/\/(contacts|contact_inboxes|conversations)$/.test(call.path))).toEqual([]);
  expect(f.remote.size).toBe(2);expect((await f.jobs()).map(job=>job.status)).toEqual(['SUCCEEDED','SUCCEEDED']);
  expect((await db.transact(f.org,tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[f.org]))).rows).toEqual([]);
 });
 it('never falls back to live POSTs when the central lacks the historical capability',async()=>{
  const f=await fixture(false);await f.write('unsupported');f.calls.length=0;await f.worker().runOnce(f.org);
  expect(f.calls.filter(call=>call.method!=='GET')).toEqual([]);
  expect(await f.jobs()).toMatchObject([{status:'FAILED',last_error:'CHATWOOT_HISTORY_UNSUPPORTED'}]);
 });
 it('retries a silently committed bootstrap after response loss without using ordinary contact or conversation creation',async()=>{
  const f=await fixture();await f.write('bootstrap-retry');f.loseNextBootstrap();f.calls.length=0;await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{status:'HISTORY_PENDING',payload:{operation:'IMPORT_HISTORY'}}]);
  await db.transact(f.org,tx=>tx.query('UPDATE integration_jobs SET available_at=now() WHERE organization_id=$1',[f.org]));
  await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{status:'SUCCEEDED'}]);
  expect(f.calls.filter(call=>call.method==='POST'&&/\/(contacts|contact_inboxes|conversations)$/.test(call.path))).toEqual([]);
  const requests=f.calls.filter(call=>call.path.endsWith('/bootstrap')).map(call=>call.body);
  expect(requests).toHaveLength(2);expect(requests[0]).toEqual(requests[1]);expect(f.remote.size).toBe(1);
 });
 it('recovers an ambiguous historical response with the same identity without blocking the live lane',async()=>{
  const f=await fixture();await f.write('ambiguous');f.loseNextResponse();await f.worker().runOnce(f.org);
  expect((await f.jobs())[0].last_error).toBe('CHATWOOT_HISTORY_UNAVAILABLE');
  expect(await f.jobs()).toMatchObject([{status:'HISTORY_PENDING',payload:{operation:'IMPORT_HISTORY'}}]);
  await db.transact(f.org,tx=>tx.query("UPDATE integration_jobs SET available_at=now() WHERE organization_id=$1",[f.org]));
  await f.worker().runOnce(f.org);expect(f.remote.size).toBe(1);
  expect((await f.jobs()).map(job=>job.status)).toEqual(['SUCCEEDED']);
 });
 it('uses the persisted live mapping when it wins the race with silent historical bootstrap',async()=>{
  const f=await fixture();await f.write('mapping-race');f.raceLiveMapping();f.calls.length=0;
  await f.worker().runOnce(f.org);
  expect(await f.jobs()).toMatchObject([{status:'SUCCEEDED'}]);
  expect(f.calls.filter(call=>call.path.endsWith('/jrc_history_import')).map(call=>call.path)).toEqual(['/api/v1/accounts/1/conversations/77/jrc_history_import']);
 });
 it('prioritizes a new live message over the historical backlog',async()=>{
  const f=await fixture();await f.write('old');
  await db.transact(f.org,tx=>tx.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,upstream_message_id,content,state)
   SELECT $1,$2,id,'INCOMING','CONTACT','new-live','{"type":"TEXT","text":"New live text"}','DELIVERED' FROM messaging_conversations WHERE channel_id=$2`,[f.org,f.channel]));
  f.calls.length=0;await f.worker().runOnce(f.org);
  expect(f.calls.filter(call=>call.path.endsWith('/messages')).map(call=>call.body.content)).toEqual(['New live text']);
  expect(f.remote.size).toBe(0);
 });
 it('recovers an expired lease only after reaching the idempotent historical import phase',async()=>{
  const f=await fixture();await f.write('expired');
  await db.transact(f.org,tx=>tx.query(`UPDATE integration_jobs SET status='RUNNING',lease_token=gen_random_uuid(),lease_expires_at=now()-interval '1 minute',
   payload=payload||'{"operation":"IMPORT_HISTORY"}'::jsonb WHERE organization_id=$1`,[f.org]));
  await f.worker().runOnce(f.org);expect(f.remote.size).toBe(1);expect(await f.jobs()).toMatchObject([{status:'SUCCEEDED'}]);
 });
 it('updates an already mapped historical acknowledgement through the same silent protocol',async()=>{
  const f=await fixture();await f.write('status-later',true);await f.worker().runOnce(f.org);
  await db.transact(f.org,tx=>tx.query("UPDATE messaging_messages SET state='READ' WHERE channel_id=$1",[f.channel]));
  await f.worker().runOnce(f.org);
  expect(f.calls.filter(call=>call.path.endsWith('/jrc_history_import')).map(call=>call.body.status)).toEqual(['sent','read']);
  expect(f.calls.filter(call=>call.path.endsWith('/messages')||call.method==='PATCH'&&call.path.includes('/messages/'))).toEqual([]);
  expect(f.remote.size).toBe(1);
 });
});
