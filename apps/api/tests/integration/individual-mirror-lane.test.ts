import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectionStringForRole } from './helpers/task7.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { attendanceDatabase, seedAttendanceTenant } from './helpers/attendance.js';
import { createChatwootWorker, type LiveMirrorTarget } from '../../src/modules/integrations/chatwoot-worker.js';
import { chatwootEnvironment, type ChatwootOptions } from '../../src/modules/integrations/chatwoot-service.js';
import { createPostgresMessagingRepository } from '../../src/modules/messaging/repository.js';
import { persistQrContactEvent } from '../../src/modules/messaging/qr-contact-persistence.js';
import { loadWorkerConfig } from '../../src/commands/messaging-worker.js';

let db: Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async () => { db = await attendanceDatabase();
  if (process.env.TEST_ONLINE_MIRROR_INDEXES !== "1") return;
  const ddl = await readFile(new URL('../../../../scripts/operations/online-mirror-indexes.sql', import.meta.url),'utf8');
  const client = await db.database.pool.connect();
  try {
    for (let i=0;i<2;i++) for(const stmt of ddl.split(';')) if(stmt.trim()) await client.query(stmt);
    expect((await client.query("select count(*)::int as n from pg_index where indrelid='integration_jobs'::regclass and indisvalid and indexrelid::regclass::text in ('broker_jobs_due_v1','broker_jobs_fence_v1')")).rows[0].n).toBe(2);
  } finally { client.release(); } }, 90_000);
afterAll(async () => { await db?.dispose(); });

