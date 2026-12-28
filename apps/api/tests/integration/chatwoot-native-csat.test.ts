import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {initializeChatwootAttendanceMap,recordChatwootAttendanceEvent} from '../../src/modules/integrations/chatwoot-attendance-store.js';
import {createChatwootWorker} from '../../src/modules/integrations/chatwoot-worker.js';
import {probeRequiredRuntimeSchema} from '../../src/db/runtime-schema.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {hasHistoricalHumanSend} from '../../src/modules/attendance/conversation-cycle-fence.js';
import {readResolvedCycleCandidates} from '../../src/modules/attendance/resolved-cycle.js';
import {findChatCsatReplyConversation} from '../../src/modules/integrations/chatwoot-chat-csat.js';
import {persistQrContactEvent} from '../../src/modules/messaging/qr-contact-persistence.js';
import {chatwootEnvironment} from '../../src/modules/integrations/chatwoot-service.js';
import {automationReady,interactiveReady,mirrorReady,resumeInteractiveInput} from '../../src/commands/branef-interactive.js';
import {createPostgresAutomationRepository} from '../../src/modules/automations/repository.js';
import {configureNativeCsatPlan} from '../../src/modules/integrations/chatwoot-native-csat-proof.js';
import {isDelayedContactMirror} from '../../src/modules/integrations/chatwoot-delayed-mirror.js';
import {branefN3Text} from '../../src/modules/integrations/branef-n3-notice.js';
import {createIntegrationSecrets} from '../../src/modules/integrations/secrets.js';

