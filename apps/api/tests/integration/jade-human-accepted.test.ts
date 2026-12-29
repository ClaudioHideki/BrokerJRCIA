import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import Fastify from 'fastify';
import {serializerCompiler,validatorCompiler} from 'fastify-type-provider-zod';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {registerIntegrationRoutes} from '../../src/http/routes/integrations.js';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createChatwootService} from '../../src/modules/integrations/chatwoot-service.js';
import {createIntegrationSecrets} from '../../src/modules/integrations/secrets.js';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';
import {readJadeReopen} from '../../src/modules/integrations/jade-human-accepted.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {dispatchClaim} from '../../src/modules/messaging/dispatcher.js';

let h:Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async()=>{h=await attendanceDatabase()},240000);
afterAll(async()=>{vi.restoreAllMocks();await h?.dispose()});

it('aceite assinado só gera um modelo após 24h, mesmo com concorrência e reatribuição',async()=>{
  const baseUrl='https://jrc.example.test';
  const t=await seedAttendanceTenant(h.database,true,baseUrl);
  const {org,channel,conversation,integration,automation}=t;
  const p=h.database.pool,encrypted=randomBytes(32).toString('base64'),vault=createIntegrationSecrets(encrypted);
  const secret=randomBytes(32).toString('hex');
  const binding=randomUUID(),execution=randomUUID(),session=randomUUID(),observation=randomUUID(),outbox=randomUUID();
  await p.query("UPDATE chatwoot_accounts SET encrypted_token=$2 WHERE organization_id=$1",[org,vault.encrypt(org+':chatwoot-account',randomUUID())]);
  await p.query("UPDATE chatwoot_connections SET encrypted_webhook_secret=$2 WHERE organization_id=$1",[org,vault.encrypt(org+':chatwoot-webhook:'+integration,secret)]);
  await p.query("UPDATE messaging_channels SET bot_public_id=$2,bot_origin_reference='jrc-automation-v2',credential_reference='test_credential' WHERE id=$1",[channel,automation]);
  await p.query("UPDATE messaging_contacts SET consent_status='OPTED_IN' WHERE organization_id=$1",[org]);
  await p.query("UPDATE messaging_conversations SET mode='HUMAN' WHERE id=$1",[conversation]);
  await p.query("INSERT INTO automation_bindings(organization_id,id,automation_id,version,channel_id) VALUES($1,$2,$3,1,$4)",[org,binding,automation,channel]);
  await p.query(`INSERT INTO attendance_owners(organization_id,channel_id,integration_id,executor,revision,automation_id,version)
    VALUES($1,$2,$3,'BROKER',1,$4,1)`,[org,channel,integration,automation]);
  await p.query(`INSERT INTO automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status)
    VALUES($1,$2,$3,1,$4,$5,$6,'synthetic',$7,'HANDOFF')`,[org,execution,automation,binding,channel,conversation,randomUUID()]);
  await p.query(`INSERT INTO automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,payload,status)
    VALUES($1,$2,$3,'handoff',1,'HANDOFF','{}','SENT')`,[org,outbox,execution]);
  await p.query(`INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
    VALUES($1,$2,$3,41,'synthetic',51)`,[org,integration,conversation]);
  await p.query(`INSERT INTO attendance_sessions(organization_id,id,channel_id,conversation_id,integration_id,destination_revision,
    account_id,inbox_id,cycle,execution_id,automation_id,version,state,owner_revision,remote_conversation_id)
    VALUES($1,$2,$3,$4,$5,1,7,9,1,$6,$7,1,'HUMAN_ACTIVE',1,51)`,[org,session,channel,conversation,integration,execution,automation]);
  await p.query(`INSERT INTO attendance_handoff_operations(organization_id,outbox_id,execution_id,channel_id,conversation_id,integration_id,lease_token,
    snapshot,phase,state,confirmed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'CONFIRMED','APPLIED','DISPATCH_READBACK')`,
    [org,outbox,execution,channel,conversation,integration,randomUUID(),JSON.stringify({scope:t.scope,sessionId:session,target:{teamId:4,agentId:null}})]);
  const observed=(id:number)=>JSON.stringify({kind:'CONVERSATION_CONTROL',status:'open',assignee:{kind:'HUMAN',id},teamId:4});
  await p.query(`INSERT INTO chatwoot_attendance_observations(organization_id,id,integration_id,channel_id,destination_revision,
    credential_revision,account_id,inbox_id,remote_conversation_id,conversation_id,cycle,event_key,event,disposition)
    VALUES($1,$2,$3,$4,1,1,7,9,51,$5,1,'self',$6,'APPLIED')`,[org,observation,integration,channel,conversation,observed(12)]);
  await p.query(`INSERT INTO chatwoot_attendance_controls(organization_id,channel_id,conversation_id,integration_id,destination_revision,
    account_id,inbox_id,remote_conversation_id,cycle,state,last_observation_id) VALUES($1,$2,$3,$4,1,7,9,51,1,'HUMAN',$5)`,
    [org,channel,conversation,integration,observation]);
  const incoming=await p.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state,created_at)
    VALUES($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"Synthetic"}','DELIVERED',now()) RETURNING id`,[org,channel,conversation]);
  const expire=()=>p.query("UPDATE messaging_messages SET created_at=now()-interval '25 hours' WHERE id=$1",[incoming.rows[0].id]);
  const template={id:'1',name:'test_reopen',language:'pt_BR',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:'Synthetic'}]};
  const profile={credentialId:randomUUID(),credentialRevision:1,url:'https://erp.example.test/synthetic'};
  const profiles=Object.fromEntries(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
    'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET'].map(k=>[k,profile]));
  const env={JADE_NATIVE_CONFIG_JSON:JSON.stringify({...t.scope,automationId:automation,version:1,publicOrigin:baseUrl,documentOrigin:baseUrl,
    profiles,teams:{team_support:4,team_sales:5,team_billing:6}}),JADE_IDENTITY_KEY:encrypted,
    JADE_REOPEN_TEMPLATE_JSON:JSON.stringify({templateId:'1',name:template.name,language:template.language,
      credentialReference:'test_credential',credentialRevision:1})};
  let remoteAgent=12,remoteContact=41,refresh=false;
  const dbScope=new AsyncLocalStorage<boolean>();
  const outside=()=>{if(dbScope.getStore())throw Error('network-under-db-lock')};
  const resolve=async()=>({findTemplateByName:async()=>{outside();return template}});
  const jadeReopen=readJadeReopen(env,resolve);
  expect(readJadeReopen({},resolve)).toBeUndefined();
  expect(readJadeReopen({...env,JADE_REOPEN_TEMPLATE_JSON:''},resolve)).toBeUndefined();
  expect(readJadeReopen({...env,JADE_REOPEN_TEMPLATE_JSON:'{}'},resolve)).toBeUndefined();
  expect(readJadeReopen(env)).toBeUndefined();
  expect(jadeReopen).toBeTruthy();
  const api=ChatwootClient.prototype;
  vi.spyOn(api,'verifyAccount').mockImplementation(async()=>{outside()});
  vi.spyOn(api,'attendanceInbox').mockResolvedValue({id:9,channel_type:'Channel::Api',name:'test'} as never);
  const members=[{id:12,name:'A'},{id:13,name:'B'}];
  for(const key of ['agents','inboxAgents','teamAgents'] as const)vi.spyOn(api,key).mockResolvedValue(members as never);
  vi.spyOn(api,'teams').mockResolvedValue([{id:4,name:'teste'}] as never);
  vi.spyOn(api,'labels').mockResolvedValue([]);
  vi.spyOn(api,'attributeDefinitions').mockResolvedValue([]);
  vi.spyOn(api,'inboxFlowBot').mockResolvedValue(null);
  vi.spyOn(api,'attendanceConversation').mockImplementation(async()=>{
    outside();
    if(refresh)await p.query('UPDATE messaging_messages SET created_at=now() WHERE id=$1',[incoming.rows[0].id]);
    return {id:51,account_id:7,inbox_id:9,status:'open',meta:{sender:{id:remoteContact},assignee:{id:remoteAgent,type:'user'},assignee_type:'User',team:{id:4}}};
  });
  const opts={baseUrl,publicOrigin:baseUrl,encryptionKey:encrypted,resolveIntegration:async()=>org,
    transact:((orgId:string,work:Parameters<typeof h.transact>[1])=>h.transact(orgId,async tx=>{
      return dbScope.run(true,()=>work(tx));
    })) as typeof h.transact};
  const service=createChatwootService({...opts,jadeReopen:jadeReopen!});
  const timestamp=String(Math.floor(Date.now()/1000));
  const base={event:'jrc_human_accepted',version:1,account:{id:7},inbox:{id:9},conversation:{id:51,inbox_id:9},
    team_id:4,agent_id:12,accepted_at:new Date().toISOString().replace('Z','000Z'),delivery_id:randomUUID()};
  const send=(event=base,signed=true,receiver=service)=>{
    const raw=Buffer.from(JSON.stringify(event));
    const signature='sha256='+createHmac('sha256',secret).update(timestamp+'.').update(raw).digest('hex');
    return receiver.ingest(integration,raw,timestamp,signed?signature:'invalid');
  };
  const queued=async()=>(await p.query(`SELECT m.content,m.requires_opt_in FROM messaging_messages m
    JOIN messaging_outbox o ON o.organization_id=m.organization_id AND o.message_id=m.id
    WHERE m.organization_id=$1 AND m.conversation_id=$2`,[org,conversation])).rows;
  await expect(send(base,false)).rejects.toMatchObject({code:'INVALID_WEBHOOK_SIGNATURE'});
  await send();
  expect(await queued()).toEqual([]);
  await expire();
  await send(base,true,createChatwootService(opts));
  await expect(send({...base,inbox:{id:10}})).rejects.toMatchObject({status:409});
  await expect(send({...base,team_id:5})).rejects.toMatchObject({status:409});
  await expect(send({...base,agent_id:13})).rejects.toMatchObject({status:409});
  await p.query("UPDATE chatwoot_attendance_controls SET state='PAUSED' WHERE organization_id=$1",[org]);
  await expect(send()).rejects.toMatchObject({status:409});
  await p.query("UPDATE chatwoot_attendance_controls SET state='HUMAN' WHERE organization_id=$1",[org]);
  await p.query("UPDATE attendance_sessions SET state='WAITING_HUMAN' WHERE organization_id=$1",[org]);
  await expect(send()).rejects.toMatchObject({status:409});
  await p.query("UPDATE attendance_sessions SET state='HUMAN_ACTIVE' WHERE organization_id=$1",[org]);
  remoteContact=42;
  await expect(send()).rejects.toMatchObject({status:409});
  remoteContact=41;
  remoteAgent=13;
  await expect(send()).rejects.toMatchObject({status:409});
  remoteAgent=12;
  template.status='PENDING';
  await expect(send()).rejects.toMatchObject({code:'JADE_REOPEN_TEMPLATE_NOT_APPROVED'});
  template.status='APPROVED';
  template.category='MARKETING';
  await expect(send()).rejects.toMatchObject({code:'JADE_REOPEN_TEMPLATE_NOT_APPROVED'});
  template.category='UTILITY';
  template.components[0]!.text='Synthetic {{1}}';
  await expect(send()).rejects.toMatchObject({code:'JADE_REOPEN_TEMPLATE_NOT_APPROVED'});
  template.components[0]!.text='Synthetic';
  await p.query("UPDATE messaging_contacts SET consent_status='OPTED_OUT' WHERE organization_id=$1",[org]);
  await send();
  await p.query("UPDATE messaging_contacts SET consent_status='OPTED_IN' WHERE organization_id=$1",[org]);
  refresh=true;
  await send();
  expect(await queued()).toEqual([]);
  refresh=false;
  await expire();
  const app=Fastify();
  try{
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    await registerIntegrationRoutes(app,{service,jwtSecret:randomBytes(32).toString('base64'),
      authenticateApiKey:async()=>null,resolveCurrentRole:async()=>null});
    const origin=await app.listen({host:'127.0.0.1',port:0});
    const webhook=async(event=base,sign=true)=>{
      const body=JSON.stringify(event);
      const signedAt=String(Math.floor(Date.now()/1000));
      const signature=createHmac('sha256',secret).update(signedAt+'.'+body).digest('hex');
      const response=await fetch(origin+'/v1/integrations/chatwoot/'+integration+'/events',{
        method:'POST',headers:{'Content-Type':'application/json','X-Chatwoot-Timestamp':signedAt,
          'X-Chatwoot-Delivery':event.delivery_id,'X-Chatwoot-Signature':sign?'sha256='+signature:'invalid'},body});
      return {status:response.status,body:await response.json()};
    };
    expect((await webhook(base,false)).status).toBe(401);
    expect((await webhook({...base,conversation:{id:51,inbox_id:10}})).status).toBe(409);
    expect((await webhook({...base,delivery_id:'invalid'})).status).toBe(400);
    const accepted={status:200,body:{status:'accepted'}};
    expect(await Promise.all([webhook(),webhook()])).toEqual([accepted,accepted]);
    remoteAgent=13;
    await p.query('UPDATE chatwoot_attendance_observations SET event=$2 WHERE id=$1',[observation,observed(13)]);
    expect(await webhook({...base,agent_id:13,delivery_id:randomUUID()})).toEqual(accepted);
  }finally{await app.close()}
  expect(await queued()).toEqual([{content:{type:'TEMPLATE',name:template.name,language:'pt_BR',variables:[]},requires_opt_in:true}]);

  // Exercise the worker's last check on the same queued template, without calling Meta.
  const repo=createPostgresMessagingRepository();
  await h.transact(org,async tx=>{
    await tx.query('SAVEPOINT before_claim');
    const claims=await repo.claimOutgoing(tx,{organizationId:org,workerId:randomUUID(),now:new Date(),leaseMs:120000,limit:2});
    expect(claims).toHaveLength(1);
    const {message,leaseToken}=claims[0]!;
    for(const replacement of [{id:'2'},{category:'MARKETING'},{components:[{type:'BODY',text:'Different content'}]},{}]){
      const sent=vi.fn(async()=>({status:'ACCEPTED' as const,upstreamMessageId:'synthetic'}));
      const complete=vi.fn(async()=>{});
      await dispatchClaim(claims[0]!,{
        resolveClient:async()=>({listTemplates:async()=>[{...template,...replacement}],sendText:sent,sendTemplate:sent}),
        validate:async()=>true,complete,
      });
      const changed=Object.keys(replacement).length>0;
      expect(sent).toHaveBeenCalledTimes(changed?0:1);
      expect(complete).toHaveBeenCalledWith(claims[0],changed
        ?{state:'FAILED',canonicalErrorCode:'META_TEMPLATE_NOT_APPROVED',retrySafe:false}
        :{state:'SENT',upstreamMessageId:'synthetic'});
    }
    const validate=()=>repo.validateClaim(tx,{organizationId:org,messageId:message.id,leaseToken});
    await tx.query('SAVEPOINT claimed');
    const expectRevoked=async()=>{
      expect(await validate()).toEqual({eligible:false,reason:'FLOW_REVOKED'});
      const result=await tx.query(`SELECT m.state,m.canonical_error_code,o.message_id FROM messaging_messages m
        LEFT JOIN messaging_outbox o ON o.organization_id=m.organization_id AND o.message_id=m.id
        WHERE m.organization_id=$1 AND m.id=$2`,[org,message.id]);
      expect(result.rows).toEqual([{state:'FAILED',canonical_error_code:'FLOW_REVOKED',message_id:null}]);
      await tx.query('ROLLBACK TO SAVEPOINT claimed');
    };
    await tx.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state,created_at)
      VALUES($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"Synthetic reply"}','DELIVERED',now())`,[org,channel,conversation]);
    await expectRevoked();
    await tx.query("UPDATE attendance_sessions SET state='RESOLVED' WHERE organization_id=$1 AND id=$2",[org,session]);
    await expectRevoked();
    await tx.query("UPDATE chatwoot_attendance_controls SET state='PAUSED' WHERE organization_id=$1 AND conversation_id=$2",[org,conversation]);
    await expectRevoked();
    await tx.query("UPDATE messaging_conversations SET mode='BOT' WHERE organization_id=$1 AND id=$2",[org,conversation]);
    await expectRevoked();
    await tx.query("UPDATE chatwoot_attendance_observations SET event=$3 WHERE organization_id=$1 AND id=$2",
      [org,observation,JSON.stringify({...JSON.parse(observed(13)),teamId:5})]);
    await expectRevoked();
    await tx.query("UPDATE chatwoot_accounts SET credential_version=credential_version+1 WHERE organization_id=$1 AND account_id=7",[org]);
    await expectRevoked();
    expect(await validate()).toMatchObject({eligible:true,claim:{message:{id:message.id,state:'SENDING'}}});
    await tx.query('ROLLBACK TO SAVEPOINT before_claim');
  });
},180000);
