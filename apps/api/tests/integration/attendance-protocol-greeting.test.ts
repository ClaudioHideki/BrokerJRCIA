import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createProtocolGreeting} from '../../src/modules/automations/protocol-greeting.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {initializeChatwootAttendanceMap} from '../../src/modules/integrations/chatwoot-attendance-store.js';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';
import type {OutboxRow} from '../../src/modules/automations/repository.js';
import {createHash} from 'node:crypto';

describe('canonical attendance greeting with real tenant transactions',()=>{
 let db:Awaited<ReturnType<typeof attendanceDatabase>>;
 beforeAll(async()=>{db=await attendanceDatabase();},60000);
 afterAll(async()=>{await db?.dispose();});
 it('holds a retained assignment until the live mirror reopens the same contact in the central',async()=>{
  const t=await seedAttendanceTenant(db.database);
  await db.database.pool.query("update chatwoot_destinations set approval_status='APPROVED' where organization_id=$1",[t.org]);
  await db.database.pool.query("insert into chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id) values($1,$2,$3,41,'synthetic',51)",[t.org,t.integration,t.conversation]);
  const scope={...t.scope,credentialRevision:1};
  const canonical={id:51,account_id:7,inbox_id:9,status:'resolved',updated_at:100,meta:{sender:{id:41},assignee:{id:12,type:'user'},team:{id:4}},
    branef_resolution:{enabled:true,menu_reentry:true}};
  const state=async()=> (await db.database.pool.query('select state from chatwoot_attendance_controls where organization_id=$1 and conversation_id=$2',[t.org,t.conversation])).rows[0].state;
  await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical,rotated:true}));
  expect(await state()).toBe('INITIALIZING');
  const pending={...canonical,status:'pending',updated_at:105,meta:{sender:{id:41},team:null,assignee:null}};
  await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical:pending}));
  expect(await state()).toBe('READY');
  await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical:{...canonical,status:'open',updated_at:106}}));
  expect(await state()).toBe('HUMAN');
  await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical:pending}));
  expect(await state()).toBe('HUMAN');
 });
 it('queues once with the confirmed protocol and retains its exact text after remote reentry',async()=>{
  const t=await seedAttendanceTenant(db.database),execution=randomUUID(),outbox=randomUUID(),lease=randomUUID(),binding=randomUUID();
  await db.database.pool.query('insert into flow_features(organization_id,enabled) values($1,true)',[t.org]);
  await db.database.pool.query("update chatwoot_destinations set approval_status='APPROVED' where organization_id=$1",[t.org]);
  await db.database.pool.query("update messaging_channels set bot_public_id=$2,bot_origin_reference='jrc-automation-v2' where id=$1",[t.channel,t.automation]);
  await db.database.pool.query('insert into automation_bindings(organization_id,id,automation_id,version,channel_id) values($1,$2,$3,1,$4)',[t.org,binding,t.automation,t.channel]);
  await db.database.pool.query("insert into attendance_owners(organization_id,channel_id,integration_id,executor,revision,automation_id,version) values($1,$2,$3,'BROKER',1,$4,1)",[t.org,t.channel,t.integration,t.automation]);
  await db.database.pool.query("insert into automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status) values($1,$2,$3,1,$4,$5,$6,'synthetic',$7,'WAITING')",[t.org,execution,t.automation,binding,t.channel,t.conversation,randomUUID()]);
  await db.database.pool.query("insert into automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,payload,status,attempts,lease_token,lease_expires_at) values($1,$2,$3,'hello',0,'SEND_TEXT','{}','UNKNOWN',1,$4,now()+interval '3 minutes')",[t.org,outbox,execution,lease]);
  await db.database.pool.query("insert into chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id) values($1,$2,$3,41,'synthetic',51)",[t.org,t.integration,t.conversation]);
  const canonical={id:51,account_id:7,inbox_id:9,status:'pending',updated_at:100,meta:{sender:{id:41},assignee:null,team:null},branef_resolution:{enabled:true,protocol:'JRC-51-101',state:'open'}};
  await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,{...t.scope,credentialRevision:1},{conversationId:t.conversation,remoteConversationId:51,canonical}));
  const fetch=vi.fn(async()=>Response.json(canonical));
  const service=createProtocolGreeting({transact:db.transact,client:()=>new ChatwootClient({baseUrl:`https://${t.org}.example.test`,token:'synthetic',fetch})});
  const item={id:outbox,organizationId:t.org,executionId:execution,channelId:t.channel,conversationId:t.conversation,nodeId:'hello',ordinal:0,kind:'SEND_TEXT',payload:{text:'Welcome',jrcAttendanceProtocolVersion:1},attempts:1,leaseToken:lease} as OutboxRow;
  const prepared=await service.prepare(item);
  expect(prepared.text).toBe('Seu protocolo de atendimento é JRC-51-101.\n\nWelcome');
  const messaging=createPostgresMessagingRepository();
  await db.transact(t.org,async tx=>{await prepared.validate(tx);await messaging.enqueueOutgoing(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,conversationId:t.conversation,source:'AUTOMATION',content:{type:'TEXT',text:prepared.text},idempotencyKey:`automation:${outbox}`,bodyHash:createHash('sha256').update(prepared.text).digest('hex'),policy:{requireOptIn:false}});});
  canonical.branef_resolution.protocol='JRC-51-202';
  const retry=await service.prepare(item);expect(retry.text).toBe(prepared.text);expect(fetch).toHaveBeenCalledOnce();
  expect((await db.database.pool.query('select count(*) from messaging_messages where organization_id=$1',[t.org])).rows[0].count).toBe('1');
 });
});