describe('native CSAT durable transport without attendance control',()=>{
  let db:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{db=await attendanceDatabase();},600000);
  afterAll(async()=>{await db?.dispose();});
  async function fixture(){
    const t=await seedAttendanceTenant(db.database),scope={...t.scope,credentialRevision:1};
    await db.database.pool.query(`insert into attendance_owners(organization_id,channel_id,integration_id,executor,revision,automation_id,version)
      values($1,$2,$3,'BROKER',1,$4,1)`,[t.org,t.channel,t.integration,t.automation]);
    await db.database.pool.query(`insert into attendance_sessions(organization_id,channel_id,conversation_id,integration_id,destination_revision,account_id,inbox_id,cycle,state,owner_revision)
      values($1,$2,$3,$4,1,7,9,1,'BOT_ACTIVE',1)`,[t.org,t.channel,t.conversation,t.integration]);
    await db.database.pool.query(`insert into chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
      values($1,$2,$3,41,'synthetic-csat-source',51)`,[t.org,t.integration,t.conversation]);
    await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,
      canonical:{id:51,account_id:7,inbox_id:9,status:'pending',updated_at:100,meta:{assignee:null,assignee_type:null,team:null}}}));
    const invitation={event:'message_created',id:61,account:{id:7},inbox:{id:9},conversation:{id:51,inbox_id:9},
      message_type:'template',content_type:'input_csat',private:false,sender:null,
      content:'Avalie o atendimento https://example.test/survey/responses/synthetic'};
    const record=(raw:unknown=invitation)=>db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,raw));
    const attendance=async()=>({
      owner:(await db.database.pool.query('select executor,revision,automation_id,version from attendance_owners where organization_id=$1',[t.org])).rows,
      session:(await db.database.pool.query('select state,revision,cycle from attendance_sessions where organization_id=$1',[t.org])).rows,
      control:(await db.database.pool.query('select state,revision from chatwoot_attendance_controls where organization_id=$1',[t.org])).rows,
      conversation:(await db.database.pool.query('select mode,remote_conversation_key from messaging_conversations where id=$1',[t.conversation])).rows,
      events:(await db.database.pool.query('select event_key from automation_events where organization_id=$1',[t.org])).rows,
    });
    const remoteReads=vi.fn(async()=>{throw Error('A mapped CSAT must not create or reopen a remote conversation');});
    const worker=createChatwootWorker({baseUrl:`https://${t.org}.example.test`,publicOrigin:'https://broker.example.test',
      encryptionKey:Buffer.alloc(32,6).toString('base64'),transact:db.transact,
      resolveIntegration:async id=>id===t.integration?t.org:undefined,fetch:remoteReads});
    return {...t,scope,invitation,record,attendance,worker,remoteReads};
  }
  async function closePhysicalCycle(t:Awaited<ReturnType<typeof fixture>>,enabled=true){
    await db.database.pool.query('insert into flow_features(organization_id,enabled) values($1,true)',[t.org]);
    await db.database.pool.query("update chatwoot_destinations set approval_status='APPROVED' where organization_id=$1",[t.org]);
    await db.database.pool.query("update automation_definitions set lifecycle_status='PUBLISHED',active_version=1 where organization_id=$1",[t.org]);
    await db.database.pool.query("update automation_versions set graph=jsonb_set(graph,'{nodes,0,data}',$2::jsonb) where organization_id=$1",[t.org,JSON.stringify({entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',restartAfterResolution:true,...(enabled?{nativeCsatAfterResolutionVersion:1}:{})})]);
    await db.database.pool.query("update messaging_channels set bot_public_id=$2,bot_origin_reference='jrc-automation-v2' where id=$1",[t.channel,t.automation]);
    await db.database.pool.query('insert into automation_bindings(organization_id,automation_id,version,channel_id) values($1,$2,1,$3)',[t.org,t.automation,t.channel]);
    await db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,t.scope,{event:'conversation_updated',id:51,account:{id:7},inbox_id:9,status:'resolved',updated_at:101,meta:{sender:{id:41},assignee:null,assignee_type:null,team:null}}));
    expect((await db.database.pool.query('select remote_conversation_key from messaging_conversations where id=$1',[t.conversation])).rows[0].remote_conversation_key).toMatch(/^chatwoot-cycle:/);
  }
  it.each(['valid','changed-text','wrong-scope'])('validates one closed-cycle N3 notice (%s)',async scenario=>{
    const t=await fixture(),pool=db.database.pool;
    const origin=`https://${t.org}.example.test`,key=Buffer.alloc(32,6).toString('base64');
    const number='12025550101',instance=randomUUID(),source='synthetic-csat-source';
    const provider=(await pool.query('SELECT provider_account_id FROM messaging_channels WHERE id=$1',[t.channel])).rows[0].provider_account_id;
    await pool.query("UPDATE provider_accounts SET provider='BAILEYS' WHERE id=$1",[provider]);
    await pool.query("INSERT INTO instances(id,organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,$3,$4,$4,'CONNECTED')",
      [instance,t.org,provider,randomUUID()]);
    await pool.query("UPDATE messaging_channels SET provider='BAILEYS',instance_id=$2,phone_number_id=NULL,waba_id=NULL WHERE id=$1",[t.channel,instance]);
    await pool.query('UPDATE messaging_contacts SET external_id=$2 WHERE organization_id=$1',[t.org,number]);
    await pool.query('UPDATE chatwoot_accounts SET encrypted_token=$2 WHERE organization_id=$1',
      [t.org,createIntegrationSecrets(key).encrypt(`${t.org}:chatwoot-account`,'synthetic-token')]);
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try {
      await closePhysicalCycle(t);
      const before=await t.attendance();
      const notice={ticket_id:55,solution_id:66,protocol:'JRC-51-87',contact_id:41};
      const canonical={...t.invitation,content:branefN3Text(notice),message_type:'outgoing',content_type:'text',source_id:null,
        account_id:7,inbox_id:9,conversation_id:51,sender:{id:17,type:'user'},created_at:1700000000,
        additional_attributes:{jrc_branef_n3_notice:notice}};
      const phone=`+${number}`;
      const worker=createChatwootWorker({baseUrl:origin,publicOrigin:'https://broker.example.test',encryptionKey:key,
        transact:db.transact,resolveIntegration:async id=>id===t.integration?t.org:undefined,
        fetch:async url=>{
          if(String(url).includes('/messages?'))return Response.json({payload:[{...canonical,...(scenario==='changed-text'?{content:'Unexpected text'}:{})}]});
          if(String(url).endsWith('/contacts/41'))return Response.json({payload:{id:41,phone_number:phone,contact_inboxes:[{source_id:source,inbox:{id:9}}]}});
          if(String(url).endsWith('/conversations/51'))return Response.json({id:51,account_id:7,inbox_id:9,meta:{sender:{id:41,phone_number:phone}}});
          throw Error('Unexpected canonical request');
        }});
      await t.record(canonical);await t.record(canonical);
      if(scenario==='wrong-scope')vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,10].join('/'));
      await worker.runOnce(t.org);await worker.runOnce(t.org);
      const jobs=(await pool.query("select status from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows;
      expect(jobs).toEqual([{status:scenario==='valid'?'SUCCEEDED':'FAILED'}]);
      const messages=(await pool.query("select content->>'text' as text from messaging_messages where organization_id=$1 and direction='OUTGOING'",[t.org])).rows;
      expect(messages).toEqual(scenario==='valid'?[{text:canonical.content}]:[]);
      expect(await t.attendance()).toEqual(before);
    } finally {vi.unstubAllEnvs();}
  });
  it('marks only already queued input from before the first resolution of this mapped cycle',async()=>{
    const t=await fixture();
    const check=(sent:number,queued:number,remote=51,scope=t.scope)=>db.transact(t.org,tx=>
      isDelayedContactMirror(tx,scope,t.conversation,remote,new Date(sent*1000),new Date(queued*1000)));
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try{
      expect(await check(95,96)).toBe(false);
      await closePhysicalCycle(t);
      expect(await check(95,96)).toBe(true);
      expect(await check(101,101)).toBe(false);
      expect(await check(95,102)).toBe(false);
      expect(await check(102,102)).toBe(false);
      expect(await check(95,96,52)).toBe(false);
      expect(await check(95,96,51,{...t.scope,credentialRevision:2})).toBe(false);
      await db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,t.scope,{event:'conversation_updated',id:51,account:{id:7},inbox_id:9,status:'resolved',updated_at:110,meta:{sender:{id:41},assignee:null,assignee_type:null,team:null}}));
      expect(await check(102,103)).toBe(false);
      vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,10].join('/'));
      expect(await check(95,96)).toBe(false);
    }finally{vi.unstubAllEnvs();}
  });
  it('bounds both cycle proofs only for the configured tenant and only in the current transaction',async()=>{
    const t=await fixture();
    const query="select current_setting('join_collapse_limit') as joins,current_setting('from_collapse_limit') as subqueries,current_setting('jit') as jit";
    const settings=()=>db.transact(t.org,async tx=>(await tx.query(query)).rows[0]);
    const before=await settings();
    try{
      for(const scoped of [false,true]){
        vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[scoped?t.org:randomUUID(),t.channel,t.integration,7,9].join('/'));
        for(const proof of ['resolved','human']){
          await db.transact(t.org,async tx=>{
            expect((await tx.query(query)).rows[0]).toEqual(before);
            if(proof==='resolved')expect(await readResolvedCycleCandidates(tx,t.org,t.conversation)).toEqual([]);
            else expect(await hasHistoricalHumanSend(tx,t.org,t.conversation)).toBe(false);
            expect((await tx.query(query)).rows[0]).toEqual(scoped?{joins:'1',subqueries:'1',jit:'off'}:before);
          });
          expect(await settings()).toEqual(before);
        }
      }
    }finally{vi.unstubAllEnvs();}
  });
  it('bounds the native survey join search in its own transaction only',async()=>{
    const t=await fixture();
    const settings="select current_setting('join_collapse_limit') as joins,current_setting('from_collapse_limit') as subqueries,current_setting('jit') as jit";
    const read=()=>db.transact(t.org,async tx=>(await tx.query(settings)).rows[0]);
    const before=await read();
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try{
      await db.transact(t.org,async tx=>{
        await configureNativeCsatPlan(tx,randomUUID());
        expect((await tx.query(settings)).rows[0]).toEqual(before);
        await configureNativeCsatPlan(tx,t.org);
        expect((await tx.query(settings)).rows[0]).toEqual({joins:'1',subqueries:'1',jit:'off'});
      });
      expect(await read()).toEqual(before);
    }finally{vi.unstubAllEnvs();}
  });
  it.each(['other','same','missing','unscoped','tampered','different-operation','same-remote','create-other','create-same-contact','create-same-thread','create-incomplete'])('isolates a closed survey from an uncertain mirror only with proof: %s',async scenario=>{
    const t=await fixture();await closePhysicalCycle(t);
    const pool=db.database.pool;
    const other=(await pool.query(`with c as (insert into messaging_contacts(organization_id,external_id)
      values($1,'other') returning id) insert into messaging_conversations(organization_id,channel_id,contact_id)
      select $1,$2,c.id from c returning id`,[t.org,t.channel])).rows[0].id;
    const message=(await pool.query(`insert into messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state)
      values($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"test"}','DELIVERED') returning id`,
      [t.org,t.channel,scenario==='same'?t.conversation:other])).rows[0].id;
    await pool.query('update messaging_messages set upstream_message_id=$2 where id=$1',[message,randomUUID()]);
    const create=scenario.startsWith('create-');
    const payload=create?{operation:'CREATE_CONVERSATION',conversationId:scenario==='create-same-thread'?51:82,
      contactId:scenario==='create-same-contact'?41:83,sourceId:scenario==='create-incomplete'?undefined:'other-source'}:
      {operation:scenario==='different-operation'?'CREATE_CONTACT':'SEND_MESSAGE',conversationId:scenario==='same-remote'?51:82};
    await pool.query(`insert into integration_jobs(organization_id,integration_id,kind,status,message_id,dedupe_key,payload,attempts,last_error)
      values($1,$2,'MIRROR_MESSAGE','UNKNOWN',$3,'uncertain',$4::jsonb,1,'INTEGRATION_PROCESSING_FAILED')`,
      [t.org,t.integration,scenario==='missing'?null:message,JSON.stringify(payload)]);
    const allowed=scenario==='other'||scenario==='create-other';
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,scenario==='unscoped'?10:9].join('/'));
    try{
      await t.record();await t.record();
      if(scenario==='tampered')await pool.query("update integration_jobs set payload=jsonb_set(payload,'{messageId}','99') where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org]);
      await t.worker.runOnce(t.org);await t.worker.runOnce(t.org);
      expect((await pool.query("select status from integration_jobs where organization_id=$1 and (kind='CHATWOOT_REPLY' or dedupe_key='uncertain') order by kind",[t.org])).rows)
        .toEqual([{status:allowed?'SUCCEEDED':'PENDING'},{status:'UNKNOWN'}]);
      expect((await pool.query("select conversation_id from messaging_messages where organization_id=$1 and direction='OUTGOING'",[t.org])).rows)
        .toEqual(allowed?[{conversation_id:t.conversation}]:[]);
    }finally{vi.unstubAllEnvs();}
  });
  it('reenters on a new message after an isolated human CSAT, with the fast turn restricted to the bound channel',async()=>{
    const t=await fixture();await closePhysicalCycle(t);await t.record();await t.worker.runOnce(t.org);
    const repo=createPostgresMessagingRepository();
    const contact=(await db.database.pool.query('select contact_id from messaging_conversations where id=$1',[t.conversation])).rows[0].contact_id;
    const ready=(inbox='9')=>db.transact(t.org,tx=>interactiveReady(tx,t.org,t.channel,t.integration,'7',inbox));
    expect(await ready()).toBe(false);
    const next=await db.transact(t.org,async tx=>{
      const c=await repo.getOrCreateConversation(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,contactId:contact});
      await repo.recordIncoming(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,conversationId:c.id,
        webhookEventKey:randomUUID(),upstreamMessageId:randomUUID(),content:{type:'TEXT',text:'oi'},scheduleBot:true});
      return c;
    });
    expect(next.id).not.toBe(t.conversation);expect(next.mode).toBe('BOT');
    expect(await ready('10')).toBe(false);expect(await ready()).toBe(true);
    const claim=(interactiveChannelId:string)=>db.transact(t.org,tx=>repo.claimBotTurn(tx,{organizationId:t.org,interactiveChannelId,
      workerId:randomUUID(),now:new Date(Date.now()+1000),leaseMs:120000}));
    expect(await claim(randomUUID())).toBeNull();
    expect((await claim(t.channel))?.conversation.id).toBe(next.id);
    expect(await claim(t.channel)).toBeNull();
    expect(await ready()).toBe(false);
    await db.transact(t.org,tx=>repo.enqueueOutgoing(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,conversationId:next.id,
      source:'AUTOMATION',content:{type:'TEXT',text:'menu'},idempotencyKey:'automation:'+randomUUID(),bodyHash:'b'.repeat(64),policy:{requireOptIn:false}}));
    expect(await ready()).toBe(true);
    const send=(interactiveChannelId:string)=>db.transact(t.org,tx=>repo.claimOutgoing(tx,{organizationId:t.org,interactiveChannelId,
      workerId:randomUUID(),now:new Date(Date.now()+1000),leaseMs:120000,limit:1}));
    expect(await send(randomUUID())).toHaveLength(0);
    expect(await send(t.channel)).toHaveLength(1);
    expect(await send(t.channel)).toHaveLength(0);
  });
  it('resumes a blocked admitted answer once after the gate clears without needing another customer message',async()=>{
    const t=await fixture(),id=randomUUID(),waitId=randomUUID(),binding=randomUUID(),pool=db.database.pool;
    await pool.query("update messaging_channels set bot_public_id=$2,bot_origin_reference='jrc-automation-v2' where id=$1",[t.channel,t.automation]);
    await pool.query("update chatwoot_destinations set approval_status='APPROVED' where organization_id=$1",[t.org]);
    await pool.query("insert into flow_features(organization_id,enabled) values($1,true)",[t.org]);
    await pool.query("insert into automation_bindings(organization_id,id,automation_id,version,channel_id) values($1,$2,$3,1,$4)",[t.org,binding,t.automation,t.channel]);
    const state={waiting:{waitId,kind:'EVENT',nodeId:'document'}};
    await pool.query(`insert into automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status,state)
      values($1,$2,$3,1,$4,$5,$6,'test',$7,'WAITING',$8)`,[t.org,id,t.automation,binding,t.channel,t.conversation,randomUUID(),state]);
    await pool.query("insert into automation_waits(organization_id,id,execution_id,node_id,kind,created_at) values($1,$2,$3,'document','EVENT',now()-interval '20 minutes')",[t.org,waitId,id]);
    await pool.query(`insert into automation_events(organization_id,execution_id,event_key,type,payload,admitted_at)
      values($1,$2,'reply-1','MESSAGE','{"text":"2"}',now()-interval '12 minutes')`,[t.org,id]);
    const resume=(inbox='9')=>db.transact(t.org,tx=>resumeInteractiveInput(tx,t.org,t.channel,t.integration,'7',inbox));
    expect(await resume()).toBe(false);
    await pool.query("update automation_events set admitted_at=now()-interval '4 seconds' where execution_id=$1",[id]);
    expect(await resume('10')).toBe(false);
    await pool.query("update chatwoot_attendance_controls set state='PAUSED' where conversation_id=$1",[t.conversation]);
    expect(await resume()).toBe(false);
    await pool.query("update chatwoot_attendance_controls set state='READY' where conversation_id=$1",[t.conversation]);
    const message=(await pool.query(`insert into messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state)
      values($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"previous"}','DELIVERED') returning id`,[t.org,t.channel,t.conversation])).rows[0].id;
    const attempt=await pool.query(`insert into chatwoot_mirror_attempts(organization_id,channel_id,integration_id,destination_revision,
      account_id,inbox_id,conversation_id,remote_conversation_id,cycle,message_id,job_id,lease_token,state)
      select $1,$2,$3,1,7,9,$4,51,1,$5,id,gen_random_uuid(),'DISPATCHED' from integration_jobs
      where organization_id=$1 and message_id=$5 and kind='MIRROR_MESSAGE' returning id`,[t.org,t.channel,t.integration,t.conversation,message]);
    expect(attempt.rowCount).toBe(1);
    expect(await resume()).toBe(false);
    await pool.query("update chatwoot_mirror_attempts set state='CONFIRMED',remote_message_id=71 where id=$1",[attempt.rows[0].id]);
    expect((await Promise.all([resume(),resume()])).filter(Boolean)).toHaveLength(1);
    expect(await resume()).toBe(false);
    expect((await pool.query("select status,input->>'text' as answer,input#>>'{inputWait,waitId}' as wait from automation_executions where id=$1",[id])).rows)
      .toEqual([{status:'QUEUED',answer:'2',wait:waitId}]);
    expect((await pool.query("select status from automation_events where execution_id=$1",[id])).rows).toEqual([{status:'CONSUMED'}]);
  });
  it('wakes only for scoped bot work, persists a single notice ahead of the handoff and respects blocked predecessors',async()=>{
    const t=await fixture(),id=randomUUID(),lease=randomUUID(),repo=createPostgresAutomationRepository();
    const ready=(inbox='9')=>db.transact(t.org,tx=>automationReady(tx,t.org,t.channel,t.integration,'7',inbox));
    const pool=db.database.pool;
    await pool.query("update messaging_channels set bot_public_id=$2,bot_origin_reference='jrc-automation-v2' where id=$1",[t.channel,t.automation]);
    expect(await ready()).toBe(false);
    const binding=randomUUID();
    await pool.query('insert into automation_bindings(organization_id,id,automation_id,version,channel_id) values($1,$2,$3,1,$4)',[t.org,binding,t.automation,t.channel]);
    await pool.query(`insert into automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status)
      values($1,$2,$3,1,$4,$5,$6,'synthetic',$7,'QUEUED')`,[t.org,id,t.automation,binding,t.channel,t.conversation,randomUUID()]);
    expect(await ready('10')).toBe(false);expect(await ready()).toBe(true);
    await pool.query("update automation_executions set updated_at=now()-interval '1 hour' where id=$1",[id]);
    expect(await ready()).toBe(false);
    await pool.query("update automation_executions set status='RUNNING',lease_token=$2,lease_expires_at=now()+interval '1 minute' where id=$1",[id,lease]);
    const payload={handoffVersion:1,destination:{integrationId:t.integration,accountId:7,inboxId:9},target:{teamId:4,agentId:null},intakeRequest:{input:{email:'test@example.invalid'}}};
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try{
      await db.transact(t.org,async tx=>{
        const row=(await repo.getExecution(tx,t.org,id))!;
        await repo.saveExecutionResult(tx,row,{status:'HANDOFF',state:row.state,trace:[],effects:[{nodeId:'handoff',ordinal:0,kind:'HANDOFF',payload}]});
      });
      expect((await pool.query('select kind from automation_outbox where execution_id=$1 order by ordinal',[id])).rows)
        .toEqual([{kind:'SEND_TEXT'},{kind:'HANDOFF'}]);
      expect(await ready()).toBe(true);
      await pool.query("update automation_outbox set available_at=now()+interval '1 hour' where execution_id=$1 and kind='SEND_TEXT'",[id]);
      expect(await ready()).toBe(false);
    }finally{vi.unstubAllEnvs();}
  });
  it('sends one chat survey for two different JRC protocols on one closed BRANEF cycle',async()=>{
    const t=await fixture();await closePhysicalCycle(t);
    vi.stubEnv('CHATWOOT_CSAT_CHAT_INTEGRATIONS',t.integration);
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try{
      for(const id of [61,62]){
        await t.record({...t.invitation,id,content_attributes:{branef_csat_chat:true,branef_protocol:'JRC-51-'+(id+10),branef_attendance_id:id}});
        expect(await db.transact(t.org,tx=>mirrorReady(tx,t.org,t.channel,t.integration,'7','9'))).toBe(true);
        expect(await db.transact(t.org,tx=>mirrorReady(tx,t.org,t.channel,t.integration,'7','10'))).toBe(false);
        await t.worker.runOnce(t.org,true);
        await db.database.pool.query("update messaging_messages set state='DELIVERED' where organization_id=$1 and direction='OUTGOING'",[t.org]);
      }
      const jobs=await db.database.pool.query("select status,message_id,last_error from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org]);
      expect(jobs.rows.map(row=>row.last_error)).toEqual([null,null]);
      expect(jobs.rows.map(row=>row.status)).toEqual(['SUCCEEDED','SUCCEEDED']);
      expect((await db.database.pool.query("select id from messaging_messages where organization_id=$1 and direction='OUTGOING'",[t.org])).rows).toHaveLength(1);
      expect(jobs.rows[1].message_id).toBe(jobs.rows[0].message_id);
      expect((await db.database.pool.query('select remote_message_id::text as id from chatwoot_messages where organization_id=$1',[t.org])).rows).toEqual([{id:'61'}]);
      const contactId=(await db.database.pool.query('select contact_id from messaging_conversations where id=$1',[t.conversation])).rows[0].contact_id;
      expect(await db.transact(t.org,tx=>findChatCsatReplyConversation(tx,{organizationId:t.org,channelId:t.channel,contactId,
        providerMessageId:'synthetic-single-reply',content:{type:'TEXT',text:'4'},occurredAt:new Date()}))).toBe(t.conversation);
      expect((await db.database.pool.query(`select event->>'remoteMessageId' as id from chatwoot_attendance_observations
        where organization_id=$1 and event ? 'nativeChatCsatReplyProviderId'`,[t.org])).rows).toEqual([{id:'61'}]);
    }finally{vi.unstubAllEnvs();}
  });
  it('keeps a score in its closed physical cycle once without starting another attendance',async()=>{
    const t=await fixture();await closePhysicalCycle(t);
    const previous=process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS;
    process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS=t.integration;
    try{
      await t.record({...t.invitation,content_attributes:{branef_csat_chat:true,branef_protocol:'JRC-51-70',branef_attendance_id:4}});
      await t.worker.runOnce(t.org);
      await db.database.pool.query("update messaging_messages set state='SENT' where organization_id=$1 and direction='OUTGOING'",[t.org]);
      const contact=(await db.database.pool.query('select contact_id from messaging_conversations where id=$1',[t.conversation])).rows[0].contact_id;
      const input={organizationId:t.org,channelId:t.channel,contactId:contact,providerMessageId:'synthetic-rating',
        content:{type:'TEXT',text:'5'},occurredAt:new Date()};
      const found=await db.transact(t.org,tx=>findChatCsatReplyConversation(tx,input));
      expect(found).toBe(t.conversation);
      expect(await db.transact(t.org,tx=>findChatCsatReplyConversation(tx,input))).toBe(t.conversation);
      const identity=(await db.database.pool.query('select external_id from messaging_contacts where organization_id=$1 and id=$2',[t.org,contact])).rows[0];
      await db.transact(t.org,async tx=>{
        const channel=(await createPostgresMessagingRepository().findChannel(tx,t.org,t.channel))!;
        await persistQrContactEvent(tx,channel,{kind:'message',upstreamMessageId:input.providerMessageId,
          externalId:identity.external_id,displayName:null,content:{type:'TEXT',text:'5'},occurredAt:input.occurredAt});
      });
      expect((await db.database.pool.query("select conversation_id from messaging_messages where organization_id=$1 and direction='INCOMING'",[t.org])).rows)
        .toEqual([{conversation_id:t.conversation}]);
      expect(await db.transact(t.org,tx=>findChatCsatReplyConversation(tx,{...input,providerMessageId:'synthetic-next',content:{type:'TEXT',text:'oi'}}))).toBeUndefined();
      expect((await db.database.pool.query('select count(*) from messaging_conversations where organization_id=$1',[t.org])).rows[0].count).toBe('1');
      expect((await db.database.pool.query('select count(*) from messaging_bot_jobs where organization_id=$1',[t.org])).rows[0].count).toBe('0');
    }finally{if(previous===undefined)delete process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS;else process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS=previous;}
  });
  it('mirrors the score once to the original JRC conversation through its native persistence receipt',async()=>{
    const t=await fixture(),instance=randomUUID();
    const provider=(await db.database.pool.query('select provider_account_id from messaging_channels where id=$1',[t.channel])).rows[0].provider_account_id;
    await db.database.pool.query("update provider_accounts set provider='BAILEYS' where id=$1",[provider]);
    await db.database.pool.query("insert into instances(id,organization_id,provider_account_id,name,upstream_instance_key,status) values($1::uuid,$2,$3,'Synthetic survey',$1::text,'CONNECTED')",[instance,t.org,provider]);
    await db.database.pool.query("update messaging_channels set provider='BAILEYS',instance_id=$2,phone_number_id=null,waba_id=null where id=$1",[t.channel,instance]);
    await closePhysicalCycle(t);
    const previous=process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS;
    process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS=t.integration;
    try{
      await t.record({...t.invitation,content_attributes:{branef_csat_chat:true,branef_protocol:'JRC-51-70',branef_attendance_id:4}});
      await t.worker.runOnce(t.org);
      await db.database.pool.query("update messaging_messages set state='SENT' where organization_id=$1 and direction='OUTGOING'",[t.org]);
      const bodies:Record<string,unknown>[]=[];
      const options={baseUrl:`https://${t.org}.example.test`,publicOrigin:'https://broker.example.test',
        encryptionKey:Buffer.alloc(32,6).toString('base64'),transact:db.transact,resolveIntegration:async(id:string)=>id===t.integration?t.org:undefined,
        async fetch(url:URL|string|Request,init?:RequestInit){
          const path=new URL(String(url)).pathname;
          const body=JSON.parse(String(init?.body??'{}'));
          if(path.endsWith('/capability'))return Response.json({...body,account_id:7,inbox_id:9,supports_text:true,supports_media:true,supports_occurred_at:true,max_media_bytes:16*1024*1024});
          if(path.includes('/live-ingress/v1/messages')){
            bodies.push(body);
            return Response.json({protocol:body.protocol,organization_id:body.organization_id,integration_id:body.integration_id,
              instance_id:body.instance_id,destination_revision:body.destination_revision,broker_message_id:body.broker_message_id,
              conversation_id:body.conversation_id,request_hash:body.request_hash,account_id:7,inbox_id:9,
              message_id:901,receipt_id:randomUUID(),state:'PERSISTED'});
          }
          if(init?.method==='PATCH'&&path.endsWith('/messages/61'))return Response.json({});
          throw Error(`Unexpected survey endpoint: ${path}`);
        }};
      const vault=chatwootEnvironment(options).vault;
      await db.database.pool.query('update chatwoot_accounts set encrypted_token=$2 where organization_id=$1',[t.org,vault.encrypt(`${t.org}:chatwoot-account`,'synthetic')]);
      const identity=(await db.database.pool.query('select external_id from messaging_contacts where organization_id=$1',[t.org])).rows[0];
      const event={kind:'message' as const,upstreamMessageId:'synthetic-native-score',externalId:identity.external_id,
        displayName:null,content:{type:'TEXT' as const,text:'4'},occurredAt:new Date()};
      for(let n=0;n<2;n++)await db.transact(t.org,async tx=>{
        const channel=(await createPostgresMessagingRepository().findChannel(tx,t.org,t.channel))!;
        await persistQrContactEvent(tx,channel,event);
      });
      const worker=createChatwootWorker(options);
      for(let n=0;n<4;n++)await worker.runOnce(t.org);
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toMatchObject({conversation_id:51,message_type:'incoming',content:'4'});
      expect((await db.database.pool.query("select status from integration_jobs where organization_id=$1 and kind='MIRROR_MESSAGE' and payload->>'operation'='SEND_MESSAGE'",[t.org])).rows)
        .toContainEqual({status:'SUCCEEDED'});
      expect((await db.database.pool.query('select count(*) from messaging_conversations where organization_id=$1',[t.org])).rows[0].count).toBe('1');
    }finally{if(previous===undefined)delete process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS;else process.env.CHATWOOT_CSAT_CHAT_INTEGRATIONS=previous;}
  });
  it.each([false,true])('delivers one delayed survey after physical closure without changing either cycle (replacement=%s)',async replacement=>{
    const t=await fixture();await closePhysicalCycle(t);
    if(replacement){
      const contact=(await db.database.pool.query('select contact_id from messaging_conversations where id=$1',[t.conversation])).rows[0].contact_id;
      const next=await db.transact(t.org,tx=>createPostgresMessagingRepository().getOrCreateConversation(tx,{id:randomUUID(),organizationId:t.org,channelId:t.channel,contactId:contact}));
      expect(next.id).not.toBe(t.conversation);expect(next.mode).toBe('BOT');
    }
    const before=await t.attendance();
    const cyclesBefore=(await db.database.pool.query('select id,mode,attendance_revision,remote_conversation_key from messaging_conversations where organization_id=$1 order by id',[t.org])).rows;
    await t.record();await t.record();
    const evidence=(await db.database.pool.query("select reply_payload,event->>'nativeCsatContentSha256' as hash from chatwoot_attendance_observations where organization_id=$1 and event->>'kind'='NATIVE_CSAT'",[t.org])).rows[0];
    expect(evidence).toEqual({reply_payload:null,hash:createHash('sha256').update(t.invitation.content,'utf8').digest('hex')});
    await t.worker.runOnce(t.org);await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status,last_error from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'SUCCEEDED',last_error:null}]);
    expect((await db.database.pool.query('select content,conversation_id from messaging_messages where organization_id=$1',[t.org])).rows).toEqual([{content:{type:'TEXT',text:t.invitation.content},conversation_id:t.conversation}]);
    expect(await t.attendance()).toEqual(before);
    expect((await db.database.pool.query('select id,mode,attendance_revision,remote_conversation_key from messaging_conversations where organization_id=$1 order by id',[t.org])).rows).toEqual(cyclesBefore);
    if(replacement){
      const next=cyclesBefore.find(cycle=>cycle.id!==t.conversation);
      expect(await db.transact(t.org,tx=>hasHistoricalHumanSend(tx,t.org,next.id))).toBe(false);
    }
  });
  it.each(['content','hash','credential','destination','message'])('rejects delayed survey with changed %s proof',async changed=>{
    const t=await fixture();await closePhysicalCycle(t);await t.record();
    if(changed==='content')await db.database.pool.query("update integration_jobs set payload=jsonb_set(payload,'{content,text}','\"Not the signed survey\"') where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org]);
    if(changed==='hash')await db.database.pool.query("update chatwoot_attendance_observations set event=jsonb_set(event,'{nativeCsatContentSha256}',to_jsonb($2::text)) where organization_id=$1 and event->>'kind'='NATIVE_CSAT'",[t.org,'b'.repeat(64)]);
    if(changed==='credential')await db.database.pool.query('update chatwoot_accounts set credential_version=credential_version+1 where organization_id=$1',[t.org]);
    if(changed==='destination')await db.database.pool.query('update chatwoot_destinations set revision=revision+1 where organization_id=$1',[t.org]);
    if(changed==='message')await db.database.pool.query("update integration_jobs set payload=payload||'{\"messageId\":62}' where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org]);
    const before=await t.attendance();await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'FAILED'}]);
    expect((await db.database.pool.query('select count(*) from messaging_messages where organization_id=$1',[t.org])).rows[0].count).toBe('0');
    expect(await t.attendance()).toEqual(before);expect(t.remoteReads).not.toHaveBeenCalled();
  });
  it('preserves the previous superseded-cycle barrier without explicit survey opt-in',async()=>{
    const t=await fixture();await closePhysicalCycle(t,false);
    await t.record();await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status,last_error from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'FAILED',last_error:'CONVERSATION_SUPERSEDED'}]);
    expect((await db.database.pool.query('select count(*) from messaging_messages where organization_id=$1',[t.org])).rows[0].count).toBe('0');
  });
  it('queues and processes exactly one native invitation while keeping all bot and human control unchanged',async()=>{
    const t=await fixture(),before=await t.attendance();
    expect(await t.record()).toMatchObject({disposition:'APPLIED',duplicate:false});
    expect(await t.record()).toMatchObject({disposition:'APPLIED',duplicate:true});
    const jobs=(await db.database.pool.query("select status,payload from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows;
    expect(jobs).toHaveLength(1);expect(jobs[0]).toMatchObject({status:'PENDING',payload:{attendanceKind:'NATIVE_CSAT',messageId:61,conversationId:51}});
    await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status,last_error from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'SUCCEEDED',last_error:null}]);
    expect((await db.database.pool.query('select content,conversation_id from messaging_messages where organization_id=$1',[t.org])).rows)
      .toEqual([{content:{type:'TEXT',text:t.invitation.content},conversation_id:t.conversation}]);
    expect((await db.database.pool.query('select message_id from messaging_outbox where organization_id=$1',[t.org])).rowCount).toBe(1);
    expect(await t.attendance()).toEqual(before);
  });
  it('preserves an already resolved human session when transporting its survey invitation',async()=>{
    const t=await fixture();
    await db.database.pool.query("update attendance_sessions set state='RESOLVED' where organization_id=$1",[t.org]);
    await db.database.pool.query("update messaging_conversations set mode='HUMAN' where id=$1",[t.conversation]);
    await db.database.pool.query("update chatwoot_attendance_controls set state='HUMAN' where organization_id=$1",[t.org]);
    const before=await t.attendance();await t.record();await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'SUCCEEDED'}]);
    expect(await t.attendance()).toEqual(before);
  });
  it.each(['observation','message','conversation','credential','destination'] as const)('refuses a native invitation with changed %s proof',async change=>{
    const t=await fixture();await t.record();const before=await t.attendance();
    if(change==='observation')await db.database.pool.query("update integration_jobs set payload=payload-'attendanceObservationId' where organization_id=$1",[t.org]);
    if(change==='message')await db.database.pool.query("update integration_jobs set payload=payload||'{\"messageId\":62}' where organization_id=$1",[t.org]);
    if(change==='conversation')await db.database.pool.query("update integration_jobs set payload=payload||'{\"conversationId\":52}' where organization_id=$1",[t.org]);
    if(change==='credential')await db.database.pool.query('update chatwoot_attendance_observations set credential_revision=2 where organization_id=$1',[t.org]);
    if(change==='destination')await db.database.pool.query('update chatwoot_destinations set revision=2 where organization_id=$1',[t.org]);
    await t.worker.runOnce(t.org);
    expect((await db.database.pool.query("select status from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rows).toEqual([{status:'FAILED'}]);
    expect((await db.database.pool.query('select message_id from messaging_outbox where organization_id=$1',[t.org])).rowCount).toBe(0);
    expect(await t.attendance()).toEqual(before);
  });
  it('keeps unrelated templates and survey responses out of transport',async()=>{
    const t=await fixture(),before=await t.attendance();
    for(const [index,patch] of [{content_type:'form'},{private:true},{sender:{id:12,type:'user'}},{message_type:'incoming'},
      {content_attributes:{jrc_broker_message_id:randomUUID()}},{attachments:[{id:9}]}].entries())await t.record({...t.invitation,id:100+index,...patch});
    expect((await db.database.pool.query("select id from integration_jobs where organization_id=$1 and kind='CHATWOOT_REPLY'",[t.org])).rowCount).toBe(0);
    expect(await t.attendance()).toEqual(before);
  });
  it('upgrades saved legacy reply payloads without rewriting them and rejects the previous runtime baseline',async()=>{
    const t=await fixture();
    const oldCheck=`CHECK(reply_payload IS NULL OR (event->>'mayForwardReply'='true' AND event->>'kind' IN ('HUMAN_PUBLIC','EXTERNAL_BOT','AUTOMATED_REPLY')))`;
    const migration=await readFile(new URL('../../drizzle/migrations/0084_native_csat_transport.sql',import.meta.url),'utf8');
    const savedEvent={kind:'HUMAN_PUBLIC',mayForwardReply:true,interruptsBot:true,senderId:12,remoteMessageId:61,remoteConversationId:51};
    const payload={messageId:61,conversationId:51,content:{type:'TEXT',text:'Saved legacy public reply'}};
    const admin=await db.database.pool.connect();
    try{
      await admin.query('begin');
      await admin.query('alter table chatwoot_attendance_observations drop constraint chatwoot_attendance_reply_transport_v2');
      await admin.query(`alter table chatwoot_attendance_observations add constraint chatwoot_attendance_observations_check ${oldCheck}`);
      const id=randomUUID();
      await admin.query(`insert into chatwoot_attendance_observations(organization_id,id,integration_id,channel_id,destination_revision,credential_revision,
        account_id,inbox_id,remote_conversation_id,event_key,event,disposition,reply_payload)
        values($1,$2,$3,$4,1,1,7,9,51,'message:61',$5,'WAITING_MAP',$6)`,[t.org,id,t.integration,t.channel,savedEvent,payload]);
      expect(await probeRequiredRuntimeSchema(sql=>admin.query(sql))).toBe(false);
      await admin.query(migration);
      expect((await admin.query('select event,reply_payload from chatwoot_attendance_observations where id=$1',[id])).rows)
        .toEqual([{event:savedEvent,reply_payload:payload}]);
      expect(await probeRequiredRuntimeSchema(sql=>admin.query(sql))).toBe(true);
    }finally{await admin.query('rollback');admin.release();}
  });
  it('requires complete typed CSAT proof when persisting its transport payload',async()=>{
    const t=await fixture();await t.record();
    const event={kind:'NATIVE_CSAT',mayForwardReply:true,interruptsBot:false,remoteMessageId:61,remoteConversationId:51};
    const payload={messageId:61,conversationId:51,content:{type:'TEXT',text:'Native invitation'}};
    for(const [field,value] of [['mayForwardReply',undefined],['mayForwardReply',false],['mayForwardReply','true'],
      ['interruptsBot',undefined],['interruptsBot',true],['interruptsBot','false'],['senderId',12],['senderId',null],['campaignIntentId',randomUUID()]] as const){
      await expect(db.database.pool.query('update chatwoot_attendance_observations set event=$2,reply_payload=$3 where organization_id=$1',
        [t.org,{...event,[field]:value},payload])).rejects.toMatchObject({code:'23514',constraint:'chatwoot_attendance_reply_transport_v2'});
    }
    for(const changed of [{...payload,messageId:62},{...payload,conversationId:52},{...payload,attachments:[]},
      {...payload,campaignIntentId:randomUUID()},...['',42,'x'.repeat(4097)].map(text=>({...payload,content:{type:'TEXT',text}}))]){
      await expect(db.database.pool.query('update chatwoot_attendance_observations set event=$2,reply_payload=$3 where organization_id=$1',
        [t.org,event,changed])).rejects.toMatchObject({code:'23514',constraint:'chatwoot_attendance_reply_transport_v2'});
    }
  });
});
