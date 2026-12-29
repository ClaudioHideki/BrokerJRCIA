import {it} from 'vitest';
import assert from 'node:assert/strict';
import {createIsolatedPostgresDatabase,requireTestDatabaseAdminUrl} from './helpers/postgres.js';
import {rotate,previousRoute} from '../../src/modules/integrations/permanent-reentry.js';
import type {TenantTransaction} from '../../src/db/tenant-transaction.js';

it('requires an authenticated resolved predecessor and consumes its current route once', async()=>{
  const isolated=await createIsolatedPostgresDatabase(requireTestDatabaseAdminUrl());
  const db=await isolated.pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`
create table messaging_conversations(organization_id text,id text,channel_id text,contact_id text,remote_conversation_key text unique,mode text,recipient_kind text);
create table chatwoot_conversations(organization_id text,integration_id text,conversation_id text,contact_id bigint,source_id text,remote_conversation_id bigint,unique(organization_id,integration_id,remote_conversation_id),unique(organization_id,integration_id,conversation_id));
create table chatwoot_attendance_controls(organization_id text,channel_id text,conversation_id text,integration_id text,remote_conversation_id bigint unique,account_id bigint,inbox_id bigint,destination_revision int,last_observation_id text,observed_remote_updated_at float8);
create table chatwoot_attendance_observations(organization_id text,id text,conversation_id text,channel_id text,integration_id text,account_id bigint,inbox_id bigint,destination_revision int,credential_revision int,remote_conversation_id bigint,disposition text,event jsonb,created_at timestamptz default now(),cycle int default 1);
create table messaging_messages(organization_id text,id text,conversation_id text,direction text,state text,sequence_number bigint,source text,channel_id text,is_historical boolean);
create table integration_jobs(organization_id text,integration_id text,message_id text,status text,id text,kind text,payload jsonb);
create table chatwoot_messages(organization_id text,integration_id text,message_id text,remote_message_id bigint);
create table chatwoot_mirror_attempts(organization_id text,conversation_id text,state text,channel_id text,integration_id text,message_id text,account_id int,inbox_id int,destination_revision int,remote_conversation_id bigint,remote_message_id bigint);
create table integration_audit(organization_id text,resource_id text,action text,reason text,actor_id text);
insert into messaging_conversations values ('o','old','c','person','chatwoot-cycle:i:42','HUMAN','INDIVIDUAL'),('o','new','c','person',null,'BOT','INDIVIDUAL');
insert into chatwoot_conversations values ('o','i','old',7,'src',42);
insert into chatwoot_attendance_controls values ('o','c','old','i',42,3,13,1,'event',100);
insert into chatwoot_attendance_observations values ('o','event','old','c','i',3,13,1,2,42,'APPLIED','{"kind":"CONVERSATION_CONTROL","status":"resolved","remoteUpdatedAt":100}');
`);
    const scope={organizationId:'o',channelId:'c',integrationId:'i',accountId:3,inboxId:13,destinationRevision:1,credentialRevision:2};
    const run=(s=scope,src='src')=>rotate(db as unknown as TenantTransaction,s,'new',42,7,src);
    const prior=(s=scope)=>previousRoute(db as unknown as TenantTransaction,s,'new');
    assert.deepEqual(await prior(),{contact_id:'7',source_id:'src',remote_conversation_id:'42'});
    await db.query('SAVEPOINT legacy');
    await db.query(`
      insert into messaging_conversations values ('o','legacy','c','person','chatwoot-cycle:i:22','HUMAN','INDIVIDUAL'),
        ('o','past','c','person','chatwoot-cycle:i:42:past','HUMAN','INDIVIDUAL');
      insert into chatwoot_conversations values ('o','i','legacy',7,'src',22);
      insert into chatwoot_attendance_controls values ('o','c','legacy','i',22,3,13,1,null,null),
        ('o','c','past','i',null,3,13,1,null,null);
      insert into messaging_messages values ('o','m','old','INCOMING','DELIVERED',90,'CONTACT','c',false);
      insert into chatwoot_mirror_attempts values ('o','old','CONFIRMED','c','i','m',3,13,1,42,555)`);
    const ambiguous=()=>assert.rejects(prior(),/PERMANENT_REENTRY_AMBIGUOUS/);
    await ambiguous();
    await db.query(`insert into integration_audit values ('o','past','PERMANENT_REENTRY','{"next":"old","integration":"i","remote":42}',null)`);
    assert.deepEqual(await prior(),{contact_id:'7',source_id:'src',remote_conversation_id:'42'});
    await db.query("update chatwoot_mirror_attempts set state='UNKNOWN'");
    await ambiguous();
    await db.query("update chatwoot_mirror_attempts set state='CONFIRMED';update chatwoot_conversations set source_id='other' where conversation_id='legacy'");
    await ambiguous();
    await db.query("update chatwoot_conversations set source_id='src';update integration_audit set actor_id='manual'");
    await ambiguous();
    await db.query("update integration_audit set actor_id=null;insert into messaging_messages values ('o','later','legacy','INCOMING','DELIVERED',91,'CONTACT','c',false)");
    await ambiguous();
    await db.query(`
      delete from messaging_messages where id='later';
      delete from chatwoot_mirror_attempts;
      update integration_audit set action='BRANEF_MANUAL_HISTORY_LINK';
      insert into integration_jobs values ('o','i','m','SUCCEEDED','job','MIRROR_MESSAGE',
        '{"reconciliation":"jrc-history-import/1","operation":"IMPORT_HISTORY","historical":true,"conversationId":42,"remoteMessageId":555}');
      insert into chatwoot_messages values ('o','i','m',555)`);
    await ambiguous();
    await db.query(`insert into integration_audit values ('o','job','BRANEF_HISTORY_RECEIPT_CONFIRMED',
      '{"before":"PENDING","operation":null,"sequence":90,"target":42,"remoteMessageId":555,"protocol":"jrc-history-import/1"}',null)`);
    assert.equal((await prior())?.remote_conversation_id,'42');
    await db.query("update chatwoot_messages set remote_message_id=556");
    await ambiguous();
    await db.query("update chatwoot_messages set remote_message_id=555;update integration_jobs set status='UNKNOWN'");
    await ambiguous();
    await db.query('ROLLBACK TO SAVEPOINT legacy');
    assert.equal(await prior({...scope,channelId:'other'}),undefined);
    assert.equal(await prior({...scope,inboxId:99}),undefined);
    assert.equal(await prior({...scope,integrationId:'other'}),undefined);
    assert.equal(await prior({...scope,destinationRevision:2}),undefined);
    await db.query("update messaging_conversations set contact_id='other' where id='new'");
    assert.equal(await prior(),undefined);
    await db.query("update messaging_conversations set contact_id='person' where id='new'");
    const owner=async()=> (await db.query('select conversation_id from chatwoot_conversations')).rows[0]!.conversation_id;
    await run(scope,'other');await run({...scope,credentialRevision:1});
    await db.query("insert into chatwoot_mirror_attempts values ('o','old','UNKNOWN')");
    await run();assert.equal(await owner(),'old');
    await db.query("update chatwoot_mirror_attempts set state='CONFIRMED'");
    await db.query('SAVEPOINT manual');
    await db.query("update chatwoot_attendance_controls set last_observation_id='reopened',observed_remote_updated_at=102");
    await run();assert.equal(await owner(),'old');
    await rotate(db as unknown as TenantTransaction,scope,'new',42,7,'src',true);
    assert.equal(await owner(),'new');
    await db.query('ROLLBACK TO SAVEPOINT manual');
    await db.query('SAVEPOINT public_followup');
    await db.query(`
      insert into chatwoot_attendance_observations
        (organization_id,id,conversation_id,channel_id,integration_id,account_id,inbox_id,destination_revision,credential_revision,remote_conversation_id,disposition,event)
        values ('o','followup','old','c','i',3,13,1,2,42,'APPLIED','{"kind":"HUMAN_PUBLIC","remoteMessageId":123}');
      update chatwoot_attendance_controls set last_observation_id='followup';
    `);
    const resumeAfterVerifiedClosure = (observationId = 'followup') =>
      rotate(db as unknown as TenantTransaction, scope, 'new', 42, 7, 'src', false, observationId);
    await run();
    assert.equal(await owner(), 'old');
    assert.equal(await resumeAfterVerifiedClosure('event'), false);
    await db.query("update chatwoot_attendance_observations set event=jsonb_set(event,'{kind}','\"HUMAN_PRIVATE\"') where id='followup'");
    assert.equal(await resumeAfterVerifiedClosure(), false);
    await db.query("update chatwoot_attendance_observations set event=jsonb_set(event,'{kind}','\"HUMAN_PUBLIC\"') where id='followup'");
    await db.query("insert into messaging_messages values ('o','pending','old','OUTGOING','UNKNOWN',100,'OPERATOR','c',false)");
    assert.equal(await resumeAfterVerifiedClosure(), false);
    await db.query("delete from messaging_messages where id='pending'");
    await db.query(`
      insert into integration_jobs values ('o','i',null,'PENDING','reply','CHATWOOT_REPLY','{"attendanceObservationId":"followup"}');
    `);
    await assert.rejects(resumeAfterVerifiedClosure(), /CHATWOOT_REENTRY_REPLY_PENDING/);
    assert.equal(await owner(), 'old');
    await db.query("update integration_jobs set status='UNKNOWN' where id='reply'");
    await assert.rejects(resumeAfterVerifiedClosure(), /CHATWOOT_REENTRY_REPLY_UNCERTAIN/);
    await db.query("update integration_jobs set status='SUCCEEDED' where id='reply'");
    assert.equal(await resumeAfterVerifiedClosure(), true);
    assert.equal(await owner(), 'new');
    await db.query('ROLLBACK TO SAVEPOINT public_followup');
    await run();await run();assert.equal(await owner(),'new');
    assert.equal(await prior(),undefined);
    assert.equal((await db.query('select * from integration_audit')).rows.length,1);
    assert.equal((await db.query('select remote_conversation_id from chatwoot_attendance_controls')).rows[0]!.remote_conversation_id,null);

  } finally {
    await db.query('ROLLBACK');
    db.release();
    await isolated.dispose();
  }
});
