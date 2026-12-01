import { createHmac, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { withOrganizationTransaction } from '../../src/db/tenant-transaction.js';
import { createOrganization, runInAdminTransaction } from '../../src/modules/organizations/repository.js';
import { createPostgresMessagingRepository } from '../../src/modules/messaging/repository.js';
import { dispatchClaim } from '../../src/modules/messaging/dispatcher.js';
import {createEvolutionFleetRuntime} from '../../src/modules/evolution-fleet/runtime.js';
import {EvolutionMessagingClient} from '@jrc/providers';
import { createMessagingWorker } from '../../src/modules/messaging/worker.js';
import { createQrMessagingService, ensureQrChannel } from '../../src/modules/messaging/qr-service.js';
import { createIsolatedPostgresDatabase, requireTestDatabaseAdminUrl, type IsolatedPostgresDatabase } from './helpers/postgres.js';
import { connectionStringForRole } from './helpers/task7.js';
import { withGlobalRoleLock } from './helpers/global-role-lock.js';
import * as observations from '../../src/modules/messaging/qr-outbound-observation.js';
import { createChatwootService, type ChatwootOptions } from '../../src/modules/integrations/chatwoot-service.js';
import { createChatwootWorker } from '../../src/modules/integrations/chatwoot-worker.js';
import { liveIngressLookup } from '../../src/modules/integrations/chatwoot-live-ingress.js';
import { createMediaStore } from '../../src/modules/messaging/media-store.js';
import {readChatwootAttendanceGate} from '../../src/modules/attendance/control-service.js';

describe('P4.1 saída QR observada no PostgreSQL isolado', () => {
  let database: IsolatedPostgresDatabase, pool: Pool;
  const repository = createPostgresMessagingRepository(), signingKey = 'synthetic-p4-signing-key'.repeat(3);
  beforeAll(async () => {
    const admin = requireTestDatabaseAdminUrl();
    database = await createIsolatedPostgresDatabase(admin);
    await withGlobalRoleLock(admin, () => runMigrations(database.connectionString));
    pool = new Pool({ connectionString: connectionStringForRole(database.connectionString, 'jrc_app') });
  }, 60000);
  afterAll(async () => { await pool?.end(); await database?.dispose(); });

  async function harness() {
    const org = await runInAdminTransaction(database.pool, async tx => {
      const created = await createOrganization(tx, { name: 'P4 sintético', slug: `p4-${randomUUID()}` });
      const actor = (await tx.query<{ id: string }>('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [`${created.id}@example.test`, 'synthetic-only'])).rows[0]!.id;
      await tx.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'OWNER')", [created.id, actor]);
      return {id:created.id,actor};
    });
    const actor=org.actor,organizationId=org.id;
    const transact = <T>(work: Parameters<typeof withOrganizationTransaction<T>>[2]) => withOrganizationTransaction(pool, organizationId, work);
    const upstreamKey = `p4-${randomUUID()}`;
    const { channel, instance } = await transact(async tx => {
      const provider = (await tx.query<{ id: string }>("INSERT INTO provider_accounts(organization_id,provider,name) VALUES($1,'BAILEYS','QR P4') RETURNING id", [organizationId])).rows[0]!.id;
      const instance = (await tx.query<{ id: string }>("INSERT INTO instances(organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,'QR P4',$3,'CONNECTED') RETURNING id", [organizationId, provider, upstreamKey])).rows[0]!.id;
      return { channel: (await ensureQrChannel(tx, organizationId, instance)).id, instance };
    });
    let rejectWrite=false;
    const qr = createQrMessagingService({ baseUrl: 'https://engine.example.test', apiKey: 'synthetic-only', signingKey, webhookOrigin: 'https://broker.example.test',
      transact: (id, work) => withOrganizationTransaction(pool, id,async tx=>{const result=await work(tx);if(rejectWrite)throw new Error('SYNTHETIC_WRITE_FAILED');return result;}), resolveChannel: async id => id === channel ? { organizationId, instanceId: instance } : undefined });
    const auth = 'Bearer ' + createHmac('sha256', signingKey).update(`qr-webhook\0${organizationId}\0${channel}`).digest('base64url');
    const payload = (id: string, fromMe = true, message: unknown = { conversation: 'Saída sintética' }) => ({ event: 'messages.upsert', instance: upstreamKey,
      data: { key: { id, fromMe, remoteJid: '15550000001@s.whatsapp.net' }, messageTimestamp: Math.floor(Date.now() / 1000), message } });
    await qr.ingest(channel, auth, payload('synthetic-inbound', false, { conversation: 'Entrada sintética' }));
    const conversation = (await transact(tx => tx.query<{ id: string }>('SELECT id FROM messaging_conversations WHERE organization_id=$1 AND channel_id=$2', [organizationId, channel]))).rows[0]!.id;
    const outgoing = () => transact(tx => tx.query('SELECT id,direction,source,upstream_message_id,content,state FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND direction=\'OUTGOING\' ORDER BY sequence_number', [organizationId, channel]));
    async function sending(text = 'Saída sintética',targetConversation=conversation) {
      const result = await transact(tx => repository.enqueueOutgoing(tx, { id: randomUUID(), organizationId, channelId: channel, conversationId: targetConversation,
        source: 'OPERATOR', content: { type: 'TEXT', text }, idempotencyKey: randomUUID(), bodyHash: text, policy: { requireOptIn: false } }));
      const claim = await transact(async tx => {
        // The synthetic outbox uses PostgreSQL's default timestamp. Keep its
        // immediate claim on that clock instead of assuming host clocks agree.
        // Round up by at most 1 ms because pg converts timestamps to JS Dates.
        const now = (await tx.query<{ now: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) + interval '1 millisecond' AS now")).rows[0]!.now;
        return (await repository.claimOutgoing(tx, { organizationId, workerId: randomUUID(), now, leaseMs: 120000, limit: 1 }))[0];
      });
      expect(claim, 'the synthetic outbox must be available before the scenario starts').toBeDefined();
      if (!claim) throw new Error('QR_FIXTURE_CLAIM_MISSING');
      expect(await transact(tx => repository.validateClaim(tx, { organizationId, messageId: result.message.id, leaseToken: claim.leaseToken }))).toMatchObject({ eligible: true });
      return { messageId: result.message.id, leaseToken: claim.leaseToken, claim };
    }
    return { org:organizationId,actor,channel,instance,upstreamKey,conversation,qr,auth,payload,transact,outgoing,sending,rejectWrite:()=>{rejectWrite=true;} };
  }

  it('persists the physical single-engine scope once for the exact part across two workers and a dropped response',async()=>{
    const h=await harness(),attempt=await h.sending(),key='synthetic-physical-key';
    let posts=0;
    const fleet=createEvolutionFleetRuntime({EVOLUTION_BASE_URL:'https://synthetic.example.test',EVOLUTION_API_KEY:'synthetic-token',
      QR_DISPATCH_TRACE_ORGANIZATIONS:h.org},(org,work)=>withOrganizationTransaction(pool,org,work),{
      factories:{messaging:()=>({sendText:async()=>{posts++;throw Object.assign(Error('lost after send'),{uncertain:true});}} as unknown as EvolutionMessagingClient)}
    });
    const instanceKey=(await h.transact(tx=>tx.query('SELECT upstream_instance_key FROM instances WHERE organization_id=$1 AND id=$2',[h.org,h.instance]))).rows[0].upstream_instance_key;
    const client=await fleet.messaging(h.org,instanceKey,{kind:'QR_DISPATCH',messageId:attempt.messageId,leaseToken:attempt.leaseToken});
    await Promise.allSettled([client.sendText('15550000001','synthetic'),client.sendText('15550000001','synthetic')]);
    expect(posts).toBe(1);
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,messageId:attempt.messageId,leaseToken:attempt.leaseToken,
      outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    const read=async()=>(await h.transact(tx=>tx.query('SELECT state,physical_dispatch,physical_response_key,provider_message_id FROM qr_traced_dispatch_attempts WHERE organization_id=$1 AND message_id=$2',[h.org,attempt.messageId]))).rows[0];
    expect((await read()).physical_dispatch).toMatchObject({instanceId:h.instance,engineId:'legacy',generation:1,traditional:true,recipientKind:'INDIVIDUAL'});
    expect((await read()).provider_message_id).toBeNull();
    await h.qr.ingest(h.channel,h.auth,h.payload(key));
    await h.qr.ingest(h.channel,h.auth,{event:'messages.update',instance:instanceKey,data:{status:'READ',key:{id:key,fromMe:true,remoteJid:'15550000001@s.whatsapp.net'}}});
    expect(await read()).toMatchObject({state:'UNKNOWN',physical_response_key:null,provider_message_id:null});
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'UNKNOWN'}]);
    expect(posts).toBe(1);
  });
  it('quarantines both parts when concurrent provider responses claim the same physical key',async()=>{
    const h=await harness();
    const addConversation=async()=>{
      const contact=(await h.transact(tx=>tx.query('INSERT INTO messaging_contacts(organization_id,external_id) VALUES($1,$2) RETURNING id',[h.org,'15550000003']))).rows[0].id;
      return (await h.transact(tx=>tx.query('INSERT INTO messaging_conversations(organization_id,channel_id,contact_id) VALUES($1,$2,$3) RETURNING id',[h.org,h.channel,contact]))).rows[0].id;
    };
    const first=await h.sending(),second=await h.sending('second',await addConversation());
    let entered=0,release!:()=>void;
    const ready=new Promise<void>(resolve=>{release=resolve;});
    const fleet=createEvolutionFleetRuntime({EVOLUTION_BASE_URL:'https://synthetic.example.test',EVOLUTION_API_KEY:'synthetic-token',
      QR_DISPATCH_TRACE_ORGANIZATIONS:h.org},(org,work)=>withOrganizationTransaction(pool,org,work),{
      factories:{messaging:()=>({sendText:async()=>{if(++entered===2)release();await ready;return{upstreamMessageId:'same-physical-key'};}} as unknown as EvolutionMessagingClient)}
    });
    const instanceKey=(await h.transact(tx=>tx.query('SELECT upstream_instance_key FROM instances WHERE id=$1',[h.instance]))).rows[0].upstream_instance_key;
    const send=async(a:typeof first,peer:string)=>(await fleet.messaging(h.org,instanceKey,{kind:'QR_DISPATCH',messageId:a.messageId,leaseToken:a.leaseToken})).sendText(peer,'test');
    const outcomes=await Promise.allSettled([send(first,'15550000001'),send(second,'15550000003')]);
    expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(1);
    const rows=(await h.transact(tx=>tx.query('SELECT physical_response_key,conflicting_response_key,key_conflict FROM qr_dispatch_evidence ORDER BY attempt_id'))).rows;
    expect(rows).toHaveLength(2);expect(rows.every(r=>r.key_conflict)).toBe(true);
    expect(rows.filter(r=>r.physical_response_key==='same-physical-key')).toHaveLength(1);
    expect(rows.filter(r=>r.conflicting_response_key==='same-physical-key')).toHaveLength(1);
    await expect(h.transact(tx=>tx.query('UPDATE qr_dispatch_evidence SET key_conflict=false'))).rejects.toThrow('QR_DISPATCH_TRACE_IMMUTABLE');
  });
  it('persiste e deduplica saída do aparelho sem outbox ou job de bot', async () => {
    const h = await harness();
    await h.qr.ingest(h.channel, h.auth, h.payload('device-id'));
    await h.qr.ingest(h.channel, h.auth, h.payload('device-id'));
    expect((await h.outgoing()).rows).toMatchObject([{ source: 'EXTERNAL_OBSERVED', direction: 'OUTGOING', upstream_message_id: 'device-id', state: 'SENT' }]);
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.transact(tx => tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1', [h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx => tx.query('SELECT * FROM messaging_bot_jobs WHERE organization_id=$1', [h.org]))).rows).toHaveLength(0);
  });
  it('reaplica READ recebido antes da saída externa sem regressão nem reenvio',async()=>{
    const h=await harness();
    await h.transact(tx=>repository.recordStatusEvent(tx,{organizationId:h.org,channelId:h.channel,upstreamMessageId:'early-read-external',state:'READ'}));
    await h.qr.ingest(h.channel,h.auth,h.payload('early-read-external'));
    expect((await h.outgoing()).rows).toMatchObject([{source:'EXTERNAL_OBSERVED',state:'READ',upstream_message_id:'early-read-external'}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
  });
  it('reaplica READ recebido durante reconciliação ao materializar saída externa',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('reconcile-read-external'));
    await h.transact(tx=>repository.recordStatusEvent(tx,{organizationId:h.org,channelId:h.channel,upstreamMessageId:'reconcile-read-external',state:'READ'}));
    // A definite provider rejection closes the broker attempt; it never proves ownership of a different observed ID.
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'FAILED',canonicalErrorCode:'SYNTHETIC_REJECTED',retrySafe:false}}));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'FAILED'},{source:'EXTERNAL_OBSERVED',state:'READ',upstream_message_id:'reconcile-read-external'}]);
  });

  it('correlaciona eco antes do ACK mantendo apenas a mensagem original e controle BOT', async () => {
    const h = await harness(), attempt = await h.sending();
    await h.qr.ingest(h.channel, h.auth, h.payload('broker-id'));
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.transact(tx => tx.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2', [h.org, h.conversation]))).rows[0]).toEqual({ mode: 'BOT' });
    expect(await h.transact(tx=>readChatwootAttendanceGate(tx,{organizationId:h.org,channelId:h.channel,conversationId:h.conversation}))).toMatchObject({allowed:false,state:'RECONCILE'});
    await h.transact(tx => repository.completeSend(tx, { organizationId: h.org, ...attempt, outcome: { state: 'SENT', upstreamMessageId: 'broker-id' } }));
    expect((await h.outgoing()).rows).toMatchObject([{ id: attempt.messageId, source: 'OPERATOR', upstream_message_id: 'broker-id', state: 'SENT' }]);
    expect((await h.transact(tx => tx.query('SELECT disposition,blocking,message_id FROM qr_outbound_observations WHERE organization_id=$1', [h.org]))).rows).toEqual([{ disposition: 'BROKER_ECHO', blocking: false, message_id: attempt.messageId }]);
    expect(await h.transact(tx=>readChatwootAttendanceGate(tx,{organizationId:h.org,channelId:h.channel,conversationId:h.conversation}))).toMatchObject({allowed:true,state:'NONE'});
  });

  it('correlaciona eco após ACK e conserva autoria de resposta originada na central', async () => {
    const h = await harness(), attempt = await h.sending();
    await h.transact(tx => repository.completeSend(tx, { organizationId: h.org, ...attempt, outcome: { state: 'SENT', upstreamMessageId: 'central-id' } }));
    await h.qr.ingest(h.channel, h.auth, h.payload('central-id'));
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.outgoing()).rows[0]).toMatchObject({ id: attempt.messageId, source: 'OPERATOR' });
  });

  it('conserva eco sem ACK em reconciliação sem usar texto ou dispositivo como prova', async () => {
    const h = await harness(), attempt = await h.sending();
    await h.qr.ingest(h.channel, h.auth, { ...h.payload('uncertain-id'), source: 'android' });
    await h.transact(tx => repository.completeSend(tx, { organizationId: h.org, ...attempt, outcome: { state: 'UNKNOWN', canonicalErrorCode: 'QR_SEND_UNKNOWN' } }));
    expect((await h.outgoing()).rows).toMatchObject([{ id: attempt.messageId, state: 'UNKNOWN', upstream_message_id: null }]);
    expect((await h.transact(tx => tx.query('SELECT disposition,blocking,message_id FROM qr_outbound_observations WHERE organization_id=$1', [h.org]))).rows).toEqual([{ disposition: 'RECONCILE', blocking: true, message_id: null }]);
    expect((await h.transact(tx => tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1', [h.org]))).rows).toHaveLength(0);
  });

  it('persiste mídia observada compatível como saída externa sem enfileirar reenvio', async () => {
    const h = await harness();
    await h.qr.ingest(h.channel, h.auth, h.payload('device-media-id', true, { imageMessage: { caption: 'Mídia sintética' } }));
    expect((await h.outgoing()).rows).toMatchObject([{ source: 'EXTERNAL_OBSERVED', content: { type: 'MEDIA', kind: 'image', caption: 'Mídia sintética' } }]);
    expect((await h.transact(tx => tx.query('SELECT source,status FROM messaging_media WHERE organization_id=$1', [h.org]))).rows).toEqual([{ source: 'QR', status: 'PENDING' }]);
    expect((await h.transact(tx => tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1', [h.org]))).rows).toHaveLength(0);
  });

  it.each([
    {kind:'texto',quota:'diária',daily:1,pending:1000,constraint:'tenant_daily_limit'},
    {kind:'mídia',quota:'diária',daily:1,pending:1000,constraint:'tenant_daily_limit'},
    {kind:'texto',quota:'pendências',daily:1000,pending:1,constraint:'tenant_pending_limit'},
    {kind:'mídia',quota:'pendências',daily:1000,pending:1,constraint:'tenant_pending_limit'},
  ])('persiste fato externo de $kind com quota de $quota cheia sem nova admissão',async({kind,daily,pending,constraint})=>{
    const h=await harness();
    const otherConversation=await h.transact(async tx=>{
      const contact=await repository.upsertContact(tx,{id:randomUUID(),organizationId:h.org,externalId:'15550000002@s.whatsapp.net',displayName:null,consentStatus:'UNKNOWN',consentUpdatedAt:null});
      return (await repository.getOrCreateConversation(tx,{id:randomUUID(),organizationId:h.org,channelId:h.channel,contactId:contact.id})).id;
    });
    await database.pool.query('UPDATE organization_limits SET messages_per_day=$2,max_pending_messages=$3 WHERE organization_id=$1',[h.org,daily,pending]);
    const filler=await h.sending('Admissão sintética que ocupa a quota',otherConversation);
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...filler,outcome:constraint==='tenant_daily_limit'
      ?{state:'SENT',upstreamMessageId:'synthetic-quota-filler'}:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    await h.transact(tx=>tx.query("INSERT INTO attendance_sessions(organization_id,channel_id,conversation_id,cycle,state,owner_revision) VALUES($1,$2,$3,1,'BOT_ACTIVE',0)",[h.org,h.channel,h.conversation]));
    const usage=async()=>(await h.transact(tx=>tx.query('SELECT usage_day,accepted_messages FROM organization_message_usage WHERE organization_id=$1',[h.org]))).rows;
    const before=await usage();
    const content=kind==='mídia'?{imageMessage:{caption:'Fato externo com quota cheia'}}:{conversation:'Fato externo com quota cheia'};
    await h.qr.ingest(h.channel,h.auth,h.payload('device-quota-full',true,content));
    await h.qr.ingest(h.channel,h.auth,h.payload('device-quota-full',true,content));
    expect((await h.outgoing()).rows.filter(row=>row.source==='EXTERNAL_OBSERVED')).toMatchObject([{state:'SENT',upstream_message_id:'device-quota-full',content:{type:kind==='mídia'?'MEDIA':'TEXT'}}]);
    expect((await h.transact(tx=>tx.query('SELECT disposition,blocking FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{disposition:'EXTERNAL_OBSERVED',blocking:false}]);
    expect((await h.transact(tx=>tx.query('SELECT state FROM attendance_sessions WHERE organization_id=$1 AND conversation_id=$2',[h.org,h.conversation]))).rows).toEqual([{state:'ADMIN_PAUSED'}]);
    expect((await h.transact(tx=>tx.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2',[h.org,h.conversation]))).rows).toEqual([{mode:'HUMAN'}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_bot_jobs WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect(await usage()).toEqual(before);
    for(const source of ['OPERATOR','AUTOMATION'] as const) {
      await expect(h.transact(tx=>repository.enqueueOutgoing(tx,{id:randomUUID(),organizationId:h.org,channelId:h.channel,conversationId:otherConversation,source,
        content:{type:'TEXT',text:'Nova admissão continua recusada'},idempotencyKey:randomUUID(),bodyHash:'synthetic',policy:{requireOptIn:false}}))).rejects.toMatchObject({constraint});
    }
    await expect(h.transact(tx=>repository.enqueueOutgoing(tx,{id:randomUUID(),organizationId:h.org,channelId:h.channel,conversationId:h.conversation,source:'AUTOMATION',
      content:{type:'TEXT',text:'Bot continua pausado'},idempotencyKey:randomUUID(),bodyHash:'synthetic',policy:{requireOptIn:false}}))).rejects.toMatchObject({code:'CONVERSATION_PAUSED'});
    expect(await usage()).toEqual(before);
  });

  it.each(['texto','mídia'])('persiste fato externo de %s durante suspensão como ingresso sem revogar humano nem admitir envio',async kind=>{
    const h=await harness();
    await h.transact(async tx=>{
      await tx.query("UPDATE messaging_conversations SET mode='HUMAN' WHERE organization_id=$1 AND id=$2",[h.org,h.conversation]);
      await tx.query("INSERT INTO attendance_sessions(organization_id,channel_id,conversation_id,cycle,state,owner_revision) VALUES($1,$2,$3,1,'HUMAN_ACTIVE',0)",[h.org,h.channel,h.conversation]);
    });
    await database.pool.query("UPDATE organizations SET status='SUSPENDED' WHERE id=$1",[h.org]);
    const content=kind==='mídia'?{imageMessage:{caption:'Fato durante suspensão'}}:{conversation:'Fato durante suspensão'};
    await h.qr.ingest(h.channel,h.auth,h.payload('device-suspended',true,content));
    await h.qr.ingest(h.channel,h.auth,h.payload('incoming-suspended',false,{conversation:'Entrada durante suspensão'}));
    expect((await h.outgoing()).rows).toMatchObject([{source:'EXTERNAL_OBSERVED',state:'SENT',upstream_message_id:'device-suspended'}]);
    expect((await h.transact(tx=>tx.query('SELECT disposition FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{disposition:'EXTERNAL_OBSERVED'}]);
    expect((await h.transact(tx=>tx.query('SELECT state,revision FROM attendance_sessions WHERE organization_id=$1 AND conversation_id=$2',[h.org,h.conversation]))).rows).toEqual([{state:'HUMAN_ACTIVE',revision:1}]);
    expect((await h.transact(tx=>tx.query('SELECT upstream_message_id FROM messaging_messages WHERE organization_id=$1 AND direction=\'INCOMING\' ORDER BY sequence_number',[h.org]))).rows).toEqual([{upstream_message_id:'synthetic-inbound'},{upstream_message_id:'incoming-suspended'}]);
    for(const table of ['messaging_outbox','messaging_bot_jobs','automation_executions','automation_outbox','organization_message_usage'])
      expect((await h.transact(tx=>tx.query(`SELECT * FROM ${table} WHERE organization_id=$1`,[h.org]))).rows).toHaveLength(0);
    expect(await h.transact(tx=>repository.claimOutgoing(tx,{organizationId:h.org,workerId:randomUUID(),now:new Date(),leaseMs:60000,limit:1}))).toEqual([]);
    for(const source of ['OPERATOR','AUTOMATION'])
      await expect(h.transact(tx=>tx.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state)
        VALUES($1,$2,$3,'OUTGOING',$4,'{"type":"TEXT","text":"New admission remains blocked"}','ACCEPTED')`,[h.org,h.channel,h.conversation,source]))).rejects.toMatchObject({constraint:'tenant_organization_active'});
  });

  it('conserva limite de armazenamento de mídia observada sem perder o fato do ingresso',async()=>{
    const h=await harness();
    await h.qr.ingest(h.channel,h.auth,h.payload('device-media-storage-limit',true,{imageMessage:{caption:'Mídia com armazenamento cheio'}}));
    const store=createMediaStore({encryptionKey:Buffer.alloc(32,11).toString('base64'),maxStorageBytes:2,transact:(org,work)=>withOrganizationTransaction(pool,org,work),
      async download(){return {bytes:new Uint8Array([1,2,3]),mimeType:'image/png',kind:'image' as const,fileName:'synthetic.png'};}});
    await store.runOnce(h.org);
    expect((await h.transact(tx=>tx.query('SELECT status,last_error,byte_size FROM messaging_media WHERE organization_id=$1',[h.org]))).rows).toEqual([{status:'FAILED',last_error:'MEDIA_STORAGE_LIMIT',byte_size:null}]);
    expect((await h.outgoing()).rows).toMatchObject([{source:'EXTERNAL_OBSERVED',state:'SENT'}]);
    expect((await h.transact(tx=>tx.query('SELECT disposition FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{disposition:'EXTERNAL_OBSERVED'}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
  });

  it('preserva fence lifecycle e constraints ao excluir fatos externos da admissão',async()=>{
    const h=await harness();
    await h.transact(tx=>tx.query('UPDATE messaging_channels SET deleting_at=now() WHERE organization_id=$1 AND id=$2',[h.org,h.channel]));
    for(const [id,content] of [['deleted-text',{conversation:'Fato bloqueado por exclusão'}],['deleted-media',{imageMessage:{caption:'Fato bloqueado por exclusão'}}]] as const)
      await expect(h.qr.ingest(h.channel,h.auth,h.payload(id,true,content))).rejects.toMatchObject({constraint:'channel_deletion_in_progress'});
    expect((await h.outgoing()).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT * FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_media WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    const active=await harness();
    await expect(active.transact(tx=>tx.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state)
      VALUES($1,$2,$3,'INCOMING','EXTERNAL_OBSERVED','{"type":"TEXT","text":"Invalid source"}','DELIVERED')`,[active.org,active.channel,active.conversation]))).rejects.toMatchObject({constraint:'messaging_messages_direction_source'});
    const functionMetadata=(await database.pool.query(`SELECT owner.rolname,func.prosecdef,func.proconfig,has_function_privilege('public','public.enforce_tenant_operational_limits()','EXECUTE') AS public_execute
      FROM pg_proc func JOIN pg_roles owner ON owner.oid=func.proowner WHERE func.oid='public.enforce_tenant_operational_limits()'::regprocedure`)).rows[0];
    expect(functionMetadata).toEqual({rolname:'jrc_migrator',prosecdef:true,proconfig:['search_path=pg_catalog, public'],public_execute:false});
  });

  it.each(['DISPATCHED','UNKNOWN','ABANDONED'] as const)('bloqueia eco novo após resolução anterior à fence com tentativa %s sem INSERT canônico',async state=>{
    const h=await harness(),attempt=await h.sending();
    if(state!=='DISPATCHED')
      await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    if(state==='ABANDONED') {
      const uncertain=(await h.transact(tx=>observations.listQrDispatchAttempts(tx,h.org,h.conversation))).data[0]!;
      await h.transact(tx=>observations.abandonQrDispatchAttempt(tx,{organizationId:h.org,id:uncertain.id,expectedRevision:uncertain.revision,actorId:h.actor,reason:'Abandono explícito anterior à exclusão'}));
    }
    await h.qr.ingest(h.channel,h.auth,h.payload('existing-before-fence'));
    const snapshot=(await h.transact(tx=>tx.query('SELECT * FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows;
    let resolved!:()=>void,release!:()=>void;
    const bindingResolved=new Promise<void>(resolve=>{resolved=resolve;}),fenceCommitted=new Promise<void>(resolve=>{release=resolve;});
    const racingQr=createQrMessagingService({baseUrl:'https://engine.example.test',apiKey:'synthetic-only',signingKey,webhookOrigin:'https://broker.example.test',
      transact:(org,work)=>withOrganizationTransaction(pool,org,work),async resolveChannel(id) {
        const row=(await pool.query<{organization_id:string;instance_id:string}>('SELECT * FROM resolve_qr_channel($1)',[id])).rows[0];
        resolved();await fenceCommitted;
        return row?{organizationId:row.organization_id,instanceId:row.instance_id}:undefined;
      }});
    const ingress=racingQr.ingest(h.channel,h.auth,h.payload('new-after-fence'));
    await bindingResolved;
    await database.pool.query('UPDATE messaging_channels SET deleting_at=now() WHERE organization_id=$1 AND id=$2',[h.org,h.channel]);
    const rejected=expect(ingress).rejects.toMatchObject({constraint:'channel_deletion_in_progress'});
    release();await rejected;
    expect((await h.transact(tx=>tx.query('SELECT * FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual(snapshot);
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.outgoing()).rows[0]!.source).toBe('OPERATOR');
    expect((await h.transact(tx=>tx.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2',[h.org,h.conversation]))).rows).toEqual([{mode:'BOT'}]);
  });

  it('fecha fence de organização para nova observação incerta sem bloquear drenagem do ACK existente',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('existing-before-organization-fence'));
    await database.pool.query(`INSERT INTO lifecycle_deletions(organization_id,kind,resource_id,actor_kind,actor_id)
      VALUES($1,'ORGANIZATION',$1,'TENANT',$2)`,[h.org,h.actor]);
    await expect(h.qr.ingest(h.channel,h.auth,h.payload('new-after-organization-fence'))).rejects.toMatchObject({constraint:'organization_deletion_in_progress'});
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'SENT',upstreamMessageId:'existing-before-organization-fence'}}));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,source:'OPERATOR',state:'SENT',upstream_message_id:'existing-before-organization-fence'}]);
    expect((await h.transact(tx=>tx.query('SELECT disposition,blocking FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{disposition:'BROKER_ECHO',blocking:false}]);
    expect((await h.transact(tx=>tx.query('SELECT state FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows).toEqual([{state:'CONFIRMED'}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
  });

  it('preserva ACK e abandono do ledger existente após deleting_at sem criar novo ingresso',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('existing-before-channel-fence'));
    await database.pool.query('UPDATE messaging_channels SET deleting_at=now() WHERE organization_id=$1 AND id=$2',[h.org,h.channel]);
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'SENT',upstreamMessageId:'existing-before-channel-fence'}}));
    expect((await h.transact(tx=>tx.query('SELECT disposition,blocking FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{disposition:'BROKER_ECHO',blocking:false}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    const uncertain=await harness(),unknownAttempt=await uncertain.sending();
    await uncertain.qr.ingest(uncertain.channel,uncertain.auth,uncertain.payload('unknown-before-channel-fence'));
    await uncertain.transact(tx=>repository.completeSend(tx,{organizationId:uncertain.org,...unknownAttempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    const o=(await uncertain.transact(tx=>tx.query('SELECT id,revision FROM qr_outbound_observations WHERE organization_id=$1',[uncertain.org]))).rows[0]!;
    const attemptIds=(await uncertain.transact(tx=>tx.query('SELECT id FROM qr_dispatch_attempts WHERE organization_id=$1',[uncertain.org]))).rows.map(row=>row.id);
    await database.pool.query('UPDATE messaging_channels SET deleting_at=now() WHERE organization_id=$1 AND id=$2',[uncertain.org,uncertain.channel]);
    await uncertain.transact(tx=>observations.abandonQrOutboundObservation(tx,{organizationId:uncertain.org,id:o.id,expectedRevision:o.revision,attemptIds,actorId:uncertain.actor,reason:'Drenagem administrativa sem novo envio'}));
    expect((await uncertain.transact(tx=>tx.query('SELECT disposition,blocking FROM qr_outbound_observations WHERE organization_id=$1',[uncertain.org]))).rows).toEqual([{disposition:'ABANDONED',blocking:false}]);
    expect((await uncertain.outgoing()).rows).toMatchObject([{id:unknownAttempt.messageId,state:'UNKNOWN',upstream_message_id:null}]);
    expect((await uncertain.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[uncertain.org]))).rows).toHaveLength(0);
  });

  async function restoredDeletionFence(h:Awaited<ReturnType<typeof harness>>,fence:'CHANNEL'|'ORGANIZATION') {
    let actor=h.actor;
    if(fence==='ORGANIZATION') {
      actor=randomUUID();
      await database.pool.query(`INSERT INTO platform_users(id,email,password_hash,role,mfa_seed) VALUES($1,$2,'synthetic-only','SUPER_ADMIN','synthetic-only')`,[actor,`${actor}@example.test`]);
    }
    const platformPool=new Pool({connectionString:connectionStringForRole(database.connectionString,'jrc_platform')});
    try {
      // The current API preflight protects a live dispatch. Restore its resulting
      // fence fields synthetically to exercise a delayed callback defensively.
      await expect(fence==='CHANNEL'
        ?platformPool.query('SELECT lifecycle_request_channel($1,$2,$3,$4,$5,$6)',[h.org,h.instance,'QR P4','Exclusão sintética durante I/O','TENANT',actor])
        :platformPool.query('SELECT lifecycle_request_organization($1,$2,$3,$4)',[h.org,'P4 sintético','Exclusão sintética durante I/O',actor])).rejects.toMatchObject({constraint:'lifecycle_pending_work'});
    }finally{await platformPool.end();}
    let deletion:string;
    if(fence==='CHANNEL') {
      deletion=(await database.pool.query<{id:string}>(`INSERT INTO lifecycle_deletions(organization_id,kind,resource_id,messaging_channel_id,provider,actor_kind,actor_id)
        VALUES($1,'CHANNEL',$2,$3,'QR','TENANT',$4) RETURNING id`,[h.org,h.instance,h.channel,actor])).rows[0]!.id;
      await database.pool.query('UPDATE messaging_channels SET deleting_at=now() WHERE organization_id=$1 AND id=$2',[h.org,h.channel]);
      await database.pool.query('UPDATE instances SET archived_at=now() WHERE organization_id=$1 AND id=$2',[h.org,h.instance]);
    }else {
      deletion=(await database.pool.query<{id:string}>(`INSERT INTO lifecycle_deletions(organization_id,kind,resource_id,actor_kind,actor_id)
        VALUES($1,'ORGANIZATION',$1,'PLATFORM',$2) RETURNING id`,[h.org,actor])).rows[0]!.id;
      await database.pool.query("UPDATE organizations SET status='DISABLED' WHERE id=$1",[h.org]);
      expect((await database.pool.query('SELECT status FROM organizations WHERE id=$1',[h.org])).rows).toEqual([{status:'DISABLED'}]);
    }
    await database.pool.query(`INSERT INTO lifecycle_cleanup_items(deletion_id,instance_id,upstream_key)
      SELECT $1,id,upstream_instance_key FROM instances WHERE organization_id=$2`,[deletion,h.org]);
    return deletion;
  }
  async function readyPurge(deletion:string) {
    const lease=randomUUID();
    await database.pool.query("UPDATE lifecycle_cleanup_items SET status='DONE' WHERE deletion_id=$1",[deletion]);
    await database.pool.query("UPDATE lifecycle_deletions SET status='REMOVING_DATA',lease_token=$2,lease_expires_at=now()+interval '1 minute' WHERE id=$1",[deletion,lease]);
    return lease;
  }

  it.each([
    {fence:'CHANNEL',ack:'FAILED'},{fence:'ORGANIZATION',ack:'FAILED'},
    {fence:'CHANNEL',ack:'SENT'},{fence:'ORGANIZATION',ack:'SENT'},
  ] as const)('preserva ACK final $ack depois da fence $fence com eco anterior distinto e drena sem nova materialização',async({fence,ack})=>{
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('different-old-observed-id'));
    const deletion=await restoredDeletionFence(h,fence);
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:ack==='FAILED'
      ?{state:'FAILED',canonicalErrorCode:'SYNTHETIC_DEFINITE_REJECTED',retrySafe:false}:{state:'SENT',upstreamMessageId:'different-final-ack-id'}}));
    const providerId=ack==='FAILED'?null:'different-final-ack-id';
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,source:'OPERATOR',state:ack,upstream_message_id:providerId}]);
    expect((await h.transact(tx=>tx.query('SELECT state,provider_message_id FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows).toEqual([{state:ack==='FAILED'?'REJECTED':'CONFIRMED',provider_message_id:providerId}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_bot_jobs WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2',[h.org,h.conversation]))).rows).toEqual([{mode:'BOT'}]);
    const pending=(await h.transact(tx=>observations.listQrOutboundObservations(tx,h.org,h.conversation))).data;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({disposition:'RECONCILE',blocking:false,reason:'QR_LIFECYCLE_RECONCILE',attempts:[]});
    expect((await h.transact(tx=>tx.query('SELECT message_id,abandoned_by FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{message_id:null,abandoned_by:null}]);
    const worker=new Pool({connectionString:connectionStringForRole(database.connectionString,'jrc_lifecycle')});
    try {
      expect((await worker.query('SELECT lifecycle_pending_count($1,$2,NULL)::int AS count',[h.org,fence==='CHANNEL'?h.channel:null])).rows).toEqual([{count:0}]);
      const lease=await readyPurge(deletion);
      await worker.query(fence==='CHANNEL'?'SELECT lifecycle_purge_channel($1,$2)':'SELECT lifecycle_purge_organization($1,$2)',[deletion,lease]);
    }finally{await worker.end();}
    expect((await database.pool.query('SELECT status FROM lifecycle_deletions WHERE id=$1',[deletion])).rows).toEqual([{status:'COMPLETED'}]);
    for(const table of ['qr_outbound_observations','qr_dispatch_attempts','messaging_messages','messaging_outbox'])
      expect((await database.pool.query(`SELECT organization_id FROM ${table} WHERE organization_id=$1`,[h.org])).rows).toHaveLength(0);
  });

  it.each(['CHANNEL','ORGANIZATION'] as const)('conserva resultado UNKNOWN bloqueante após fence %s sem usar exclusão como certeza',async fence=>{
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('old-unknown-before-fence'));
    const deletion=await restoredDeletionFence(h,fence);
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,source:'OPERATOR',state:'UNKNOWN',upstream_message_id:null}]);
    expect((await h.transact(tx=>tx.query('SELECT state,provider_message_id FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows).toEqual([{state:'UNKNOWN',provider_message_id:null}]);
    expect((await h.transact(tx=>observations.listQrOutboundObservations(tx,h.org,h.conversation))).data).toMatchObject([{disposition:'RECONCILE',blocking:true,reason:'QR_ACK_PENDING',attempts:[{state:'UNKNOWN'}]}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    const worker=new Pool({connectionString:connectionStringForRole(database.connectionString,'jrc_lifecycle')});
    try {
      expect(Number((await worker.query('SELECT lifecycle_pending_count($1,$2,NULL)::int AS count',[h.org,fence==='CHANNEL'?h.channel:null])).rows[0]!.count)).toBeGreaterThan(0);
      const lease=await readyPurge(deletion);
      await expect(worker.query(fence==='CHANNEL'?'SELECT lifecycle_purge_channel($1,$2)':'SELECT lifecycle_purge_organization($1,$2)',[deletion,lease])).rejects.toMatchObject({constraint:'lifecycle_pending_work'});
    }finally{await worker.end();}
  });

  it('mantém provider IDs iguais separados por organização e conexão', async () => {
    const a = await harness(), b = await harness();
    await a.qr.ingest(a.channel, a.auth, a.payload('same-provider-id'));
    await b.qr.ingest(b.channel, b.auth, b.payload('same-provider-id'));
    expect((await a.outgoing()).rows).toHaveLength(1);
    expect((await b.outgoing()).rows).toHaveLength(1);
    expect((await a.outgoing()).rows[0]!.id).not.toBe((await b.outgoing()).rows[0]!.id);
  });
  it('rejeita ingresso quando a persistência falha antes do ACK e desfaz efeitos do bot',async()=>{
    const h=await harness();h.rejectWrite();
    await expect(h.qr.ingest(h.channel,h.auth,h.payload('rollback-observation'))).rejects.toThrow('SYNTHETIC_WRITE_FAILED');
    expect((await h.outgoing()).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT id FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2',[h.org,h.conversation]))).rows).toEqual([{mode:'BOT'}]);
  });

  it('two real QR workers retain one accepted provider call when the receipt transaction rolls back before commit', async () => {
    const h = await harness();
    const messageId = randomUUID();
    await h.transact(async tx => {
      await repository.enqueueOutgoing(tx, { id: messageId, organizationId:h.org, channelId:h.channel, conversationId:h.conversation,
        source:'OPERATOR', content:{ type:'TEXT',text:'Synthetic worker failure' }, idempotencyKey:randomUUID(),
        bodyHash:'synthetic-worker-failure', policy:{requireOptIn:false} });
      await tx.query("UPDATE messaging_outbox SET available_at=now()-interval '1 minute' WHERE organization_id=$1 AND message_id=$2",[h.org,messageId]);
    });
    let notifyAccepted!:()=>void, releaseResponse!:()=>void;
    const accepted = new Promise<void>(resolve => { notifyAccepted = resolve; });
    const pendingResponse = new Promise<void>(resolve => { releaseResponse = resolve; });
    const physicalCalls:string[] = [];
    const unexpected = async () => { throw new Error('unexpected transport'); };
    const worker = (rollbackReceipt = false) => createMessagingWorker({
      repository:rollbackReceipt ? { ...repository, async completeSend(tx, args) {
        await repository.completeSend(tx,args);
        throw new Error('synthetic worker loss before commit');
      }} : repository,
      transact:(org, operation)=>withOrganizationTransaction(pool,org,operation),
      resolveMetaClient:unexpected, resolveTypebotClient:unexpected,
      resolveQrClient:async()=>({sendTemplate:unexpected,listTemplates:async()=>[],sendText:async(_to,text)=>{
        physicalCalls.push(text);
        notifyAccepted();
        await pendingResponse;
        return { upstreamMessageId:'synthetic-accepted-by-provider' };
      }}),
    });
    const first = worker(true), second = worker();
    const interrupted = expect(first.runOnce(h.org)).rejects.toThrow('synthetic worker loss before commit');
    try {
      await accepted;
      await second.runOnce(h.org);
      expect(physicalCalls).toEqual(['Synthetic worker failure']);
    } finally { releaseResponse(); }
    await interrupted;
    const attempts = async()=> (await h.transact(tx=>tx.query(
      'SELECT state,provider_message_id FROM qr_dispatch_attempts WHERE organization_id=$1 AND message_id=$2',[h.org,messageId]))).rows;
    expect(await attempts()).toEqual([{state:'DISPATCHED',provider_message_id:null}]);
    await h.transact(async tx=>{
      await tx.query("UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2",[h.org,messageId]);
      await tx.query("UPDATE messaging_outbox SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2",[h.org,messageId]);
    });
    await Promise.all([second.runOnce(h.org),worker().runOnce(h.org)]);
    expect(await attempts()).toEqual([{state:'UNKNOWN',provider_message_id:null}]);
    expect((await h.outgoing()).rows).toMatchObject([{id:messageId,state:'UNKNOWN',upstream_message_id:null}]);
    expect((await h.transact(tx=>tx.query('SELECT message_id FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toEqual([]);
    expect(physicalCalls).toEqual(['Synthetic worker failure']);
  });

  it('two worker processes send one HTTP POST when the provider accepts the original and the sender dies before receiving its ACK', async () => {
    const h = await harness();
    const messageId = randomUUID();
    const text = 'Synthetic HTTP crash probe';
    const enqueue = () => h.transact(tx => repository.enqueueOutgoing(tx, {
      id: messageId, organizationId: h.org, channelId: h.channel, conversationId: h.conversation,
      source: 'OPERATOR', content: { type: 'TEXT', text }, idempotencyKey: messageId, bodyHash: text,
      policy: { requireOptIn: false },
    }));
    const posts: { method?: string; path?: string; body: string }[] = [];
    const workers = new Map<string, ChildProcess>();
    const stopped: Promise<unknown>[] = [];
    let accepted = 0;
    let sender: ChildProcess | undefined;
    const provider = createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', part => { body += part; });
      req.on('end', () => {
        posts.push({ method: req.method, path: req.url, body });
        const worker = workers.get(String(req.headers.apikey));
        if (!worker || req.method !== 'POST' || req.url !== `/message/sendText/${h.upstreamKey}` ||
            JSON.parse(body).text !== text) {
          res.writeHead(400).end();
          return;
        }
        accepted++;
        if (!sender) {
          sender = worker;
          // The provider has accepted and counted the POST. No HTTP ACK is returned to the winning worker.
          sender.kill('SIGKILL');
          return;
        }
        res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ key: { id: 'synthetic-duplicate' } }));
      });
    });
    await new Promise<void>((resolve, reject) => {
      provider.once('error', reject);
      provider.listen(0, '127.0.0.1', resolve);
    });
    const address = provider.address();
    if (typeof address !== 'object' || !address) throw new Error('Missing loopback listener');
    const origin = `http://127.0.0.1:${address.port}`;
    const options = { interval: 100, timeout: 20_000 };
    try {
      for (let i = 0; i < 2; i++) {
        const key = randomUUID();
        const binary = fileURLToPath(new URL('../../dist/commands/messaging-worker.js', import.meta.url));
        const child = spawn(process.execPath, [binary, '--watch'], {
          stdio: 'ignore', env: {
            DATABASE_URL: connectionStringForRole(database.connectionString, 'jrc_app'),
            EVOLUTION_BASE_URL: origin, EVOLUTION_API_KEY: key, QR_WEBHOOK_SIGNING_KEY: signingKey, QR_WEBHOOK_ORIGIN: origin,
            QR_DISPATCH_TRACE_ORGANIZATIONS: h.org, MESSAGING_WORKER_ORGANIZATIONS: h.org, MESSAGING_WORKER_MODE: 'allowlist',
          },
        });
        workers.set(key, child);
        stopped.push(once(child, 'exit'));
      }
      await vi.waitFor(async () => {
        const heartbeat = await database.pool.query('SELECT count(*)::int AS workers FROM operational_heartbeats WHERE organization_id=$1 AND component=$2',
          [h.org, 'MESSAGING_WORKER']);
        expect(heartbeat.rows[0].workers).toBe(2);
      }, options);
      await enqueue();
      await vi.waitFor(() => expect(sender?.signalCode).toBe('SIGKILL'), options);
      const attempt = () => h.transact(tx => tx.query(
        'SELECT state, physical_dispatch, physical_response_key, provider_message_id FROM qr_traced_dispatch_attempts WHERE organization_id=$1 AND message_id=$2',
        [h.org, messageId]));
      expect((await attempt()).rows).toMatchObject([{ state: 'DISPATCHED', physical_dispatch: { instanceId: h.instance },
        physical_response_key: null, provider_message_id: null }]);
      // Advance only these two leases in the disposable DB so the surviving process can recover immediately.
      await h.transact(async tx => {
        await tx.query("UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2", [h.org, messageId]);
        await tx.query("UPDATE messaging_outbox SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2", [h.org, messageId]);
      });
      await vi.waitFor(async () => {
        expect((await attempt()).rows).toMatchObject([{ state: 'UNKNOWN', physical_response_key: null, provider_message_id: null }]);
      }, options);
      expect(await enqueue()).toMatchObject({ kind: 'replayed', message: { id: messageId, state: 'UNKNOWN' } });
      expect((await h.outgoing()).rows).toMatchObject([{ id: messageId, state: 'UNKNOWN', upstream_message_id: null }]);
      expect((await h.transact(tx => tx.query('SELECT message_id FROM messaging_outbox WHERE organization_id=$1', [h.org]))).rows).toEqual([]);
      expect(accepted).toBe(1);
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0]!.body)).toEqual({ number: '15550000001', text, linkPreview: false });
      console.info('QR crash probe: workers=2, provider_POSTs=1, accepted=1, duplicate_POSTs=0, attempts=1, Broker=UNKNOWN, pending_outbox=0');
    } finally {
      for (const child of workers.values()) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await Promise.allSettled(stopped);
      const closed = once(provider, 'close');
      provider.close();
      provider.closeAllConnections();
      await closed;
    }
  }, 75_000);

  it('recupera callback não persistido como UNKNOWN sem reenviar nem classificar por conteúdo', async () => {
    const h=await harness(),attempt=await h.sending();
    let sends=0;
    await expect(dispatchClaim(attempt.claim,{
      validate:async()=>true, // sending() already performed the durable pre-dispatch validation.
      resolveClient:async()=>({
        sendText:async()=>{
          sends++;
          await h.qr.ingest(h.channel,h.auth,h.payload('before-crash'));
          return {upstreamMessageId:'before-crash'};
        },
        listTemplates:async()=>[],
        sendTemplate:async()=>{throw new Error('unexpected template');},
      }),
      complete:async()=>{throw new Error('simulated worker loss before receipt commit');},
    })).rejects.toThrow('simulated worker loss before receipt commit');
    await h.transact(tx=>tx.query(`UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1`,[h.org]));
    await h.transact(tx=>observations.recoverQrOutboundObservations(tx,h.org));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'UNKNOWN',upstream_message_id:null}]);
    expect((await h.transact(tx=>tx.query('SELECT state FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows).toEqual([{state:'UNKNOWN'}]);
    expect((await h.transact(tx=>tx.query('SELECT blocking,disposition FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{blocking:true,disposition:'RECONCILE'}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    const claimAgain=()=>h.transact(tx=>repository.claimOutgoing(tx,{organizationId:h.org,workerId:randomUUID(),now:new Date(),leaseMs:120000,limit:1}));
    expect(await Promise.all([claimAgain(),claimAgain()])).toEqual([[],[]]);
    expect(sends).toBe(1);
  });
  it('recuperação e expiração concorrem sem inverter locks de mensagem e outbox',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.transact(async tx=>{
      await tx.query(`UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1`,[h.org]);
      await tx.query(`UPDATE messaging_outbox SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1`,[h.org]);
    });
    let announceHeld!:()=>void,continueRecovery!:()=>void;
    const held=new Promise<void>(resolve=>{announceHeld=resolve;}),proceed=new Promise<void>(resolve=>{continueRecovery=resolve;});
    const recovering=h.transact(async tx=>{
      const wrapped=new Proxy(tx,{get(target,key){if(key!=='query')return Reflect.get(target,key);return async(sql:string,args?:unknown[])=>{
        const result=await target.query(sql,args);
        if(sql.includes('WITH expired AS (UPDATE qr_dispatch_attempts')){announceHeld();await proceed;}
        return result;
      };}});
      await observations.recoverQrOutboundObservations(wrapped,h.org);
    });
    await held;
    const claiming=h.transact(async tx=>{
      await tx.query('SET LOCAL lock_timeout=\'5s\'');
      await tx.query('SELECT message_id FROM messaging_outbox WHERE organization_id=$1 AND message_id=$2 FOR UPDATE',[h.org,attempt.messageId]);
      continueRecovery();
      return repository.claimOutgoing(tx,{organizationId:h.org,workerId:randomUUID(),now:new Date(),leaseMs:120000,limit:1});
    });
    const results=await Promise.allSettled([recovering,claiming]);
    expect(results.map(result=>result.status)).toEqual(['fulfilled','fulfilled']);
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'UNKNOWN'}]);
    expect((await h.transact(tx=>tx.query('SELECT message_id FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
  },15000);
  it('recupera tentativa UNKNOWN sem eco por abandono explícito sem fabricar observação ou envio',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.transact(tx=>tx.query(`UPDATE qr_dispatch_attempts SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1`,[h.org]));
    await h.transact(tx=>observations.recoverQrOutboundObservations(tx,h.org));
    const ops=observations as unknown as {listQrDispatchAttempts:(tx:Parameters<typeof observations.recoverQrOutboundObservations>[0],org:string,conversation:string)=>Promise<{data:Array<{id:string;revision:number;state:string}>}>;abandonQrDispatchAttempt:(tx:Parameters<typeof observations.recoverQrOutboundObservations>[0],input:unknown)=>Promise<unknown>};
    const listed=await h.transact(tx=>ops.listQrDispatchAttempts(tx,h.org,h.conversation));
    expect(listed.data).toMatchObject([{state:'UNKNOWN',revision:2}]);
    expect((await h.transact(tx=>tx.query('SELECT id FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    const uncertain=listed.data[0]!;
    await expect(h.transact(tx=>ops.abandonQrDispatchAttempt(tx,{organizationId:h.org,id:uncertain.id,expectedRevision:uncertain.revision+1,actorId:h.actor,reason:'Sem eco, abandono sem reenviar'}))).rejects.toMatchObject({code:'QR_ATTEMPT_CHANGED'});
    await h.transact(tx=>ops.abandonQrDispatchAttempt(tx,{organizationId:h.org,id:uncertain.id,expectedRevision:uncertain.revision,actorId:h.actor,reason:'Sem eco, abandono sem reenviar'}));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'UNKNOWN',upstream_message_id:null}]);
    expect((await h.transact(tx=>tx.query('SELECT id FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
    expect((await h.transact(tx=>tx.query("SELECT actor_id FROM integration_audit WHERE organization_id=$1 AND action='QR_DISPATCH_ATTEMPT_ABANDONED'",[h.org]))).rows).toEqual([{actor_id:h.actor}]);
    await h.qr.ingest(h.channel,h.auth,h.payload('late-no-echo-attempt'));
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.transact(tx=>tx.query('SELECT blocking,disposition FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{blocking:false,disposition:'RECONCILE'}]);
    expect((await h.sending('Nova ação após abandono sem eco')).messageId).not.toBe(attempt.messageId);
  });

  it('abandona pendência explicitamente mantendo UNKNOWN e eco tardio sem autoria inventada', async () => {
    const h=await harness(),attempt=await h.sending();
    await h.qr.ingest(h.channel,h.auth,h.payload('uncertain-to-abandon'));
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    const o=(await h.transact(tx=>tx.query('SELECT id,revision FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows[0]!;
    const attempts=(await h.transact(tx=>tx.query('SELECT id FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows.map(row=>row.id);
    const abandon=(observations as unknown as {abandonQrOutboundObservation: (tx:Parameters<typeof observations.recoverQrOutboundObservations>[0],input:unknown)=>Promise<unknown>}).abandonQrOutboundObservation;
    await h.transact(tx=>abandon(tx,{organizationId:h.org,id:o.id,expectedRevision:o.revision,attemptIds:attempts,actorId:h.actor,reason:'Operação sintética abandonada sem reenvio'}));
    expect((await h.outgoing()).rows).toMatchObject([{id:attempt.messageId,state:'UNKNOWN',upstream_message_id:null}]);
    expect((await h.transact(tx=>tx.query('SELECT disposition,blocking FROM qr_outbound_observations WHERE organization_id=$1 AND id=$2',[h.org,o.id]))).rows).toEqual([{disposition:'ABANDONED',blocking:false}]);
    await h.qr.ingest(h.channel,h.auth,h.payload('late-unproven-echo'));
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.transact(tx=>tx.query('SELECT disposition,blocking,reason FROM qr_outbound_observations WHERE organization_id=$1 AND provider_message_id=$2',[h.org,'late-unproven-echo']))).rows).toEqual([{disposition:'RECONCILE',blocking:false,reason:'QR_ABANDONED_ATTEMPT_UNRESOLVED'}]);
    // A new operator attempt is allowed, without replaying the old unknown message.
    const next=await h.sending('Nova ação explícita');
    expect(next.messageId).not.toBe(attempt.messageId);
  });
  it('rejeita revisão antiga, conjunto de tentativas diferente e despacho ainda ativo',async()=>{
    const h=await harness(),attempt=await h.sending();await h.qr.ingest(h.channel,h.auth,h.payload('guarded-abandon'));
    const o=(await h.transact(tx=>tx.query('SELECT id,revision FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows[0]!;
    const ids=(await h.transact(tx=>tx.query('SELECT id FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows.map(row=>row.id);
    const input={organizationId:h.org,id:o.id,expectedRevision:o.revision,attemptIds:ids,actorId:h.actor,reason:'Abandono sintético sem reenvio'};
    await expect(h.transact(tx=>observations.abandonQrOutboundObservation(tx,input))).rejects.toMatchObject({code:'QR_DISPATCH_STILL_ACTIVE'});
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    await expect(h.transact(tx=>observations.abandonQrOutboundObservation(tx,{...input,expectedRevision:o.revision+1}))).rejects.toMatchObject({code:'QR_OBSERVATION_CHANGED'});
    await expect(h.transact(tx=>observations.abandonQrOutboundObservation(tx,{...input,attemptIds:[]}))).rejects.toMatchObject({code:'QR_ATTEMPTS_CHANGED'});
    await runInAdminTransaction(database.pool,async tx=>{
      const replacement=(await tx.query("INSERT INTO users(email,password_hash) VALUES($1,'synthetic') RETURNING id",[`${randomUUID()}@example.test`])).rows[0]!.id;
      await tx.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'OWNER')",[h.org,replacement]);
      await tx.query("UPDATE memberships SET role='OPERATOR' WHERE organization_id=$1 AND user_id=$2",[h.org,h.actor]);
    });
    await expect(h.transact(tx=>observations.abandonQrOutboundObservation(tx,input))).rejects.toMatchObject({code:'FORBIDDEN'});
    expect((await h.outgoing()).rows).toHaveLength(1);
    expect((await h.transact(tx=>tx.query('SELECT blocking FROM qr_outbound_observations WHERE organization_id=$1',[h.org]))).rows).toEqual([{blocking:true}]);
  });
  it('mantém pendência visível após cem tombstones e retorna abandono fora da janela de listagem',async()=>{
    const h=await harness(),attempt=await h.sending();
    await h.transact(tx=>tx.query(`INSERT INTO qr_outbound_observations(organization_id,channel_id,conversation_id,provider_message_id,content,occurred_at,disposition,blocking,reason,abandoned_by,abandonment_reason,created_at)
      SELECT $1,$2,$3,'tombstone-'||n,'{"type":"TEXT","text":"Sintético"}'::jsonb,now(),'ABANDONED',false,'QR_OBSERVATION_ABANDONED',$4,'Sintético',now()-interval '1 day'
      FROM generate_series(1,100) n`,[h.org,h.channel,h.conversation,h.actor]));
    await h.qr.ingest(h.channel,h.auth,h.payload('new-visible-pending'));
    await h.transact(tx=>repository.completeSend(tx,{organizationId:h.org,...attempt,outcome:{state:'UNKNOWN',canonicalErrorCode:'QR_SEND_UNKNOWN'}}));
    const active=(await h.transact(tx=>tx.query('SELECT id,revision FROM qr_outbound_observations WHERE organization_id=$1 AND provider_message_id=$2',[h.org,'new-visible-pending']))).rows[0]!;
    expect((await h.transact(tx=>observations.listQrOutboundObservations(tx,h.org,h.conversation))).data[0]!.id).toBe(active.id);
    await h.transact(tx=>tx.query(`INSERT INTO qr_outbound_observations(organization_id,channel_id,conversation_id,provider_message_id,content,occurred_at,created_at)
      SELECT $1,$2,$3,'future-pending-'||n,'{"type":"TEXT","text":"Sintético"}'::jsonb,now(),now()+interval '1 minute' FROM generate_series(1,101) n`,[h.org,h.channel,h.conversation]));
    expect((await h.transact(tx=>observations.listQrOutboundObservations(tx,h.org,h.conversation))).data.some(o=>o.id===active.id)).toBe(false);
    const attempts=(await h.transact(tx=>tx.query('SELECT id FROM qr_dispatch_attempts WHERE organization_id=$1',[h.org]))).rows.map(row=>row.id);
    expect(await h.transact(tx=>observations.abandonQrOutboundObservation(tx,{organizationId:h.org,id:active.id,expectedRevision:active.revision,attemptIds:attempts,actorId:h.actor,reason:'Abandono sintético fora da janela'}))).toMatchObject({id:active.id,disposition:'ABANDONED',blocking:false});
  });

  async function mirror(h:Awaited<ReturnType<typeof harness>>) {
    const sent:Array<{text:string;bytes?:Uint8Array;attributes:unknown}>=[];
    const patches:Array<{status:string;remoteId:number;hasMap:boolean}>=[];
    let nextMessageId=60;
    const options:ChatwootOptions={baseUrl:`https://${h.org}.example.test`,publicOrigin:'https://broker.example.test',encryptionKey:Buffer.alloc(32,11).toString('base64'),
      controlEnabled:false,embedEnabled:false,transact:(org,work)=>withOrganizationTransaction(pool,org,work),resolveIntegration:async()=>h.org,
      async fetch(input,init) {
        const path=new URL(String(input)).pathname,method=init?.method??'GET';
        if(path.endsWith('/live-ingress/v1/capability'))return new Response('{}',{status:404});
        if(init?.body instanceof FormData) {
          sent.push({text:String(init.body.get('content')),bytes:new Uint8Array(await (init.body.get('attachments[]') as Blob).arrayBuffer()),attributes:JSON.parse(String(init.body.get('content_attributes')))});
          return Response.json({id:++nextMessageId});
        }
        const body=init?.body?JSON.parse(String(init.body)):{};
        if(path==='/api/v1/profile')return Response.json({accounts:[{id:1,role:'administrator'}]});
        if(path.endsWith('/inboxes')&&method==='POST')return Response.json({id:31,name:'P4',channel_type:'Channel::Api',secret:'synthetic-callback-secret',webhook_url:body.channel.webhook_url});
        if(path.endsWith('/contacts/search'))return Response.json({payload:[]});
        if(path.endsWith('/contacts'))return Response.json({payload:{contact:{id:41}}});
        if(path.endsWith('/contact_inboxes'))return Response.json({source_id:'synthetic-source'});
        if(path.endsWith('/conversations'))return Response.json({id:51});
        if(path.endsWith('/messages')&&method==='POST'){sent.push({text:body.content,attributes:body.content_attributes});return Response.json({id:++nextMessageId});}
        if(method==='PATCH'){
          const remoteId=Number(path.split('/').at(-1));
          const map=await h.transact(tx=>tx.query('SELECT 1 FROM chatwoot_messages WHERE organization_id=$1 AND remote_message_id=$2',[h.org,remoteId]));
          patches.push({status:body.status,remoteId,hasMap:map.rowCount===1});
          return Response.json({});
        }
        throw new Error('Unexpected synthetic mirror route '+path);
      }};
    const media=createMediaStore({encryptionKey:options.encryptionKey,transact:options.transact,async download(){return {bytes:new Uint8Array([1,2,3]),mimeType:'image/png',kind:'image' as const,fileName:'synthetic.png'};}});
    options.media=media;
    const service=createChatwootService(options);
    await service.bindAccount(h.org,{accountId:1,token:'synthetic-account-token'});
    await service.connect(h.org,{channelId:h.channel,name:'P4'});
    return {sent,patches,media,options,worker:createChatwootWorker(options)};
  }
  it.each([
    { stage: 'before', enabled: true, holds: 1, status: 'SUCCEEDED', sends: 1 },
    { stage: 'before', enabled: false, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'after', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'posted', enabled: true, holds: 1, status: 'UNKNOWN', sends: 1 },
    { stage: 'media', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'delivered', enabled: true, holds: 1, status: 'SUCCEEDED', sends: 1 },
    { stage: 'nativeDelivered', enabled: true, holds: 1, status: 'SUCCEEDED', sends: 1 },
    { stage: 'attemptedSibling', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'changedMap', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'destinationChanged', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'priorAttempt', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'priorMap', enabled: true, holds: 1, status: 'UNKNOWN', sends: 0 },
    { stage: 'replacedLease', enabled: true, holds: 1, status: 'RUNNING', sends: 0 },
    { stage: 'before', enabled: true, holds: 3, status: 'UNKNOWN', sends: 0 },
  ])('handles a server statement timeout $stage the first mirror ledger, enabled=$enabled, holds=$holds', async scenario => {
    const h = await harness(), m = await mirror(h);
    await h.qr.ingest(h.channel, h.auth, h.payload('synthetic-timeout', true,
      scenario.stage==='media'?{imageMessage:{caption:'Synthetic media'}}:undefined));
    if(scenario.stage==='media')await m.media.runOnce(h.org);
    const native=scenario.stage==='nativeDelivered', receiptId=randomUUID();
    if(native){
      // Count actual loopback message requests independently from the worker.
      const receiver=createServer(async (req,res)=>{
        const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
        const envelope=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        res.setHeader('Content-Type','application/json');
        if(req.url?.endsWith('/capability'))res.end(JSON.stringify({...envelope,account_id:1,inbox_id:31,
          supports_text:true,supports_media:true,supports_occurred_at:true,max_media_bytes:16777216}));
        else if(req.method==='POST' && req.url?.endsWith('/messages')){
          m.sent.push({text:envelope.content,attributes:envelope.message_origin});
          res.end(JSON.stringify({...liveIngressLookup(envelope),account_id:1,inbox_id:31,
            receipt_id:receiptId,state:'PERSISTED',message_id:61}));
        }else{res.statusCode=404;res.end('{}');}
      });
      receiver.listen(0,'127.0.0.1');
      await once(receiver,'listening');
      onTestFinished(()=>new Promise<void>((resolve,reject)=>receiver.close(err=>err?reject(err):resolve())));
      const address=receiver.address();if(!address||typeof address==='string')throw Error('Synthetic receiver unavailable');
      const stock=m.options.fetch!;
      m.options.fetch=(input,init)=>{
        const path=new URL(String(input)).pathname;
        return path.includes('/live-ingress/v1/')?fetch(`http://127.0.0.1:${address.port}${path}`,init):stock(input,init);
      };
    }
    const hasSibling=scenario.stage==='delivered'||native||scenario.stage==='attemptedSibling';
    if(hasSibling){
      await h.qr.ingest(h.channel,h.auth,{event:'messages.update',instance:h.upstreamKey,
        data:{status:'DELIVERY_ACK',key:{id:'synthetic-timeout',fromMe:true,remoteJid:'15550000001@s.whatsapp.net'}}});
      expect((await h.outgoing()).rows[0].state).toBe('DELIVERED');
      const sibling=await h.transact(t=>t.query(`SELECT attempts,status,lease_token,lease_expires_at,payload FROM integration_jobs
        WHERE organization_id=$1 AND dedupe_key='message:'||message_id::text||':DELIVERED'`,[h.org]));
      expect(sibling.rows).toEqual([{attempts:0,status:'PENDING',lease_token:null,lease_expires_at:null,payload:{}}]);
      if(scenario.stage==='attemptedSibling')await h.transact(t=>t.query(`UPDATE integration_jobs SET attempts=1
        WHERE organization_id=$1 AND dedupe_key='message:'||message_id::text||':DELIVERED'`,[h.org]));
    }
    const timeouts: string[] = [];
    const contender = createChatwootWorker(m.options);
    const options: ChatwootOptions = {
      ...m.options, preDispatchTimeoutOrganizations: new Set(scenario.enabled ? [h.org] : []),
      transact: (org, work) => m.options.transact(org, async tx => {
        const wrapped = new Proxy(tx, { get(target, prop) {
          if (prop !== 'query') return Reflect.get(target, prop);
          return async (sql: string, args?: unknown[]) => {
            if (!sql.includes('from messaging_channels where organization_id=$1 and id=$2 for no key update') ||
                timeouts.length >= scenario.holds) return target.query(sql, args);
            const phase = await database.pool.query(`SELECT
              EXISTS(SELECT 1 FROM chatwoot_mirror_attempts a WHERE a.organization_id=j.organization_id AND a.job_id=j.id) AS started
              FROM integration_jobs j WHERE j.organization_id=$1 AND j.status='RUNNING' AND j.payload->>'operation'='SEND_MESSAGE'`, [org]);
            const postIntent=scenario.stage==='after'||scenario.stage==='posted';
            if (!phase.rowCount || phase.rows[0].started !== postIntent ||
                (scenario.stage==='posted' && m.sent.length===0)) return target.query(sql, args);
            const holder = await database.pool.connect();
            try {
              await holder.query('BEGIN');
              await holder.query('SELECT id FROM messaging_channels WHERE organization_id=$1 AND id=$2 FOR NO KEY UPDATE', [org,h.channel]);
              await target.query("SET LOCAL statement_timeout='90ms'");
              return await target.query(sql, args);
            } catch (error) {
              timeouts.push((error as { code: string }).code);
              throw error;
            } finally {
              await holder.query('ROLLBACK');
              holder.release();
              if (timeouts.length === 1) {
                await contender.runOnce(org);
                if(scenario.stage==='changedMap')await database.pool.query(
                  'UPDATE chatwoot_conversations SET remote_conversation_id=remote_conversation_id+100 WHERE organization_id=$1',[org]);
                if(scenario.stage==='destinationChanged')await database.pool.query(
                  "UPDATE chatwoot_destinations SET approval_status='REVOKED' WHERE organization_id=$1",[org]);
                if(scenario.stage==='priorMap')await database.pool.query(`INSERT INTO chatwoot_messages(organization_id,integration_id,message_id,remote_message_id)
                  SELECT organization_id,integration_id,message_id,737 FROM integration_jobs WHERE organization_id=$1 AND status='RUNNING'`,[org]);
                if(scenario.stage==='priorAttempt')await database.pool.query(`INSERT INTO chatwoot_mirror_attempts
                  (organization_id,integration_id,channel_id,destination_revision,account_id,inbox_id,conversation_id,remote_conversation_id,
                   cycle,message_id,job_id,lease_token,state)
                  SELECT j.organization_id,j.integration_id,$2,1,1,31,$3,51,1,j.message_id,j.id,j.lease_token,'UNKNOWN'
                  FROM integration_jobs j WHERE j.organization_id=$1 AND j.status='RUNNING'`,[org,h.channel,h.conversation]);
                if(scenario.stage==='replacedLease')await database.pool.query(
                  "UPDATE integration_jobs SET lease_token=$2 WHERE organization_id=$1 AND status='RUNNING'",[org,receiptId]);
                if(hasSibling)expect((await database.pool.query(`SELECT status FROM integration_jobs WHERE organization_id=$1
                  AND dedupe_key='message:'||message_id::text||':DELIVERED'`,[org])).rows).toEqual([{status:'PENDING'}]);
              }
            }
          };
        } });
        return work(wrapped);
      }),
    };
    await createChatwootWorker(options).runOnce(h.org);
    expect(timeouts).toEqual(Array(scenario.holds).fill('57014'));
    expect((await database.pool.query("SELECT status,attempts FROM integration_jobs WHERE organization_id=$1 AND dedupe_key='message:'||message_id::text||':SENT'", [h.org])).rows)
      .toEqual([{ status: scenario.status, attempts: 1 }]);
    if(scenario.stage==='delivered'||native){
      await contender.runOnce(h.org);
      expect((await database.pool.query(`SELECT status,attempts FROM integration_jobs WHERE organization_id=$1
        AND dedupe_key='message:'||message_id::text||':DELIVERED'`,[h.org])).rows).toEqual([{status:'SUCCEEDED',attempts:1}]);
      expect(m.patches).toEqual(Array(2).fill({status:'delivered',remoteId:61,hasMap:true}));
      if(native){
        const proof=await database.pool.query(`SELECT j.payload->>'mirrorProtocol' AS protocol,
          j.payload->'liveIngressProof'->>'receipt_id' AS receipt,a.state,a.remote_message_id::int AS message
          FROM integration_jobs j JOIN chatwoot_mirror_attempts a ON a.organization_id=j.organization_id AND a.job_id=j.id
          WHERE j.organization_id=$1`,[h.org]);
        expect(proof.rows).toEqual([{protocol:'jrc-live-ingress/1',receipt:receiptId,state:'CONFIRMED',message:61}]);
      }
    }
    expect(m.sent).toHaveLength(scenario.sends);
    const durable = await database.pool.query(`SELECT
      (SELECT count(*)::int FROM chatwoot_mirror_attempts WHERE organization_id=$1) AS attempts,
      (SELECT count(*)::int FROM chatwoot_messages WHERE organization_id=$1) AS mapped,
      (SELECT count(*)::int FROM messaging_outbox WHERE organization_id=$1) AS whatsapp`, [h.org]);
    expect(durable.rows[0]).toEqual({ attempts: ['after','priorAttempt'].includes(scenario.stage)?1:scenario.sends,
      mapped: scenario.status==='SUCCEEDED'||scenario.stage==='priorMap'?1:0, whatsapp: 0 });
    if(scenario.stage==='replacedLease')expect((await database.pool.query(
      'SELECT lease_token FROM integration_jobs WHERE organization_id=$1',[h.org])).rows).toEqual([{lease_token:receiptId}]);
  });
  it('espelha saída externa em Chatwoot com origem explícita e sem outbox WhatsApp',async()=>{
    const h=await harness(),m=await mirror(h);
    await h.qr.ingest(h.channel,h.auth,h.payload('mirror-external-text'));
    await m.worker.runOnce(h.org);
    expect(m.sent).toEqual([{text:'[Saída observada no WhatsApp]\nSaída sintética',attributes:expect.objectContaining({jrc_broker_message_origin:'EXTERNAL_OBSERVED'})}]);
    expect((await h.transact(tx=>tx.query('SELECT * FROM messaging_outbox WHERE organization_id=$1',[h.org]))).rows).toHaveLength(0);
  });
  it('espelha mídia externa com bytes privados e legenda de origem explícita',async()=>{
    const h=await harness(),m=await mirror(h);
    await h.qr.ingest(h.channel,h.auth,h.payload('mirror-external-media',true,{imageMessage:{caption:'Mídia sintética'}}));
    await m.media.runOnce(h.org);
    await m.worker.runOnce(h.org);
    expect(m.sent).toEqual([{text:'[Saída observada no WhatsApp]\nMídia sintética',bytes:new Uint8Array([1,2,3]),attributes:expect.objectContaining({jrc_broker_message_origin:'EXTERNAL_OBSERVED'})}]);
  });
});
