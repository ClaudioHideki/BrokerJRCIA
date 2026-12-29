// Destination: apps/api/tests/integration/native-inbox-queue-v4.test.ts
import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {validateAutomationGraph} from '@jrc/contracts';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createAutomationEffectDispatcher} from '../../src/commands/automation-worker.js';
import {createPostgresAutomationRepository,type OutboxRow} from '../../src/modules/automations/repository.js';
import {createEventRouter,createExecutionService,createOutboxDispatcher} from '../../src/modules/automations/service.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {createNativeHandoffService} from '../../src/modules/attendance/handoff-service.js';
import {createHandoffReadiness} from '../../src/modules/attendance/handoff-readiness.js';
import {assertHandoffBinding} from '../../src/modules/attendance/handoff-binding.js';
import {ChatwootClient} from '../../src/modules/integrations/chatwoot-client.js';
import {createChatwootAttendanceService} from '../../src/modules/integrations/chatwoot-attendance-service.js';
import {beginChatwootMirrorAttempt,confirmChatwootMirrorAttempt,initializeChatwootAttendanceMap,recordChatwootAttendanceEvent} from '../../src/modules/integrations/chatwoot-attendance-store.js';

describe('central inbox queue V4 in a disposable PostgreSQL database',()=>{
  let db:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{db=await attendanceDatabase()},600000);
  afterAll(async()=>{await db?.dispose()});

  async function scenario(){
    const t=await seedAttendanceTenant(db.database);
    const pool=db.database.pool;
    const binding=randomUUID();
    // Synthetic numeric IDs from the shared fixture. No real inbox, user or channel.
    const destination={integrationId:t.integration,destinationRevision:1,credentialRevision:1,accountId:7,inboxId:9};
    const queue={handoffVersion:4,destination,target:{kind:'INBOX_QUEUE'}};
    const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
    const graph={
      nodes:[node('start','start'),node('menu','menu',{text:'Escolha',variable:'choice',
        options:[{value:'1',label:'Fila geral'},{value:'2',label:'Encerrar'}]}),node('queue','handoff',queue),node('end','end')],
      edges:[{id:'start',source:'start',target:'menu',port:'next'},
        {id:'queue',source:'menu',target:'queue',port:'option-1'},{id:'end',source:'menu',target:'end',port:'option-2'}],
    };
    expect(validateAutomationGraph(graph)).toEqual([]);
    await pool.query('INSERT INTO flow_features(organization_id,enabled) VALUES($1,true) ON CONFLICT(organization_id) DO UPDATE SET enabled=true',[t.org]);
    await pool.query('UPDATE automation_versions SET graph=$3,runtime_state_version=2 WHERE organization_id=$1 AND automation_id=$2 AND version=1',
      [t.org,t.automation,JSON.stringify(graph)]);
    await pool.query("UPDATE automation_definitions SET lifecycle_status='PUBLISHED',active_version=1,draft_graph=$3 WHERE organization_id=$1 AND id=$2",
      [t.org,t.automation,JSON.stringify(graph)]);
    await pool.query("UPDATE messaging_channels SET bot_public_id=$3,bot_origin_reference='jrc-automation-v2' WHERE organization_id=$1 AND id=$2",
      [t.org,t.channel,t.automation]);
    await pool.query('INSERT INTO automation_bindings(organization_id,id,automation_id,version,channel_id) VALUES($1,$2,$3,1,$4)',
      [t.org,binding,t.automation,t.channel]);
    await pool.query("INSERT INTO attendance_owners(organization_id,channel_id,integration_id,executor,revision,automation_id,version) VALUES($1,$2,$3,'BROKER',1,$4,1)",
      [t.org,t.channel,t.integration,t.automation]);
    await pool.query("INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id) VALUES($1,$2,$3,41,'synthetic',51)",
      [t.org,t.integration,t.conversation]);
    const scope={...t.scope,credentialRevision:1};
    const canonical={id:51,account_id:7,inbox_id:9,status:'pending',updated_at:100,
      meta:{sender:{id:41},assignee:null as null|{id:number;type:string},assignee_type:null as null|'User'|'AgentBot',team:null as null|{id:number}}};
    await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical}));
    const flags={member:true,loseResponse:false,humanTakesOver:false};
    const reads:string[]=[],writes:{path:string;body:unknown}[]=[];
    const origin='https://'+t.org+'.example.test';
    const endpoint='/api/v1/accounts/7/conversations/51/toggle_status';
    const record=()=>db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,
      {...structuredClone(canonical),event:'conversation_updated',account:{id:7}}));
    const fetch=vi.fn(async(input:URL|string|Request,init?:RequestInit)=>{
      const url=new URL(String(input)),path=url.pathname;
      if(url.origin!==origin)throw Error('UNEXPECTED_TENANT_ORIGIN');
      const method=init?.method??'GET';
      if(method!=='GET'){
        const body=typeof init?.body==='string'?JSON.parse(init.body):{};
        writes.push({path,body});
        if(method!=='POST'||path!==endpoint||body.status!=='open')throw Error('UNEXPECTED_WRITE');
        canonical.status='open';canonical.updated_at++;
        // The callback uses its own app-role transaction while the service is outside a lock.
        await record();
        if(flags.humanTakesOver){
          canonical.meta.assignee={id:12,type:'user'};canonical.meta.assignee_type='User';canonical.updated_at++;
          await record();
        }
        if(flags.loseResponse)throw Error('SYNTHETIC_OPEN_RESPONSE_LOST');
        return Response.json({});
      }
      reads.push(path);
      const users=[{id:12,name:'Synthetic agent',email:'fixture@example.test'}];
      if(path==='/api/v1/profile')return Response.json({accounts:[{id:7,role:'administrator'}]});
      if(!path.startsWith('/api/v1/accounts/7/'))throw Error('UNEXPECTED_TENANT_PATH');
      if(path.endsWith('/inboxes/9'))return Response.json({id:9,name:'Synthetic',channel_type:'Channel::Api',greeting_enabled:false,enable_auto_assignment:false});
      if(path.endsWith('/agents'))return Response.json(users);
      if(path.endsWith('/inbox_members/9'))return Response.json({payload:flags.member?users:[]});
      if(path.endsWith('/teams')||path.endsWith('/custom_attribute_definitions'))return Response.json([]);
      if(path.endsWith('/labels'))return Response.json({payload:[]});
      if(path.endsWith('/agent_bot'))return Response.json({agent_bot:null});
      if(path.endsWith('/conversations/51'))return Response.json(canonical);
      throw Error('UNEXPECTED_SYNTHETIC_READ '+path);
    });
    const client=()=>new ChatwootClient({baseUrl:origin,token:'synthetic-only',fetch});
    const attendanceService=createChatwootAttendanceService({transact:db.transact,client});
    const readiness=createHandoffReadiness({transact:db.transact,catalog:attendanceService.catalog,validateTarget:attendanceService.validateTarget});
    const check=await readiness.prepare(t.org,graph,t.channel);
    await db.transact(t.org,async tx=>{
      await check.assertCurrent(tx);
      await assertHandoffBinding(tx,t.org,t.channel,t.automation,1);
    });
    const handoff=()=>createNativeHandoffService({transact:db.transact,client,attendanceService});
    const options={transact:db.transact,enabled:true};
    const router=createEventRouter(options);
    const worker=()=>createExecutionService(options).runOnce(t.org);
    const claims:OutboxRow[]=[];
    const dispatch=()=>createOutboxDispatcher(options,createAutomationEffectDispatcher({
      transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:{
        dispatch:async item=>{claims.push(structuredClone(item));return handoff().dispatch(item)},
      },
    })).runOnce(t.org);
    const input={channelId:t.channel,conversationId:t.conversation,eventKey:'start-synthetic',text:'Oi'};
    const start=await router.route(t.org,input);
    expect(start.execution?.id).toBeTruthy();
    expect(await worker()).toMatchObject({status:'WAITING'});
    expect(await dispatch()).toMatchObject({status:'SENT'});
    const messages=(await pool.query("SELECT id,state,content FROM messaging_messages WHERE organization_id=$1 AND conversation_id=$2 AND source='AUTOMATION'",
      [t.org,t.conversation])).rows;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({state:'ACCEPTED',content:{type:'TEXT',text:'Escolha\n1 - Fila geral\n2 - Encerrar'}});
    const contact=async(historical=false):Promise<string>=>(await pool.query(`INSERT INTO messaging_messages
      (organization_id,channel_id,conversation_id,direction,source,content,state,is_historical)
      VALUES($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"1"}','DELIVERED',$4) RETURNING id`,
      [t.org,t.channel,t.conversation,historical])).rows[0].id;
    const mirror=async(messageId:string,remoteMessageId:number|null)=>{
      const leaseToken=randomUUID();
      const job=(await pool.query(`UPDATE integration_jobs SET status='RUNNING',lease_token=$4,lease_expires_at=now()+interval '2 minutes'
        WHERE organization_id=$1 AND integration_id=$2 AND message_id=$3 AND kind='MIRROR_MESSAGE' AND status='PENDING'
          AND dedupe_key IN ('message:'||$3::uuid::text||':SENT','message:'||$3::uuid::text||':DELIVERED') RETURNING id`,
        [t.org,t.integration,messageId,leaseToken])).rows;
      expect(job).toHaveLength(1);
      const attempt=await db.transact(t.org,tx=>beginChatwootMirrorAttempt(tx,scope,
        {jobId:job[0].id,leaseToken,messageId,conversationId:t.conversation,remoteConversationId:51}));
      if(remoteMessageId===null){
        await pool.query("UPDATE chatwoot_mirror_attempts SET state='UNKNOWN' WHERE organization_id=$1 AND id=$2",[t.org,attempt.id]);
      }else{
        await db.transact(t.org,tx=>confirmChatwootMirrorAttempt(tx,scope,{attemptId:attempt.id,remoteMessageId}));
        await pool.query('INSERT INTO chatwoot_messages(organization_id,integration_id,message_id,remote_message_id) VALUES($1,$2,$3,$4)',
          [t.org,t.integration,messageId,remoteMessageId]);
      }
      await pool.query('UPDATE integration_jobs SET status=$3,lease_token=NULL,lease_expires_at=NULL WHERE organization_id=$1 AND id=$2',
        [t.org,job[0].id,remoteMessageId===null?'UNKNOWN':'SUCCEEDED']);
    };
    const retry=async()=>{await pool.query("UPDATE automation_outbox SET available_at=now() WHERE organization_id=$1 AND kind='HANDOFF'",[t.org]);};
    const choose=async(defer?:'text'|'contact')=>{
      const incoming=await contact();
      const choice={...input,eventKey:'message:'+incoming,text:'1'};
      expect(await router.route(t.org,choice)).toMatchObject({resumed:true});
      expect(await router.route(t.org,choice)).toMatchObject({duplicate:true,execution:null});
      expect(await worker()).toMatchObject({status:'HANDOFF'});
      expect(await dispatch()).toMatchObject({status:'NOT_SENT'});
      expect(writes).toHaveLength(0);
      // This is an explicit provider double. The enqueue alone cannot authorize opening.
      await pool.query("UPDATE messaging_messages SET state='SENT' WHERE organization_id=$1 AND id=$2 AND source='AUTOMATION'",
        [t.org,messages[0].id]);
      await pool.query('DELETE FROM messaging_outbox WHERE organization_id=$1',[t.org]);
      if(defer!=='text')await mirror(messages[0].id,201);
      if(defer!=='contact')await mirror(incoming,202);
      await retry();
      reads.length=0;
      return defer==='contact'?incoming:messages[0].id as string;
    };
    const state=async()=>{
      const operations=(await pool.query('SELECT id,phase,state,confirmed_by,last_error,snapshot FROM attendance_handoff_operations WHERE organization_id=$1 AND conversation_id=$2',
        [t.org,t.conversation])).rows;
      const outbox=(await pool.query("SELECT id,status,payload,remote_reference,last_error FROM automation_outbox WHERE organization_id=$1 AND kind='HANDOFF'",[t.org])).rows;
      expect(operations).toHaveLength(1);expect(outbox).toHaveLength(1);
      const session=(await pool.query('SELECT state FROM attendance_sessions WHERE organization_id=$1 AND conversation_id=$2 ORDER BY cycle DESC LIMIT 1',
        [t.org,t.conversation])).rows[0];
      const conversation=(await pool.query('SELECT mode FROM messaging_conversations WHERE organization_id=$1 AND id=$2',[t.org,t.conversation])).rows[0];
      return {operation:operations[0],outbox:outbox[0],session,conversation};
    };
    const expire=async()=>{
      await pool.query("UPDATE automation_outbox SET lease_expires_at=now()-interval '1 second' WHERE organization_id=$1 AND kind='HANDOFF'",[t.org]);
      await pool.query("UPDATE attendance_handoff_operations SET next_check_at=now()-interval '1 second' WHERE organization_id=$1",[t.org]);
    };
    return {...t,graph,queue,canonical,claims,flags,reads,writes,endpoint,input,router,worker,dispatch,handoff,choose,state,expire,contact,mirror,retry};
  }

  it.each(['text','contact'] as const)('waits for the current %s mirror before opening, then reconciles a lost response once',async deferred=>{
    const t=await scenario(),id=await t.choose(deferred);
    expect(await t.dispatch()).toMatchObject({status:'NOT_SENT'});
    expect(t.writes).toEqual([]);expect(t.reads).toEqual([]);
    expect((await db.database.pool.query("SELECT status,last_error FROM automation_outbox WHERE organization_id=$1 AND kind='HANDOFF'",[t.org])).rows)
      .toEqual([{status:'PENDING',last_error:'HANDOFF_WAITING_MESSAGE_MIRROR'}]);
    expect((await db.database.pool.query("SELECT id FROM attendance_handoff_operations WHERE organization_id=$1",[t.org])).rows).toEqual([]);
    await t.mirror(id,203);
    await t.retry();t.flags.loseResponse=true;
    expect(await t.dispatch()).toMatchObject({status:'UNKNOWN'});
    await t.expire();
    expect(await t.handoff().reconcileOnce(t.org)).toMatchObject({state:'APPLIED'});
    expect(await t.dispatch()).toEqual({processed:false});
    expect(t.writes).toEqual([{path:t.endpoint,body:{status:'open'}}]);
  });

  it('ignores a different queue, unrelated contact and history while confirmed messages have pending status jobs',async()=>{
    const blocked=await scenario(),ready=await scenario();
    await blocked.choose('contact');
    await ready.contact();await ready.contact(true);
    await ready.choose();
    expect(await blocked.dispatch()).toMatchObject({status:'NOT_SENT'});
    expect(await ready.dispatch()).toMatchObject({status:'SENT'});
    expect(ready.writes).toEqual([{path:ready.endpoint,body:{status:'open'}}]);
    expect(blocked.writes).toEqual([]);
  });

  it('never opens on the mirror deadline when only the provider confirmed the text',async()=>{
    const t=await scenario();await t.choose('text');
    await db.database.pool.query(`UPDATE automation_outbox SET created_at=now()-interval '121 seconds',available_at=now()
      WHERE organization_id=$1 AND kind='HANDOFF'`,[t.org]);
    expect(await t.dispatch()).toMatchObject({status:'FAILED'});
    expect((await t.state()).operation).toMatchObject({state:'ACTION_REQUIRED',last_error:'HANDOFF_MESSAGE_MIRROR_TIMEOUT'});
    expect(t.writes).toEqual([]);
  });

  it('keeps an uncertain mirror untouched and requires action at the deadline without opening',async()=>{
    const t=await scenario(),incoming=await t.choose('contact');
    await t.mirror(incoming,null);
    expect(await t.dispatch()).toMatchObject({status:'NOT_SENT'});
    await db.database.pool.query(`UPDATE automation_outbox SET created_at=now()-interval '121 seconds',available_at=now()
      WHERE organization_id=$1 AND kind='HANDOFF'`,[t.org]);
    expect(await t.dispatch()).toMatchObject({status:'FAILED'});
    expect((await t.state()).operation).toMatchObject({state:'ACTION_REQUIRED',last_error:'HANDOFF_CONVERSATION_MAP_TIMEOUT'});
    expect((await db.database.pool.query('SELECT state FROM chatwoot_mirror_attempts WHERE organization_id=$1 AND message_id=$2',
      [t.org,incoming])).rows).toEqual([{state:'UNKNOWN'}]);
    expect(await t.dispatch()).toEqual({processed:false});
    expect(t.writes).toEqual([]);
  });

  it('selects a queue once, waits for text delivery and persists exactly one verified opening and receipt',async()=>{
    const t=await scenario();
    await t.choose();
    expect(await t.dispatch()).toMatchObject({status:'SENT'});
    const before=await t.state();
    expect(before).toMatchObject({
      operation:{state:'APPLIED',phase:'CONFIRMED',confirmed_by:'DISPATCH_READBACK',
        snapshot:{scope:t.scope,remoteConversationId:51,inboxQueue:true,target:{agentId:null,teamId:null}}},
      session:{state:'WAITING_HUMAN'},conversation:{mode:'HUMAN'},
      outbox:{status:'SENT',payload:t.queue,remote_reference:'chatwoot-handoff:'+before.operation.id},
    });
    const leased=t.claims.at(-1)!;
    const terminal={status:'SENT' as const,remoteReference:before.outbox.remote_reference};
    const repository=createPostgresAutomationRepository();
    await db.transact(t.org,async tx=>{
      expect(await repository.hasCommittedHandoffResult(tx,leased,terminal)).toBe(true);
      expect(await repository.hasCommittedHandoffResult(tx,{...leased,leaseToken:randomUUID()},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,{...leased,nodeId:'another-node'},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,{...leased,payload:{...t.queue,target:{kind:'QUEUE'}}},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,leased,{status:'SENT',remoteReference:'chatwoot-handoff:'+randomUUID()})).toBe(false);
    });
    const reads=t.reads.length;
    expect(await t.handoff().dispatch(leased)).toMatchObject({kind:'SENT',remoteReference:terminal.remoteReference});
    expect(t.reads).toHaveLength(reads);
    expect(await t.state()).toEqual(before);
    expect(t.writes).toEqual([{path:t.endpoint,body:{status:'open'}}]);
    expect(await t.router.route(t.org,{...t.input,eventKey:'after-open-synthetic'})).toMatchObject({execution:null});
    expect(await t.worker()).toEqual({processed:false});
    expect(await t.dispatch()).toEqual({processed:false});
  });

  it('reconciles a lost opening response by reading the exact open and unassigned conversation without replay',async()=>{
    const t=await scenario();await t.choose();t.flags.loseResponse=true;
    expect(await t.dispatch()).toMatchObject({status:'UNKNOWN'});
    expect((await t.state()).operation).toMatchObject({phase:'OPEN_DISPATCHED',state:'UNKNOWN'});
    await t.expire();
    expect(await t.handoff().reconcileOnce(t.org)).toMatchObject({state:'APPLIED'});
    expect(await t.state()).toMatchObject({operation:{state:'APPLIED',phase:'CONFIRMED',confirmed_by:'CANONICAL_RECONCILIATION'},
      outbox:{status:'SENT'},session:{state:'WAITING_HUMAN'}});
    expect(await t.handoff().reconcileOnce(t.org)).toEqual({processed:false});
    expect(t.writes).toEqual([{path:t.endpoint,body:{status:'open'}}]);
  });

  it('keeps a concurrent human takeover intact and never clears or reassigns it',async()=>{
    const t=await scenario();await t.choose();t.flags.humanTakesOver=true;
    expect(await t.dispatch()).toMatchObject({status:'UNKNOWN'});
    await t.expire();
    expect(await t.handoff().reconcileOnce(t.org)).toMatchObject({state:'UNKNOWN'});
    expect(await t.state()).toMatchObject({operation:{state:'UNKNOWN'},session:{state:'HUMAN_ACTIVE'},conversation:{mode:'HUMAN'}});
    expect(t.canonical.meta.assignee?.id).toBe(12);
    expect(t.writes).toEqual([{path:t.endpoint,body:{status:'open'}}]);
  });

  it('rejects an empty queue at dispatch if its only member left after publication',async()=>{
    const t=await scenario();await t.choose();t.flags.member=false;
    expect(await t.dispatch()).toMatchObject({status:'FAILED'});
    expect((await t.state()).operation).toMatchObject({state:'ACTION_REQUIRED',last_error:'ATTENDANCE_QUEUE_WITHOUT_MEMBERS'});
    expect(t.writes).toEqual([]);
  });

  it('rejects another tenant integration even with the same numeric account and inbox, including a changed outbox',async()=>{
    const t=await scenario();await t.choose();
    const other=await seedAttendanceTenant(db.database);
    expect(other.scope.accountId).toBe(t.scope.accountId);
    expect(other.scope.inboxId).toBe(t.scope.inboxId);
    const foreign={...t.queue,destination:{...t.queue.destination,integrationId:other.integration}};
    const graph={...t.graph,nodes:t.graph.nodes.map(n=>n.id==='queue'?{...n,data:foreign}:n)};
    await db.database.pool.query('UPDATE automation_versions SET graph=$3 WHERE organization_id=$1 AND automation_id=$2 AND version=1',
      [t.org,t.automation,JSON.stringify(graph)]);
    await expect(db.transact(t.org,tx=>assertHandoffBinding(tx,t.org,t.channel,t.automation,1)))
      .rejects.toMatchObject({code:'ATTENDANCE_HANDOFF_CONTEXT_CHANGED'});
    await db.database.pool.query('UPDATE automation_versions SET graph=$3 WHERE organization_id=$1 AND automation_id=$2 AND version=1',
      [t.org,t.automation,JSON.stringify(t.graph)]);
    await db.database.pool.query("UPDATE automation_outbox SET payload=$2 WHERE organization_id=$1 AND kind='HANDOFF'",
      [t.org,JSON.stringify(foreign)]);
    expect(await t.dispatch()).toMatchObject({status:'FAILED'});
    expect(await t.state()).toMatchObject({operation:{state:'ACTION_REQUIRED',last_error:'HANDOFF_CONTEXT_CHANGED'},outbox:{status:'FAILED'}});
    expect(t.reads).toEqual([]);expect(t.writes).toEqual([]);
    const visible=await db.transact(other.org,tx=>tx.query('SELECT id FROM attendance_handoff_operations WHERE organization_id=$1',[t.org]));
    expect(visible.rows).toHaveLength(0);
    const otherOperations=await db.database.pool.query('SELECT id FROM attendance_handoff_operations WHERE organization_id=$1',[other.org]);
    expect(otherOperations.rows).toHaveLength(0);
  });
});
