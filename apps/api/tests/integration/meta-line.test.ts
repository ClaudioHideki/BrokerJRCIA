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
import {randomUUID} from 'node:crypto';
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

import {createMetaLineService} from '../../src/modules/meta-onboarding/line-service.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import type {ChatwootControlAuth,ChatwootControlPrincipal} from '../../src/modules/integrations/chatwoot-control-auth.js';
it('shares just one authorized line, blocks prior history and duplicate output and keeps WABA ownership',async()=>{
 const {state}=await service.start(a,user);
 const c=await service.complete(a,user,{state,code:'fixture',phoneNumberId:'54321',wabaId:'12345'});
 await service.refresh(a,c.id);
 const repo=createPostgresMessagingRepository();
 const conversation=await withOrganizationTransaction(pool,a,async tx=>{
  const contact=await repo.upsertContact(tx,{id:randomUUID(),organizationId:a,externalId:'15550000001',displayName:null,consentStatus:'UNKNOWN',consentUpdatedAt:null});
  const conv=await repo.getOrCreateConversation(tx,{id:randomUUID(),organizationId:a,channelId:c.channelId,contactId:contact.id});
  for(const historical of [true,false])await repo.recordIncoming(tx,{id:randomUUID(),organizationId:a,channelId:c.channelId,conversationId:conv.id,
    webhookEventKey:randomUUID(),upstreamMessageId:randomUUID(),historical,scheduleBot:false,content:{type:'TEXT',text:'Lab'}});
  return conv;
 });
 const key=randomUUID(),origin='https://test.example.com';
 const principal:ChatwootControlPrincipal={organizationId:b,accountId:3,destinationRevision:1,chatwootOrigin:origin,externalActorId:'5',
  authentication:{kind:'API_KEY',apiKeyId:key,organizationId:b,actorId:null,scopes:['chatwoot:manage','chatwoot:read']}};
 const grant={owner:a,host:b,business:b,channel:c.channelId,key,origin,account:3,inbox:5,revision:1,waba:'12345',phone:'54321',
  since:new Date(Date.now()-60000).toISOString(),until:new Date(Date.now()+60000).toISOString(),mode:'RELAY',templates:['notice:pt_BR']};
 const env:NodeJS.ProcessEnv={JRC_META_LINE_GRANTS:JSON.stringify([grant])};
 const run=createMetaLineService({env,auth:{revalidate:vi.fn(async()=>principal)} as unknown as ChatwootControlAuth,transact:(o,fn)=>withOrganizationTransaction(pool,o,fn)});
 const read={action:'incoming' as const,after:'0'};
 await expect(run(principal,6,read)).rejects.toMatchObject({status:403});
 await expect(run(principal,5,read)).resolves.toMatchObject({items:[{text:'Lab',conversation:conversation.id}]});
 const reply={action:'reply' as const,conversation:conversation.id,message:42,text:'answer'};
 await expect(run(principal,5,{...reply,conversation:randomUUID()})).rejects.toMatchObject({status:403});
 const one=await run(principal,5,reply);
 expect(await run(principal,5,reply)).toEqual(one);
 await expect(run(principal,5,{...reply,text:'different'})).rejects.toMatchObject({status:409});
 expect((await db.pool.query('SELECT count(*)::int AS n FROM messaging_outbox')).rows[0].n).toBe(1);
 const cmd={action:'template' as const,conversation:conversation.id,campaign:1,delivery:8,name:'notice',language:'pt_BR',variables:['OK']};
 await expect(run(principal,5,cmd)).rejects.toMatchObject({code:'CONTACT_CONSENT_REQUIRED'});
 await db.pool.query("update messaging_contacts set consent_status='OPTED_IN',consent_updated_at=now() where organization_id=$1",[a]);
 await expect(run(principal,5,{...cmd,name:'arbitrary'})).rejects.toMatchObject({status:403});
 const accepted=await run(principal,5,cmd);
 expect(await run(principal,5,cmd)).toEqual(accepted);
 if(!('id' in accepted))throw Error();
 expect(await run(principal,5,{action:'receipt',id:accepted.id})).toMatchObject({state:'ACCEPTED'});
 expect((await db.pool.query('select organization_id from meta_waba_ownership')).rows).toEqual([{organization_id:a}]);
 const {lineDispatchAllowed,deliveryKey}=await import('../../src/modules/meta-onboarding/line-policy.js');
 const {readLineGrants}=await import('../../src/modules/meta-onboarding/line-policy.js');
 const line=readLineGrants(env.JRC_META_LINE_GRANTS)[0]!;
 const canSend=()=>withOrganizationTransaction(pool,a,tx=>lineDispatchAllowed(tx,a,c.channelId,conversation.id,
   deliveryKey(line,cmd),{type:'TEMPLATE',name:cmd.name,language:cmd.language},env));
 expect(await canSend()).toBe(true);
 const saved=env.JRC_META_LINE_GRANTS;
 delete env.JRC_META_LINE_GRANTS;
 expect(await canSend()).toBe(false);
 env.JRC_META_LINE_GRANTS=saved;
 await db.pool.query("update messaging_messages set upstream_message_id='wamid.demo' where id=$1",[accepted.id]);
 await db.pool.query("insert into messaging_inbox_events(organization_id,channel_id,event_key) values($1,$2,'block:131049:wamid.demo')",[a,c.channelId]);
 expect(await canSend()).toBe(false);
 await expect(run(principal,5,{...cmd,delivery:9})).rejects.toMatchObject({code:'META_MARKETING_HOLD'});
 env.META_OBSERVER_GUARD=[a,c.channelId,randomUUID(),5,1,'12345','54321'].join('/');
 await expect(run(principal,5,{...reply,message:43})).rejects.toMatchObject({status:409});
 await expect(run(principal,5,read)).rejects.toMatchObject({status:409});
 expect((await db.pool.query('select count(*)::int as n from messaging_outbox')).rows[0].n).toBe(2);
});
