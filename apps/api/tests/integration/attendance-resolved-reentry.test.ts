import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {attendanceDatabase} from './helpers/attendance.js';
import {resumeFixture} from './helpers/attendance-resume.js';
import {settleResolvedPhysicalCycles} from '../../src/modules/attendance/resolved-cycle.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {createResolvedHandoffReconciler} from '../../src/modules/attendance/resolved-handoff.js';
import {createPostgresHandoffRepository} from '../../src/modules/attendance/handoff-repository.js';
import {transitionChannelOwner} from '../../src/modules/attendance/transition.js';
import type {HandoffOperation} from '../../src/modules/attendance/handoff-types.js';

describe('opt-in reentry after a resolved JRC attendance',()=>{
 let db:Awaited<ReturnType<typeof attendanceDatabase>>;
 beforeAll(async()=>{db=await attendanceDatabase();},60000);
 afterAll(async()=>{await db?.dispose();});
 async function fixture(enabled=true){
  const t=await resumeFixture(db);
  await db.database.pool.query("UPDATE chatwoot_destinations SET approval_status='APPROVED' WHERE organization_id=$1",[t.org]);
  await db.database.pool.query(`UPDATE automation_versions SET graph=jsonb_set(graph,'{nodes,0,data}',$2::jsonb) WHERE organization_id=$1`,
   [t.org,JSON.stringify({entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',restartAfterResolution:enabled})]);
  return t;
 }
 async function interrupted(recover=true,phase='OPEN_DISPATCHED'){
  const t=await fixture(),execution=randomUUID(),outbox=randomUUID();
  if(recover)await db.database.pool.query(`update automation_versions set graph=jsonb_set(graph,'{nodes,0,data,resolvedHandoffRecoveryVersion}','1') where organization_id=$1`,[t.org]);
  const binding=(await db.database.pool.query('select id from automation_bindings where organization_id=$1',[t.org])).rows[0].id;
  await db.database.pool.query(`insert into automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status)
   values($1,$2,$3,1,$4,$5,$6,'synthetic',$7,'HANDOFF')`,[t.org,execution,t.automation,binding,t.channel,t.conversation,randomUUID()]);
  await db.database.pool.query(`insert into automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,payload,status,attempts,lease_token,lease_expires_at)
   values($1,$2,$3,'handoff',0,'HANDOFF','{}','UNKNOWN',1,$4,now()-interval '1 minute')`,[t.org,outbox,execution,randomUUID()]);
  await db.database.pool.query(`insert into attendance_handoff_operations(organization_id,outbox_id,execution_id,channel_id,conversation_id,integration_id,lease_token,snapshot,state,phase,last_error)
   values($1,$2,$3,$4,$5,$6,$7,$8,'UNKNOWN',$9,'HANDOFF_HUMAN_CONTROL_CHANGED')`,[t.org,outbox,execution,t.channel,t.conversation,t.integration,randomUUID(),JSON.stringify({scope:t.scope,remoteConversationId:51}),phase]);
  t.canonical.status='resolved';t.canonical.updated_at++;await t.record();
  return t;
 }
 it('retires only a canonically resolved interrupted open with explicit opt-in, preserving uncertainty and sending nothing',async()=>{
  const t=await interrupted();
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
  const reconciler=createResolvedHandoffReconciler({transact:db.transact,client:t.client});
  expect(await reconciler.runOnce(t.org)).toBe(1);
  expect(await reconciler.runOnce(t.org)).toBe(0);
  const operation=(await db.database.pool.query('select state,phase,last_error,snapshot from attendance_handoff_operations where organization_id=$1',[t.org])).rows[0];
  expect(operation).toMatchObject({state:'ACTION_REQUIRED',phase:'OPEN_DISPATCHED',last_error:'HANDOFF_CYCLE_ENDED',
   snapshot:{resolvedCycle:{originalError:'HANDOFF_HUMAN_CONTROL_CHANGED',unknownOutcomePreserved:true,observationId:expect.any(String)}}});
  expect(t.writes).toEqual([]);
  expect((await db.database.pool.query('select count(*) from messaging_messages where organization_id=$1',[t.org])).rows[0].count).toBe('0');
  expect((await db.database.pool.query('select status from automation_outbox where organization_id=$1',[t.org])).rows[0].status).toBe('UNKNOWN');
 });
 it('does not resurrect an interrupted handoff when an older reconciliation fails after canonical closure',async()=>{
  const t=await interrupted();
  const before=(await db.database.pool.query('select * from attendance_handoff_operations where organization_id=$1',[t.org])).rows[0];
  const stale={id:before.id,organizationId:t.org,outboxId:before.outbox_id,phase:before.phase,state:before.state} as HandoffOperation;
  expect(await createResolvedHandoffReconciler({transact:db.transact,client:t.client}).runOnce(t.org)).toBe(1);
  await db.transact(t.org,tx=>createPostgresHandoffRepository().fail(tx,stale,'HANDOFF_LEASE_LOST',true));
  const after=(await db.database.pool.query('select state,last_error,snapshot from attendance_handoff_operations where organization_id=$1',[t.org])).rows[0];
  expect(after).toMatchObject({state:'ACTION_REQUIRED',last_error:'HANDOFF_CYCLE_ENDED',snapshot:{resolvedCycle:{originalError:'HANDOFF_HUMAN_CONTROL_CHANGED',unknownOutcomePreserved:true}}});
  expect((await db.database.pool.query('select remote_conversation_key from messaging_conversations where id=$1',[t.conversation])).rows[0].remote_conversation_key).toMatch(/^chatwoot-cycle:/);
  expect(t.writes).toEqual([]);
 });
 it('reconciles an old closed cycle only with an explicitly selected published recovery revision, then upgrades without resending UNKNOWN work',async()=>{
  const t=await interrupted(false);
  await db.database.pool.query(`insert into automation_versions(organization_id,automation_id,version,graph,checksum)
   select organization_id,automation_id,2,jsonb_set(graph,'{nodes,0,data,resolvedHandoffRecoveryVersion}','1'),$2 from automation_versions where organization_id=$1 and version=1`,[t.org,'b'.repeat(64)]);
  const reconciler=createResolvedHandoffReconciler({transact:db.transact,client:t.client});
  expect(await reconciler.runOnce(t.org)).toBe(0);
  expect(await reconciler.runOnce(t.org,{conversationId:t.conversation,recoveryVersion:2})).toBe(1);
  const result=await db.transact(t.org,tx=>transitionChannelOwner(tx,t.org,{channelId:t.channel,botPublicId:t.automation,
   botOriginReference:'jrc-automation-v2',version:2,expectedOwnerRevision:1}));
  expect(result.binding?.version).toBe(2);
  expect((await db.database.pool.query('select status from automation_outbox where organization_id=$1',[t.org])).rows[0].status).toBe('UNKNOWN');
  expect(t.writes).toEqual([]);
 });
 it('requires proof of the exact permanent rotation before upgrading an archived resolved handoff',async()=>{
  const t=await interrupted();
  expect(await createResolvedHandoffReconciler({transact:db.transact,client:t.client}).runOnce(t.org)).toBe(1);
  const pool=db.database.pool;
  await pool.query(`insert into automation_versions(organization_id,automation_id,version,graph,checksum)
   select organization_id,automation_id,2,graph,$2 from automation_versions where organization_id=$1 and version=1`,[t.org,'b'.repeat(64)]);
  const old=(await pool.query('select contact_id from messaging_conversations where id=$1',[t.conversation])).rows[0];
  const next=await db.transact(t.org,tx=>createPostgresMessagingRepository().getOrCreateConversation(tx,{
   id:randomUUID(),organizationId:t.org,channelId:t.channel,contactId:old.contact_id}));
  await pool.query("update messaging_conversations set remote_conversation_key=remote_conversation_key||':'||id::text where id=$1",[t.conversation]);
  await pool.query('update chatwoot_attendance_controls set remote_conversation_id=null where conversation_id=$1',[t.conversation]);
  await pool.query('update chatwoot_conversations set conversation_id=$1 where conversation_id=$2',[next.id,t.conversation]);
  const upgrade=()=>db.transact(t.org,tx=>transitionChannelOwner(tx,t.org,{channelId:t.channel,botPublicId:t.automation,
   botOriginReference:'jrc-automation-v2',version:2,expectedOwnerRevision:1}));
  const audit=(remote:number)=>pool.query(`insert into integration_audit(organization_id,resource_id,action,reason)
   values ($1,$2,'PERMANENT_REENTRY',$3)`,[t.org,t.conversation,JSON.stringify({next:next.id,integration:t.integration,remote})]);
  await expect(upgrade()).rejects.toMatchObject({code:'ATTENDANCE_WORK_RECONCILIATION_REQUIRED'});
  await audit(52);
  await expect(upgrade()).rejects.toMatchObject({code:'ATTENDANCE_WORK_RECONCILIATION_REQUIRED'});
  await audit(51);
  expect((await upgrade()).binding?.version).toBe(2);
  expect((await pool.query('select status from automation_outbox where organization_id=$1',[t.org])).rows[0].status).toBe('UNKNOWN');
  expect(t.writes).toEqual([]);
 });
 it('preserves unconfigured tenants and uncertain assignments',async()=>{
  for(const t of [await interrupted(false),await interrupted(true,'ASSIGNMENT_DISPATCHED')]){
   expect(await createResolvedHandoffReconciler({transact:db.transact,client:t.client}).runOnce(t.org)).toBe(0);
   expect((await db.database.pool.query('select state from attendance_handoff_operations where organization_id=$1',[t.org])).rows[0].state).toBe('UNKNOWN');
   expect(t.writes).toEqual([]);
  }
 });
 it('preserves the original fence if a canonical read is newer or not resolved',async()=>{
  const t=await interrupted();t.canonical.status='open';t.canonical.updated_at++;
  expect(await createResolvedHandoffReconciler({transact:db.transact,client:t.client}).runOnce(t.org)).toBe(0);
  expect((await db.database.pool.query('select state from attendance_handoff_operations where organization_id=$1',[t.org])).rows[0].state).toBe('UNKNOWN');
  expect(t.writes).toEqual([]);
 });
 it('preserves the resolved mapping and starts a fresh bot conversation only on the next incoming message',async()=>{
  const t=await fixture();t.canonical.status='resolved';t.canonical.updated_at++;await t.record();
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
  const old=(await db.database.pool.query('SELECT mode,remote_conversation_key,contact_id FROM messaging_conversations WHERE id=$1',[t.conversation])).rows[0];
  expect(old.mode).toBe('HUMAN');expect(old.remote_conversation_key).toMatch(/^chatwoot-cycle:/);
  expect((await db.database.pool.query('SELECT remote_conversation_id FROM chatwoot_conversations WHERE conversation_id=$1',[t.conversation])).rows[0].remote_conversation_id).toBe('51');
  expect((await db.database.pool.query('SELECT count(*) FROM messaging_messages WHERE organization_id=$1',[t.org])).rows[0].count).toBe('0');
  const next=await db.transact(t.org,tx=>createPostgresMessagingRepository().getOrCreateConversation(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,contactId:old.contact_id}));
  expect(next.id).not.toBe(t.conversation);expect(next.mode).toBe('BOT');
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
 });
 it('does not release a human attendance, another tenant, an unconfigured box or a newer human observation',async()=>{
  const active=await fixture(),disabled=await fixture(false),resolved=await fixture();
  disabled.canonical.status='resolved';disabled.canonical.updated_at++;await disabled.record();
  const hold=randomUUID();
  await db.database.pool.query(`INSERT INTO messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state,idempotency_key,idempotency_body_hash)
   VALUES($1::uuid,$2,$3,$4,'OUTGOING','OPERATOR','{"type":"TEXT","text":"Synthetic"}','UNKNOWN',$1::text,$5)`,[hold,resolved.org,resolved.channel,resolved.conversation,'b'.repeat(64)]);
  resolved.canonical.status='resolved';resolved.canonical.updated_at++;await resolved.record();await resolved.human();
  await db.database.pool.query("UPDATE messaging_messages SET state='SENT' WHERE id=$1",[hold]);
  await db.database.pool.query("UPDATE integration_jobs SET status='SUCCEEDED' WHERE organization_id=$1 AND message_id=$2",[resolved.org,hold]);
  for(const t of [active,disabled,resolved])expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
 });
 it('preserves an uncertain outgoing message and closes only after its receipt is settled',async()=>{
  const t=await fixture(),id=randomUUID();
  await db.database.pool.query(`INSERT INTO messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state,idempotency_key,idempotency_body_hash)
   VALUES($1::uuid,$2,$3,$4,'OUTGOING','OPERATOR','{"type":"TEXT","text":"Synthetic"}','UNKNOWN',$1::text,$5)`,[id,t.org,t.channel,t.conversation,'a'.repeat(64)]);
  t.canonical.status='resolved';t.canonical.updated_at++;await t.record();
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
  await db.database.pool.query("UPDATE messaging_messages SET state='SENT' WHERE id=$1",[id]);
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
  await db.database.pool.query("UPDATE integration_jobs SET status='SUCCEEDED' WHERE organization_id=$1 AND message_id=$2",[t.org,id]);
  const contact=(await db.database.pool.query('SELECT contact_id FROM messaging_conversations WHERE id=$1',[t.conversation])).rows[0].contact_id;
  const next=await db.transact(t.org,tx=>createPostgresMessagingRepository().getOrCreateConversation(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,contactId:contact}));
  expect(next.id).not.toBe(t.conversation);expect(next.mode).toBe('BOT');
  expect(await db.transact(t.org,tx=>settleResolvedPhysicalCycles(tx,t.org))).toBe(0);
 });
});
