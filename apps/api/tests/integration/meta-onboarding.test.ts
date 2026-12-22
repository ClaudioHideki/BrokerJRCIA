import {createMetaFlowStore} from '../../src/modules/messaging/meta-flow-store.js';
import {createChannelFacade} from '../../src/modules/channels/facade.js';
import {Pool} from 'pg';
import {beforeAll,afterAll,it,expect,vi} from 'vitest';
import {runMigrations} from '../../src/db/migrate.js';
import {withOrganizationTransaction} from '../../src/db/tenant-transaction.js';
import {createMetaOnboardingService} from '../../src/modules/meta-onboarding/service.js';
import {createOrganization,runInAdminTransaction} from '../../src/modules/organizations/repository.js';
import {createUser} from '../../src/modules/users/repository.js';
import {createOwnerMembership} from '../../src/modules/memberships/repository.js';
import {createIsolatedPostgresDatabase,requireTestDatabaseAdminUrl,type IsolatedPostgresDatabase} from './helpers/postgres.js';
import {connectionStringForRole} from './helpers/task7.js';
import {withGlobalRoleLock} from './helpers/global-role-lock.js';
import {probeRequiredRuntimeSchema} from '../../src/db/runtime-schema.js';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createLifecycleService,withLifecyclePlatformTransaction,withLifecycleWorkerTransaction} from '../../src/modules/lifecycle/service.js';
let db:IsolatedPostgresDatabase;let pool:Pool;let a:string;let b:string;let user:string;
const graph={authorize:vi.fn(async()=>({accessToken:'private-test-token',expiresAt:null})),subscribe:vi.fn(async()=>{}),checkReadiness:vi.fn(async():Promise<string[]>=>[]),register:vi.fn(async()=>{})};
let service:ReturnType<typeof createMetaOnboardingService>;
beforeAll(async()=>{
 const url=requireTestDatabaseAdminUrl();db=await createIsolatedPostgresDatabase(url);
 await withGlobalRoleLock(url,async()=>runMigrations(db.connectionString));
 await runInAdminTransaction(db.pool,async tx=>{
  a=(await createOrganization(tx,{name:'Meta A',slug:'meta-a'})).id;b=(await createOrganization(tx,{name:'Meta B',slug:'meta-b'})).id;
  user=(await createUser(tx,{email:'meta@example.test',passwordHash:'test'})).id;
  await createOwnerMembership(tx,{organizationId:a,userId:user});await createOwnerMembership(tx,{organizationId:b,userId:user});
 });
 pool=new Pool({connectionString:connectionStringForRole(db.connectionString,'jrc_app')});
 service=createMetaOnboardingService({transact:(org,operation)=>withOrganizationTransaction(pool,org,operation),graph,
  environment:{META_APP_ID:'123',META_APP_SECRET:'secret',META_SIGNUP_CONFIG_ID:'456',META_GRAPH_VERSION:'v25.0',META_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')}});
});
afterAll(async()=>{await pool?.end();await db?.dispose();});
it('isolates authorization, consumes state once, encrypts tokens and revokes access durably',async()=>{
 const start=await service.start(a,user);const input={state:start.state,code:'code',wabaId:'12345',phoneNumberId:'67890'};
 await expect(service.complete(b,user,input)).rejects.toMatchObject({status:409});
 expect(graph.authorize).not.toHaveBeenCalled();
 const connection=await service.complete(a,user,input);
 await expect(service.complete(a,user,input)).rejects.toMatchObject({status:409});
 expect((await service.list(b)).connections).toHaveLength(0);
 expect(connection.status).toBe('PENDING');
 const channels=createChannelFacade({
  instances:vi.fn() as never,meta:service,
  transact:(org,operation)=>withOrganizationTransaction(pool,org,operation)
 });
 const [official]=(await service.list(a)).connections;
 expect(official!.id).not.toBe(official!.channelId);
 await expect(channels.get(a,official!.id)).resolves.toMatchObject({id:connection.id,provider:'META',messagingChannelId:connection.channelId});
 await expect(channels.getAutomation(a,official!.id)).resolves.toMatchObject({binding:null});
 await expect(channels.getAutomation(b,official!.id)).rejects.toMatchObject({status:404});
 await expect(channels.get(a,official!.channelId)).rejects.toMatchObject({status:404});
 const names=['Construtora','Agência','JRC Institucional'];
 expect(await service.createInboxes(a,names)).toEqual({created:3});
 expect(await service.createInboxes(a,['construtora'])).toEqual({created:0});
 expect(await service.inboxes(b)).toEqual([]);
 await service.createInboxes(b,['Construtora']);
 const [first,second]=await service.inboxes(a);
 expect(first!.connectionId).toBeNull();
 await expect(service.bindInbox(a,first!.id,connection.id)).rejects.toMatchObject({status:409});
 const encrypted=(await db.pool.query('SELECT encrypted_token FROM meta_connections')).rows[0].encrypted_token;
 expect(encrypted).not.toContain('private-test-token');
 expect((await service.refresh(a,connection.id)).status).toBe('READY');
 const previous=graph.register.mock.calls.length;
 await service.refresh(a,connection.id,'123456');
 expect(graph.register).toHaveBeenCalledTimes(previous);
 graph.checkReadiness.mockResolvedValueOnce(['PHONE_REGISTRATION_REQUIRED']);
 await service.refresh(a,connection.id,'123456');
 expect(graph.register).toHaveBeenCalledTimes(previous+1);
 await expect(service.bindInbox(b,(await service.inboxes(b))[0]!.id,connection.id)).rejects.toMatchObject({status:409});
 await expect(service.bindInbox(a,(await service.inboxes(b))[0]!.id,connection.id)).rejects.toMatchObject({status:409});
 await service.bindInbox(a,first!.id,connection.id);
 await service.bindInbox(a,first!.id,connection.id);
 await expect(service.bindInbox(a,second!.id,connection.id)).rejects.toMatchObject({status:409});
 expect((await channels.get(a,connection.id)).identity.displayName).toBe(first!.name);
 expect((await service.inboxes(a))[0]!.connectionId).toBe(connection.id);
 await expect(service.revoke(b,connection.id)).rejects.toMatchObject({status:404});
 expect((await service.revoke(a,connection.id)).status).toBe('REVOKED');
 expect((await db.pool.query('SELECT encrypted_token FROM meta_connections')).rows[0].encrypted_token).toBeNull();
 await expect(service.refresh(a,connection.id)).rejects.toMatchObject({status:404});
});
it('rejects expired and other-user state; concurrent completions consume only once',async()=>{
 const start=await service.start(a,user);
 await db.pool.query('UPDATE meta_signup_states SET expires_at=now()-interval \'1 second\'');
 await expect(service.complete(a,user,{state:start.state,code:'x',wabaId:'12345',phoneNumberId:'99999'})).rejects.toMatchObject({status:409});
 const second=await service.start(a,user);const input={state:second.state,code:'x',wabaId:'12345',phoneNumberId:'99999'};
 await expect(service.complete(a,'00000000-0000-4000-8000-000000000001',input)).rejects.toMatchObject({status:409});
 const outcomes=await Promise.allSettled([service.complete(a,user,input),service.complete(a,user,input)]);
 expect(outcomes.filter(result=>result.status==='fulfilled'),JSON.stringify(outcomes)).toHaveLength(1);
});

it('keeps a WABA with its original tenant after revocation, before remote subscription', async()=>{
 const start=await service.start(b,user);
 const subscriptions=graph.subscribe.mock.calls.length;
 await expect(service.complete(b,user,{state:start.state,code:'code',wabaId:'12345',phoneNumberId:'77777'})).rejects.toMatchObject({status:409});
 expect(graph.subscribe).toHaveBeenCalledTimes(subscriptions);
});

it('allows only one tenant to claim a new WABA concurrently, while allowing multiple numbers for the winner',async()=>{
 const sa=await service.start(a,user);const sb=await service.start(b,user);
 const results=await Promise.allSettled([
  service.complete(a,user,{state:sa.state,code:'a',wabaId:'22222',phoneNumberId:'22223'}),
  service.complete(b,user,{state:sb.state,code:'b',wabaId:'22222',phoneNumberId:'22224'}),
 ]);
 expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);
 const winner=results[0]!.status==='fulfilled'?a:b;
 const loser=winner===a?b:a;
 const next=await service.start(winner,user);
 await expect(service.complete(winner,user,{state:next.state,code:'next',wabaId:'22222',phoneNumberId:'22225'})).resolves.toMatchObject({status:'PENDING'});
 await withOrganizationTransaction(pool,loser,async tx=>{
  expect((await tx.query('SELECT * FROM meta_waba_ownership WHERE waba_id=$1',['22222'])).rows).toHaveLength(0);
  expect((await tx.query('SELECT claim_meta_waba($1) AS claimed',['22222'])).rows[0].claimed).toBe(false);
 });
});

it('records management signals once, isolates them and keeps readiness blocked if Graph fails',async()=>{
 const connection=(await service.list(a)).connections.find(c=>c.status!=='REVOKED')!;
 await service.refresh(a,connection.id);
 const checks=graph.checkReadiness.mock.calls.length;
 await service.managementUpdated(a,connection.id,'message_template_status_update','a'.repeat(64));
 expect(graph.checkReadiness).toHaveBeenCalledTimes(checks);
 expect(await service.managementUpdated(a,connection.id,'phone_number_quality_update','b'.repeat(64))).toBe(true);
 expect(await service.managementUpdated(a,connection.id,'phone_number_quality_update','b'.repeat(64))).toBe(false);
 graph.checkReadiness.mockRejectedValueOnce(new Error('provider unavailable'));
 await expect(service.refresh(a,connection.id)).rejects.toThrow('provider unavailable');
 expect(graph.checkReadiness).toHaveBeenCalledTimes(checks+1);
 const updated=(await service.list(a)).connections.find(c=>c.id===connection.id)!;
 expect(updated).toMatchObject({status:'PENDING',pending:['META_AUTHORIZATION_RECHECK_REQUIRED']});
 expect(updated.managementEvents.map(e=>e.field).sort()).toEqual(['message_template_status_update','phone_number_quality_update']);
 await withOrganizationTransaction(pool,b,async tx=>{
  expect((await tx.query('SELECT * FROM meta_management_events')).rows).toHaveLength(0);
 });
 await service.managementUpdated(b,connection.id,'account_update','c'.repeat(64));
 expect((await db.pool.query('SELECT count(*)::integer AS count FROM meta_management_events')).rows[0].count).toBe(2);
 expect(await withOrganizationTransaction(pool,a,tx=>probeRequiredRuntimeSchema(sql=>tx.query(sql)))).toBe(true);
 await service.refresh(a,connection.id);
 expect((await service.list(a)).connections.find(c=>c.id===connection.id)!.status).toBe('READY');
});

it('the migration aborts on ambiguous existing WABA ownership without choosing a tenant',async()=>{
 const start=await service.start(b,user);
 await service.complete(b,user,{state:start.state,code:'fixture',wabaId:'33333',phoneNumberId:'33334'});
 const client=await db.pool.connect();
 try {
  await client.query('BEGIN');
  await client.query('ALTER TABLE meta_connections DROP CONSTRAINT meta_waba_owner_fk');
  await client.query('DROP TRIGGER meta_waba_owner_guard ON meta_connections');
  await client.query("UPDATE meta_connections SET waba_id='12345' WHERE waba_id='33333'");
  await client.query('SET LOCAL ROLE jrc_migrator');
  await expect(client.query(await readFile('apps/api/drizzle/migrations/0069_meta_waba_ownership.sql','utf8'))).rejects.toThrow('META_WABA_OWNERSHIP_CONFLICT');
 } finally {await client.query('ROLLBACK');client.release();}
});

it('does not let an older readiness request overwrite a newer management notification',async()=>{
 const connection=(await service.list(a)).connections.find(c=>c.status!=='REVOKED')!;
 let finish!:(value:string[])=>void;let started!:()=>void;
 const observed=new Promise<void>(resolve=>{started=resolve;});
 graph.checkReadiness.mockImplementationOnce(()=>{started();return new Promise<string[]>(resolve=>{finish=resolve;});});
 const old=service.refresh(a,connection.id);
 const rejected=expect(old).rejects.toMatchObject({status:409});
 await observed;
 await service.managementUpdated(a,connection.id,'business_capability_update','d'.repeat(64));
 finish([]);
 await rejected;
 expect((await service.list(a)).connections.find(c=>c.id===connection.id)!.status).toBe('PENDING');
});

it('does not revoke a fresh authorization when an old token returns an OAuth error',async()=>{
 const connection=(await service.list(a)).connections.find(c=>c.status!=='REVOKED')!;
 let fail!:(error:Error)=>void;let started!:()=>void;
 const observed=new Promise<void>(resolve=>{started=resolve;});
 graph.checkReadiness.mockImplementationOnce(()=>{started();return new Promise<string[]>((_resolve,reject)=>{fail=reject;});});
 const old=service.refresh(a,connection.id);
 const rejected=expect(old).rejects.toMatchObject({status:409});
 await observed;
 const start=await service.start(a,user);
 await service.complete(a,user,{state:start.state,code:'new-authorization',wabaId:connection.wabaId,phoneNumberId:connection.phoneNumberId});
 fail(new Error('META_TOKEN_REVOKED'));
 await rejected;
 expect((await service.list(a)).connections.find(c=>c.id===connection.id)!.status).toBe('PENDING');
});

it('deletes event metadata with its connection but retains ownership and denies tenant transfer',async()=>{
 const connection=(await service.list(a)).connections.find(c=>c.status!=='REVOKED')!;
 await service.managementUpdated(a,connection.id,'message_template_quality_update','e'.repeat(64));
 await db.pool.query('DELETE FROM meta_connections WHERE id=$1',[connection.id]);
 expect((await db.pool.query('SELECT * FROM meta_management_events WHERE connection_id=$1',[connection.id])).rows).toHaveLength(0);
 await withOrganizationTransaction(pool,b,async tx=>{
  expect((await tx.query('SELECT claim_meta_waba($1) AS claimed',[connection.wabaId])).rows[0].claimed).toBe(false);
 });
 await expect(withOrganizationTransaction(pool,b,tx=>tx.query('UPDATE meta_waba_ownership SET organization_id=$1',[b]))).rejects.toMatchObject({code:'42501'});
});

it('keeps two companies separate for one sender, rolls back failed resume and consumes one concurrent reply',async()=>{
 // Use dedicated tenants so the Flow scenario cannot consume the quotas of the WABA and cleanup fixtures.
 const [a,b]=await runInAdminTransaction(db.pool,async tx=>{
   const left=await createOrganization(tx,{name:'Flow Left',slug:'flow-left'});
   const right=await createOrganization(tx,{name:'Flow Right',slug:'flow-right'});
   for(const org of [left,right])await createOwnerMembership(tx,{organizationId:org.id,userId:user});
   return [left.id,right.id] as const;
 });
 const events:unknown[]=[]
 let fail=true
 const secret=Buffer.alloc(32,8)
 const store=createMetaFlowStore(secret,async(organizationId,wabaId,flowId)=>({organizationId,wabaId,flowId,status:'PUBLISHED',screens:['START']}),async(_,org,channel,event)=>{
   if(fail)throw Error('resume failed')
   events.push({org,channel,event})
 })
 const sender='5511999999999'
 async function prepare(org:string,phone:string){
   const start=await service.start(org,user)
   const conn=await service.complete(org,user,{state:start.state,code:'fixture',wabaId:phone,phoneNumberId:phone})
   await service.refresh(org,conn.id)
   await service.createInboxes(org,['Ensaio'])
   const inboxId=(await service.inboxes(org)).find(box=>box.name==='Ensaio')!.id
   await service.bindInbox(org,inboxId,conn.id)
   const config={flowVersion:1,connectionId:conn.id,flowId:'77',screen:'START',body:'Teste',cta:'Abrir'}
   const input={organizationId:org,inboxId,sender,nodeId:'form',config}
   const run=()=>withOrganizationTransaction(pool,org,tx=>store.prepare(tx,input))
   await expect(withOrganizationTransaction(pool,org,tx=>store.prepare(tx,{...input,config:{...config,screen:'OTHER'}}))).rejects.toThrow('FLOW_ASSET_UNAVAILABLE')
   const draft=await run()
   expect(draft.phoneNumberId).toBe(phone)
   await expect(run()).rejects.toThrow('FLOW_ALREADY_WAITING')
   const reply={type:'nfm_reply',nfm_reply:{name:'flow',response_json:JSON.stringify({resposta:'ok',extra:'ignore',flow_token:draft.payload.interactive.action.parameters.flow_token})}}
   return {reply,receive:(payload:unknown)=>withOrganizationTransaction(pool,org,tx=>store.receive(tx,{organizationId:org,channelId:conn.channelId,sender},'same-id',payload))}
 }
 const x=await prepare(a,'890001'),y=await prepare(b,'890002')
 await y.receive(x.reply)
 await expect(x.receive(x.reply)).rejects.toThrow('resume failed')
 fail=false
 await Promise.all([x.receive(x.reply),x.receive(x.reply),y.receive(y.reply)])
 expect(events).toHaveLength(2)
 for(const org of [a,b])expect(events).toContainEqual(expect.objectContaining({org,event:expect.objectContaining({fields:{resposta:'ok'}})}))
 expect(JSON.stringify(events)).not.toContain('flow_token')
})
it('purges Meta through the real lifecycle, retaining ownership after channel removal and preserving another tenant',async()=>{
 const actor=randomUUID();
 await db.pool.query("INSERT INTO platform_users(id,email,password_hash,role,mfa_seed) VALUES($1,'meta-lifecycle@example.test','no-login','SUPER_ADMIN','no-login')",[actor]);
 const platform=new Pool({connectionString:connectionStringForRole(db.connectionString,'jrc_platform')});
 const worker=new Pool({connectionString:connectionStringForRole(db.connectionString,'jrc_lifecycle')});
 const deprovision=vi.fn(async()=>{});
 const lifecycle=createLifecycleService({transact:work=>withLifecyclePlatformTransaction(platform,work),deprovision});
 const processor=createLifecycleService({transact:work=>withLifecycleWorkerTransaction(worker,work),deprovision});
 const connect=async(org:string,wabaId:string,phoneNumberId:string)=>{
  const start=await service.start(org,user);
  const connection=await service.complete(org,user,{state:start.state,code:'fixture',wabaId,phoneNumberId});
  await service.managementUpdated(org,connection.id,'message_template_status_update','f'.repeat(64));
  return connection;
 };
 try {
  const target=await connect(a,'44444','44445');
  const other=await connect(b,'55555','55556');
  await service.createInboxes(a,['Canal temporário']);
  const box=(await service.inboxes(a)).find(row=>row.name==='Canal temporário')!;
  await service.refresh(a,target.id);
  await service.bindInbox(a,box.id,target.id);
  const preview=await lifecycle.previewChannel(a,target.id);
  const removal=await lifecycle.requestChannel(a,target.id,preview.resourceName,'Authorized synthetic cleanup','TENANT',user);
  await processor.processOne();
  expect(await lifecycle.status(a,target.id,removal.operationId)).toMatchObject({status:'COMPLETED'});
  expect((await service.inboxes(a)).find(row=>row.id===box.id)?.connectionId).toBeNull();
  expect((await db.pool.query('SELECT * FROM meta_management_events WHERE connection_id=$1',[target.id])).rows).toHaveLength(0);
  expect((await db.pool.query("SELECT organization_id FROM meta_waba_ownership WHERE waba_id='44444'")).rows[0].organization_id).toBe(a);
  await connect(a,'44444','44446');
  const deletion=await lifecycle.requestOrganization(a,'Meta A','Authorized synthetic cleanup',actor);
  await processor.processOne();
  expect(await lifecycle.status(a,a,deletion.operationId)).toMatchObject({status:'COMPLETED'});
  expect((await db.pool.query('SELECT * FROM meta_waba_ownership WHERE organization_id=$1',[a])).rows).toHaveLength(0);
  expect((await db.pool.query('SELECT * FROM meta_management_events WHERE organization_id=$1',[a])).rows).toHaveLength(0);
  expect((await db.pool.query('SELECT * FROM meta_management_events WHERE connection_id=$1',[other.id])).rows).toHaveLength(1);
  expect((await db.pool.query("SELECT organization_id FROM meta_waba_ownership WHERE waba_id='55555'")).rows[0].organization_id).toBe(b);
  expect(deprovision).not.toHaveBeenCalled();
 } finally {await platform.end();await worker.end();}
});