async function fleet(inboxes: number, receiverOrigin?: string) {
  const { org, channel: seedChannel } = await seedAttendanceTenant(db.database,false);
  const origin=receiverOrigin??`https://${org}.example.test`;
  await db.database.pool.query("INSERT INTO chatwoot_accounts(organization_id,base_url,account_id,status) VALUES($1,$2,7,'READY')",[org,origin]);
  const sql = db.database.pool;
  await sql.query('UPDATE organization_limits SET max_instances=$2 WHERE organization_id=$1',[org,inboxes+1]);
  const targets: LiveMirrorTarget[] = [];
  const routes = new Map<number, { phone: string; conversation: string }>();
  const bodies: Record<string, unknown>[] = [];
  const acceptedAt: number[] = [];
  const receipts = new Map<string, Record<string, unknown>>();
  const receiptReads: string[] = [];
  const statusUpdates: { path: string; body: Record<string, unknown> }[] = [];
  let loseAck = false;
  const options: ChatwootOptions = {
    baseUrl: origin, publicOrigin: 'https://broker.example.test',
    allowLocal: receiverOrigin !== undefined,
    encryptionKey: Buffer.alloc(32, 6).toString('base64'), transact: db.transact,
    resolveIntegration: async id => targets.some(target => target.integrationId === id) ? org : undefined,
    async fetch(url, init) {
      const path = new URL(String(url)).pathname;
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const endpointInbox = Number(path.match(/\/inboxes\/(\d+)\//)?.[1]);
      if (path.endsWith('/capability')) return Response.json({ ...body, account_id: 7, inbox_id: endpointInbox, supports_text: true, supports_media: true, max_media_bytes: 16777216 });
      const detail = path.match(/\/conversations\/(\d+)$/);
      if (detail) {
        const inbox = Number(detail[1]) - 1000;
        return Response.json({id: 1000 + inbox, account_id: 7, inbox_id: inbox,
          contact_inbox: {id: 2000 + inbox, contact_id: 500 + inbox, inbox_id: inbox, source_id: 'fixture-' + inbox},
          meta: {sender: {id: 500 + inbox, phone_number: '+' + routes.get(inbox)!.phone}}});
      }
      if (init?.method === 'POST' && path.endsWith('/live-ingress/v1/messages')) {
        bodies.push({...body,inbox_id:endpointInbox});
        acceptedAt.push(performance.now());
        const receipt = {protocol: body.protocol, organization_id: body.organization_id, integration_id: body.integration_id,
          instance_id: body.instance_id, destination_revision: body.destination_revision, broker_message_id: body.broker_message_id,
          conversation_id: body.conversation_id, request_hash: body.request_hash, account_id: 7, inbox_id: endpointInbox,
          message_id: 9000 + bodies.length, receipt_id: randomUUID(), state: 'PERSISTED'};
        receipts.set(body.broker_message_id, receipt);
        if (loseAck) {
          loseAck = false;
          await sql.query("UPDATE integration_jobs SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND status='RUNNING' AND message_id=$2",[org,body.broker_message_id]);
          throw Error('Synthetic failure after receiver commit');
        }
        return Response.json(receipt);
      }
      if (init?.method === 'POST' && path.includes('/receipts/')) {
        const original = path.split('/').at(-1)!;
        receiptReads.push(original);
        return receipts.has(original) ? Response.json(receipts.get(original)) : new Response('', {status:404});
      }
      if (init?.method === 'PATCH') {
        const receipt = receipts.get(body.broker_delivery?.canonical_message_id);
        if (receipt && path === `/api/v1/accounts/${receipt.account_id}/conversations/${receipt.conversation_id}/messages/${receipt.message_id}`) {
          statusUpdates.push({ path, body });
          return Response.json({});
        }
      }
      throw Error('Unexpected physical, automation or other route: ' + path);
    }
  };
  const vault = chatwootEnvironment(options).vault;
  await sql.query('UPDATE chatwoot_accounts SET encrypted_token=$2 WHERE organization_id=$1',[org,vault.encrypt(org+':chatwoot-account','fixture')]);
  const provider = (await sql.query("UPDATE provider_accounts SET provider='BAILEYS' WHERE id=(SELECT provider_account_id FROM messaging_channels WHERE id=$1) RETURNING id",[seedChannel])).rows[0].id;
  for (let i = 0; i < inboxes; i++) {
    const inbox = 30 + i, channel = randomUUID(), instance = randomUUID(), integration = randomUUID(), conversation = randomUUID();
    const phone = '1555000' + String(inbox).padStart(4, '0');
    await sql.query("INSERT INTO instances(id,organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,$3,$4,$5,'CONNECTED')",[instance,org,provider,'Synthetic box '+inbox,instance]);
    await sql.query("INSERT INTO messaging_channels(id,organization_id,provider_account_id,provider,instance_id,credential_reference) VALUES($1,$2,$3,'BAILEYS',$4,'vault://test')",[channel,org,provider,instance]);
    const contact = (await sql.query('INSERT INTO messaging_contacts(organization_id,external_id) VALUES($1,$2) RETURNING id',[org,phone])).rows[0].id;
    await sql.query('INSERT INTO messaging_conversations(id,organization_id,channel_id,contact_id) VALUES($1,$2,$3,$4)',[conversation,org,channel,contact]);
    await sql.query("INSERT INTO chatwoot_connections(id,organization_id,channel_id,inbox_id,name,status) VALUES($1,$2,$3,$4,'box','READY')",[integration,org,channel,inbox]);
    await sql.query('INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id) VALUES($1,$2,$3,$4,$5,$6)',[org,integration,conversation,500+inbox,'fixture-'+inbox,1000+inbox]);
    await sql.query(`INSERT INTO chatwoot_connection_health(organization_id,integration_id,channel_id,identity_enforced,approved_fingerprint,observed_fingerprint,observed_connected) VALUES($1,$2,$3,true,'fixture','fixture',true)
      ON CONFLICT (organization_id,integration_id) DO UPDATE SET identity_enforced=true,approved_fingerprint='fixture',observed_fingerprint='fixture',observed_connected=true`,[org,integration,channel]);
    targets.push({organizationId:org, integrationId:integration, channelId:channel, instanceId:instance,origin:options.baseUrl!, accountId:7,inboxId:inbox,destinationRevision:1,credentialRevision:1});
    routes.set(inbox,{phone,conversation});
  }
  const repo = createPostgresMessagingRepository();
  async function queue(index: number, echo = false) {
    const target = targets[index]!, route = routes.get(target.inboxId)!;
    return db.transact(org, async tx => {
      const upstreamMessageId = randomUUID(), content = {type:'TEXT' as const, text:'Synthetic mirror'};
      if (echo) {
        const channel = await repo.findChannel(tx,org,target.channelId);
        await persistQrContactEvent(tx,channel!,{kind:'outbound',upstreamMessageId,externalId:route.phone,displayName:null,occurredAt:new Date(),content,historical:false,recoveredIdentity:false});
        return (await tx.query('SELECT id FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND upstream_message_id=$3',[org,target.channelId,upstreamMessageId])).rows[0]!.id as string;
      }
      const id = randomUUID();
      await repo.recordIncoming(tx,{id,organizationId:org,channelId:target.channelId,conversationId:route.conversation,webhookEventKey:randomUUID(),upstreamMessageId,content,scheduleBot:false});
      return id;
    });
  }
  return {org, targets, queue, options, bodies, acceptedAt, receipts, receiptReads, statusUpdates, dropAck:()=>{loseAck=true;}};
}

it('measures acceptance latency of both workers with the same backlog across six inboxes', async () => {
  async function measure(lane: 'general' | 'individual') {
    const t = await fleet(6);
    const worker = createChatwootWorker(t.options);
    const poll = lane === 'general' ? () => worker.runOnce(t.org, true) : worker.individualMirrorLane(t.targets);
    const originals = new Set<string>();
    for (let batch = 0; batch < 3; batch++) {
      for (let inbox = 0; inbox < 6; inbox++) originals.add(await t.queue(inbox, batch === 1));
    }

    const started = performance.now();
    const progress: number[] = [];
    while (t.bodies.length < originals.size && progress.length < 16) {
      if (progress.length) await sleep(lane === 'general' || !progress.at(-1) ? 1000 : 100);
      const before = t.bodies.length;
      await poll();
      const thisPoll = t.bodies.slice(before);
      progress.push(thisPoll.length);
      if (lane === 'individual') expect(new Set(thisPoll.map(body => body.inbox_id)).size).toBe(thisPoll.length);
    }

    expect(t.bodies).toHaveLength(originals.size);
    expect(new Set(t.receipts.keys())).toEqual(originals);
    expect(progress.every(count => count <= 4)).toBe(true);
    const elapsed = (percentile: number) => Math.round(t.acceptedAt[Math.ceil(t.acceptedAt.length * percentile) - 1]! - started);
    return {progress, p50Ms: elapsed(0.50), p95Ms: elapsed(0.95)};
  }

  const general = await measure('general');
  const individual = await measure('individual');
  expect(general.progress.length).toBeGreaterThanOrEqual(5);
  expect(individual.progress.length).toBeGreaterThanOrEqual(5);
  console.info('INDIVIDUAL_VS_GENERAL_BACKLOG', JSON.stringify({inboxes: 6, originals: 18, general, individual}));
}, 150_000);

it('shares a bounded mirror budget between inboxes and leaves a reply at the head for the general worker', async () => {
  const t=await fleet(6), isolated=await fleet(1);
  for(let i=0;i<6;i++) await t.queue(i);
  await isolated.queue(0);
  await db.database.pool.query("INSERT INTO integration_jobs(organization_id,integration_id,kind,dedupe_key,payload,created_at) VALUES($1,$2,'CHATWOOT_REPLY','reply-head','{}',now()-interval '1 hour')",[t.org,t.targets[0]!.integrationId]);
  const worker=createChatwootWorker(t.options);
  const lane=worker.individualMirrorLane(t.targets);
  expect(await lane()).toBe(4);
  expect(new Set(t.bodies.map(b=>b.inbox_id)).size).toBe(4);
  expect(t.bodies.map(b=>b.inbox_id)).not.toContain(t.targets[0]!.inboxId);
  await lane();
  expect(t.bodies).toHaveLength(5);
  expect((await db.database.pool.query("SELECT attempts FROM integration_jobs WHERE organization_id=$1 AND kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{attempts:0}]);
  expect(isolated.bodies).toHaveLength(0);
  expect(()=>worker.individualMirrorLane([t.targets[0]!,isolated.targets[0]!])).toThrow();
}, 90_000);

it('recovers an observed mirror from a persisted receipt across two workers after an acknowledgement is lost', async()=>{
  const t=await fleet(2);
  const original=await t.queue(0,true);
  const first=createChatwootWorker(t.options).individualMirrorLane(t.targets);
  const second=createChatwootWorker(t.options).individualMirrorLane(t.targets);
  t.dropAck();
  await Promise.all([first(),second()]);
  expect(t.bodies).toHaveLength(1);
  expect(t.bodies[0]).toMatchObject({broker_message_id:original,message_type:'outgoing',message_origin:'EXTERNAL_OBSERVED'});
  const sql=db.database.pool;
  const statuses=()=>sql.query('SELECT status,attempts,last_error FROM integration_jobs WHERE organization_id=$1 AND message_id=$2 ORDER BY created_at,id',[t.org,original]);
  expect((await statuses()).rows.some(j=>j.status==='UNKNOWN')).toBe(true);
  await sql.query("UPDATE integration_jobs SET available_at=now() WHERE organization_id=$1 AND message_id=$2 AND status='UNKNOWN'",[t.org,original]);
  await Promise.all([first(),second()]);
  expect(t.receiptReads).toEqual([original]);
  expect(t.bodies).toHaveLength(1);
  expect((await sql.query("SELECT state FROM chatwoot_mirror_attempts WHERE organization_id=$1 AND message_id=$2",[t.org,original])).rows).toEqual([{state:'CONFIRMED'}]);
  for (const table of ['messaging_outbox','qr_dispatch_attempts','messaging_bot_jobs']) {
    expect((await sql.query('SELECT count(*)::int AS n FROM '+table+' WHERE organization_id=$1',[t.org])).rows[0].n).toBe(0);
  }
},90_000);

it('leaves a disconnected, unverified, unmapped or drifted-scope inbox to its owner', async()=>{
  const t=await fleet(5), sql=db.database.pool;
  for(let i=0;i<t.targets.length;i++) await t.queue(i);
  await sql.query("UPDATE instances SET status='DISCONNECTED' WHERE id=$1",[t.targets[0]!.instanceId]);
  await sql.query('UPDATE chatwoot_connection_health SET identity_enforced=false WHERE integration_id=$1',[t.targets[1]!.integrationId]);
  await sql.query('DELETE FROM chatwoot_conversations WHERE integration_id=$1',[t.targets[2]!.integrationId]);
  const scopes=t.targets.map((target,i)=>i===3?{...target,credentialRevision:target.credentialRevision+1}:target);
  const run=createChatwootWorker(t.options).individualMirrorLane(scopes);
  await run();await run();
  expect(t.bodies.map(b=>b.inbox_id)).toEqual([t.targets[4]!.inboxId]);
  const skipped=await sql.query('SELECT attempts FROM integration_jobs WHERE organization_id=$1 AND integration_id=ANY($2::uuid[])',[t.org,t.targets.slice(0,4).map(t=>t.integrationId)]);
  expect(skipped.rows.every(row=>row.attempts===0)).toBe(true);
},90_000);

it('requires a single allowlisted tenant and unique pinned targets for the individual mirror command', async()=>{
  const t=await fleet(2),foreign=await fleet(1);
  const config={DATABASE_URL:'postgresql://jrc_app@127.0.0.1/fixture', MESSAGING_WORKER_LANE:'individual-mirrors',
    MESSAGING_WORKER_ORGANIZATIONS:t.org, MESSAGING_WORKER_MIRROR_TARGETS_JSON:JSON.stringify(t.targets)};
  expect(loadWorkerConfig(config)).toMatchObject({lane:'individual-mirrors',mirrorTargets:t.targets});
  for(const invalid of [{MESSAGING_WORKER_MODE:'automatic'},{MESSAGING_WORKER_SHARDS:'2'},
    {MESSAGING_WORKER_ORGANIZATIONS:foreign.org},{MESSAGING_WORKER_MIRROR_TARGETS_JSON:'[]'},
    {MESSAGING_WORKER_MIRROR_TARGETS_JSON:JSON.stringify([t.targets[0],t.targets[0]])}])
    expect(()=>loadWorkerConfig({...config,...invalid})).toThrow();
});

it('uses two real individual mirror processes and never sends a second message POST when the first dies after persistence', async()=>{
  let t:Awaited<ReturnType<typeof fleet>>, settleAccepted!:()=>void;
  const accepted=new Promise<void>(resolve=>{settleAccepted=resolve;});
  let holdFirst=true;
  const unexpected: { method: string | undefined; path: string | undefined; error: string }[] = [];
  const sql = db.database.pool;
  await sql.query('CREATE TABLE fixture_mirror_receipts (original uuid PRIMARY KEY, receipt jsonb NOT NULL)');
  const server=createServer(async(req,res)=>{
    try{
      const chunks:Buffer[]=[];
      for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const body=Buffer.concat(chunks).toString('utf8');
      const url=new URL(req.url!,'http://localhost');
      if(req.method==='POST' && url.pathname.includes('/receipts/')){
        const original=url.pathname.split('/').at(-1)!;
        t.receiptReads.push(original);
        const {rows}=await sql.query('SELECT receipt FROM fixture_mirror_receipts WHERE original=$1',[original]);
        const receipt=rows[0]?.receipt;
        const proof=JSON.parse(body);
        if(!receipt || receipt.request_hash!==proof.request_hash) {res.writeHead(404);res.end();return;}
        res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(receipt));return;
      }
      const result=await t.options.fetch!(url,{method:req.method,...(body?{body}:{})});
      if(url.pathname.endsWith('/live-ingress/v1/messages')){
        const receipt=await result.clone().json();
        await sql.query('INSERT INTO fixture_mirror_receipts VALUES ($1,$2)',[receipt.broker_message_id,receipt]);
        if(holdFirst){
          holdFirst=false;settleAccepted();return;
        }
      }
      res.writeHead(result.status,{'content-type':'application/json'});res.end(await result.text());
    }catch(error){
      unexpected.push({method:req.method,path:req.url,error:error instanceof Error?error.message:String(error)});
      res.writeHead(500);res.end();
    }
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();if(!address || typeof address==='string')throw Error('Loopback listener missing');
  const origin='http://127.0.0.1:'+address.port;
  const directory=await mkdtemp(join(tmpdir(),'individual-mirror-'));
  const children:ChildProcess[]=[],exits:Promise<unknown>[]=[],heartbeats:string[]=[];
  async function start(){
    const heart=join(directory,'heart-'+children.length);heartbeats.push(heart);
    const binary=fileURLToPath(new URL('../../dist/commands/messaging-worker.js',import.meta.url));
    const child=spawn(process.execPath,[binary,'--watch'],{stdio:'ignore',env:{
      ...(process.env.TEST_REALTIME_LOCAL==='1'||process.env.TEST_ONLINE_MIRROR_INDEXES==='1'?{PGPASSWORD:process.env.PGPASSWORD}:{}),
      DATABASE_URL:connectionStringForRole(db.database.connectionString,'jrc_app'),PUBLIC_ORIGIN:t.options.publicOrigin,
      CHATWOOT_BASE_URL:origin,INTEGRATION_ENCRYPTION_KEY:t.options.encryptionKey,
      MESSAGING_WORKER_MODE:'allowlist',MESSAGING_WORKER_ORGANIZATIONS:t.org,MESSAGING_WORKER_LANE:'individual-mirrors',
      MESSAGING_WORKER_MIRROR_TARGETS_JSON:JSON.stringify(t.targets),WORKER_HEARTBEAT_FILE:heart}});
    children.push(child);exits.push(once(child,'exit'));
    await vi.waitFor(async()=>expect(Number(await readFile(heart,'utf8'))).toBeGreaterThan(0),{interval:150,timeout:30_000});
    return child;
  }
  try{
    t=await fleet(2,origin);
    const first=await start();
    const original=await t.queue(1,true);
    await vi.waitFor(()=>expect(t.bodies).toHaveLength(1),{interval:100,timeout:20_000});
    await accepted;
    expect((await sql.query('SELECT original FROM fixture_mirror_receipts')).rows).toEqual([{original}]);
    await start();
    expect(t.bodies.map(body=>body.broker_message_id)).toEqual([original]);
    expect((await sql.query("SELECT status FROM integration_jobs WHERE organization_id=$1 AND message_id=$2 AND status='RUNNING'",[t.org,original])).rows).toEqual([{status:'RUNNING'}]);
    first.kill('SIGKILL');await exits[0];
    await sql.query("UPDATE integration_jobs SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND message_id=$2 AND status='RUNNING'",[t.org,original]);
    const independent=await t.queue(0);
    await vi.waitFor(async()=>expect((await sql.query('SELECT remote_message_id FROM chatwoot_messages WHERE organization_id=$1 AND message_id=$2',[t.org,original])).rows).toEqual([{remote_message_id:'9001'}]),{interval:150,timeout:30_000});
    await vi.waitFor(async()=>expect((await sql.query('SELECT original FROM fixture_mirror_receipts WHERE original=$1',[independent])).rows).toEqual([{original:independent}]),{interval:150,timeout:30_000});
    await vi.waitFor(async()=>expect((await sql.query('SELECT status FROM integration_jobs WHERE organization_id=$1 AND message_id=$2',[t.org,original])).rows).toEqual([{status:'SUCCEEDED'}]),{interval:150,timeout:30_000});
    expect(t.bodies.filter(body=>body.broker_message_id===original)).toHaveLength(1);
    expect((await sql.query('SELECT original FROM fixture_mirror_receipts WHERE original=$1',[original])).rows).toEqual([{original}]);
    expect(t.receiptReads).toEqual([original]);
    const { upstream_message_id: providerId } = (await sql.query('SELECT upstream_message_id FROM messaging_messages WHERE organization_id=$1 AND id=$2',[t.org,original])).rows[0];
    expect(t.statusUpdates).toEqual([{
      path: `/api/v1/accounts/7/conversations/${1000 + t.targets[1]!.inboxId}/messages/9001`,
      body: { status: 'sent', broker_delivery: { version: 1, canonical_message_id: original, provider_message_id: providerId, state: 'SENT' } },
    }]);
    expect(unexpected).toEqual([]);
    for(const table of ['messaging_outbox','qr_dispatch_attempts','messaging_bot_jobs'])
      expect((await sql.query('SELECT count(*)::int AS n FROM '+table+' WHERE organization_id=$1',[t.org])).rows[0].n).toBe(0);
    console.info('INDIVIDUAL_MIRROR_AFTER_KILL',{processes:2,persistedForInterrupted:1,messagePostsForInterrupted:1,independentCompleted:1,receiptLookups:t.receiptReads.length,statusPatches:t.statusUpdates.length,physicalDispatches:0});
  }finally{
    for(const child of children)if(child.exitCode===null && child.signalCode===null)child.kill('SIGKILL');
    await Promise.allSettled(exits);server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
    for(const heart of heartbeats)await unlink(heart).catch(()=>undefined);await rmdir(directory);
  }
},125_000);

it('checks the expensive job proofs once under the connection lock on a pinned wake',async()=>{
 const t=await fleet(2);
 const live=await t.queue(0);
 const statements:string[]=[];
 const worker=createChatwootWorker({...t.options,transact:(org,work)=>db.transact(org,async tx=>{
   const observed=new Proxy(tx,{get(target,key){
     if(key!=='query')return Reflect.get(target,key);
     return (...args:unknown[])=>{
       if(typeof args[0]==='string')statements.push(args[0]);
       return Reflect.apply(target.query,target,args);
     };
   }});
   return work(observed);
 })});
 await worker.runOnce(t.org,false,t.targets[0]!.integrationId);
 expect(t.bodies.map(b=>b.broker_message_id)).toEqual([live]);
 const locks=statements.filter(q=>q.includes('FOR NO KEY UPDATE OF c SKIP LOCKED'));
 expect(locks).toHaveLength(1);
 expect(locks[0]).not.toContain('reviewedStatusLeader');
 const claims=statements.filter(q=>q.includes('reviewedStatusLeader')&&q.includes('FOR UPDATE OF j'));
 expect(claims).toHaveLength(1);
 // The human exception must not rescan all inbox mappings for every pending contact.
 const guardedStatus=/CASE WHEN EXISTS\(\s*SELECT 1 FROM messaging_messages candidate[\s\S]*?candidate\.id=j\.message_id[\s\S]*?candidate\.source='OPERATOR'[\s\S]*?THEN EXISTS\(\s*SELECT 1 FROM messaging_messages status_message/;
 expect(claims[0]).toMatch(guardedStatus);
 expect(claims[0]).toContain("human_observation.id=CASE WHEN pg_input_is_valid(j.payload->>'attendanceObservationId','uuid')");
 expect(claims[0]).toContain("human_map.remote_conversation_id=CASE WHEN pg_input_is_valid(j.payload->>'conversationId','bigint')");
 expect(claims[0]).toContain("human_map.remote_conversation_id::text=j.payload->>'conversationId'");
 expect(claims[0]).toContain("human_observation.id::text=j.payload->>'attendanceObservationId'");
 statements.length=0;
 const lane=worker.individualMirrorLane(t.targets);
 expect(await lane()).toBe(0);
 expect(statements.filter(q=>q.includes('FOR NO KEY UPDATE OF pc'))).toEqual([]);
 const second=await t.queue(1);
 expect(await lane()).toBe(1);
 expect(t.bodies.map(b=>b.broker_message_id)).toEqual([live,second]);
 expect(statements.some(q=>q.includes('FOR UPDATE OF j')&&guardedStatus.test(q))).toBe(true);
 expect(statements.filter(q=>q.includes('FOR NO KEY UPDATE OF c SKIP LOCKED')&&q.includes('reviewedStatusLeader'))).toEqual([]);
},60000);

it('does not claim import history, other inboxes or a duplicate on an interactive wake',async()=>{
 const t=await fleet(2), sql=db.database.pool;
 const old=await t.queue(0),other=await t.queue(1),live=await t.queue(0);
 await sql.query("update integration_jobs set status='HISTORY_PENDING',payload=jsonb_build_object('historical',true),created_at=now()-interval '1 day' where message_id=$1",[old]);
 const worker=createChatwootWorker(t.options);
 const pinned=t.targets[0]!.integrationId;
 await worker.runOnce(t.org,true,pinned);
 await worker.runOnce(t.org,true,pinned);
 expect(t.bodies.map(b=>b.broker_message_id)).toEqual([live]);
 expect((await sql.query("select count(*)::int as n from integration_jobs where message_id=any($1::uuid[]) and attempts=0",[[old,other]])).rows[0].n).toBe(2);
},60000);

it('emits one post-commit hint for live work without customer data and rolls back cleanly',async()=>{
 const t=await fleet(2),sql=db.database.pool;
 await sql.query("update organizations set name='BRANEF' where id=$1",[t.org]);
 await sql.query('update chatwoot_connections set inbox_id=13 where id=$1',[t.targets[0]!.integrationId]);
 const listener=await sql.connect();
 const events:string[]=[];
 const file=(name:string)=>readFile(new URL('../../../../scripts/realtime/'+name+'.sql',import.meta.url),'utf8');
 try {
  await listener.query(await file('install'));
  await listener.query('LISTEN broker_branef_rt1');
  listener.on('notification',n=>events.push(n.payload??''));
  await t.queue(1);
  const id=await t.queue(0);
  await vi.waitFor(()=>expect(events).toEqual(['mirror']));
  await listener.query('BEGIN');
  await listener.query('insert into messaging_outbox(organization_id,message_id) values($1,$2)',[t.org,id]);
  await listener.query('ROLLBACK');
  expect(events).toEqual(['mirror']);
  await listener.query('insert into messaging_outbox(organization_id,message_id) values($1,$2)',[t.org,id]);
  await vi.waitFor(()=>expect(events).toEqual(['mirror','delivery']));
  await listener.query('UNLISTEN *');
  await listener.query(await file('remove'));
 }finally{listener.release(true);}
},60000);
