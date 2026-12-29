import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { HumanTarget } from '@jrc/contracts';
import {oiaVisualReconstructionFlow,OIA_DEPARTMENTS} from '@jrc/contracts';
import { attendanceDatabase, seedAttendanceTenant } from './helpers/attendance.js';
import { createPostgresAutomationRepository,type OutboxRow } from '../../src/modules/automations/repository.js';
import { createEventRouter,createExecutionService,createOutboxDispatcher } from '../../src/modules/automations/service.js';
import { createAutomationEffectDispatcher } from '../../src/commands/automation-worker.js';
import { createPostgresHandoffRepository } from '../../src/modules/attendance/handoff-repository.js';
import { createMessagingService } from '../../src/modules/messaging/service.js';
import { createPostgresMessagingRepository } from '../../src/modules/messaging/repository.js';
import { registerPendingMedia } from '../../src/modules/messaging/media-store.js';
import { createNativeHandoffService } from '../../src/modules/attendance/handoff-service.js';
import { createChatwootAttendanceService } from '../../src/modules/integrations/chatwoot-attendance-service.js';
import { ChatwootClient } from '../../src/modules/integrations/chatwoot-client.js';
import { beginChatwootMirrorAttempt, confirmChatwootMirrorAttempt, initializeChatwootAttendanceMap, recordChatwootAttendanceEvent } from '../../src/modules/integrations/chatwoot-attendance-store.js';
import { probeRequiredRuntimeSchema } from '../../src/db/runtime-schema.js';
import { createAttendanceResumeService } from '../../src/modules/attendance/resume-service.js';
import { createAttendanceResumeWorker } from '../../src/modules/attendance/resume-worker.js';

describe('native handoff durable PostgreSQL state',()=>{
  let db:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{db=await attendanceDatabase();},600000);
  afterAll(async()=>{await db?.dispose();});
  async function voice(t:{org:string;channel:string}) {
    const sourceKey='84721';
    const mediaId=await db.transact(t.org,tx=>registerPendingMedia(tx,t.org,t.channel,{
      source:'META',sourceKey,kind:'audio',fileName:'audio',descriptor:{mediaId:sourceKey},
    }));
    return JSON.stringify({type:'MEDIA',kind:'audio',voice:true,mediaId,fileName:'audio'});
  }
  async function fixture(target:HumanTarget={teamId:4,agentId:null},eligibleAgents=[12]) {
    const t=await seedAttendanceTenant(db.database),binding=randomUUID(),execution=randomUUID(),outbox=randomUUID(),lease=randomUUID();
    await db.database.pool.query(`INSERT INTO flow_features(organization_id,enabled) VALUES($1,true) ON CONFLICT(organization_id) DO UPDATE SET enabled=true`,[t.org]);
    await db.database.pool.query(`UPDATE messaging_channels SET bot_public_id=$2,bot_origin_reference='jrc-automation-v2' WHERE id=$1`,[t.channel,t.automation]);
    await db.database.pool.query(`INSERT INTO automation_bindings(organization_id,id,automation_id,version,channel_id) VALUES($1,$2,$3,1,$4)`,[t.org,binding,t.automation,t.channel]);
    await db.database.pool.query(`INSERT INTO attendance_owners(organization_id,channel_id,integration_id,executor,revision,automation_id,version)
      VALUES($1,$2,$3,'BROKER',1,$4,1)`,[t.org,t.channel,t.integration,t.automation]);
    await db.database.pool.query(`INSERT INTO automation_executions(organization_id,id,automation_id,version,binding_id,channel_id,conversation_id,trigger_event_key,correlation_id,status)
      VALUES($1,$2,$3,1,$4,$5,$6,'synthetic',$7,'HANDOFF')`,[t.org,execution,t.automation,binding,t.channel,t.conversation,randomUUID()]);
    const payload={handoffVersion:1,destination:{integrationId:t.integration,destinationRevision:1,credentialRevision:1,accountId:7,inboxId:9},target};
    await db.database.pool.query(`INSERT INTO automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,payload,status,attempts,lease_token,lease_expires_at)
      VALUES($1,$2,$3,'handoff',1,'HANDOFF',$4,'UNKNOWN',1,$5,now()+interval '3 minutes')`,[t.org,outbox,execution,JSON.stringify(payload),lease]);
    await db.database.pool.query(`INSERT INTO chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
      VALUES($1,$2,$3,41,'synthetic',51)`,[t.org,t.integration,t.conversation]);
    const scope={...t.scope,credentialRevision:1};
    let canonical={id:51,account_id:7,inbox_id:9,status:'pending',updated_at:100,meta:{sender:{id:41},assignee:null as null|{id:number;type:string},assignee_type:null as null|'User'|'AgentBot',team:null as null|{id:number}}};
    await db.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,scope,{conversationId:t.conversation,remoteConversationId:51,canonical}));
    const requests:{path:string;method:string;body:Record<string,unknown>}[]=[];
    let deferredOpening:Record<string,unknown>|null=null,delayOpening:'OPENED'|'ASSIGNMENT_DISPATCHED'|null=null;
    let callback=true,timeout:'open'|'assign'|null=null,beforeOpen:(()=>Promise<void>)|null=null,afterOpen:(()=>Promise<void>)|null=null;
    let teamAutoAssignment=false,teamAssignee:number|null=12,teamMembers=[12],duringTeamMembers:(()=>Promise<void>)|null=null;
    const record=()=>db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,{...canonical,event:'conversation_updated',account:{id:7}}));
    const human=()=>db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,{event:'message_created',id:91,account:{id:7},inbox:{id:9},conversation:{id:51,inbox_id:9},message_type:'outgoing',private:true,sender:{id:12,type:'user'}}));
    const fetch=vi.fn(async(input:URL|string|Request,init?:RequestInit)=>{
      const path=new URL(String(input)).pathname,method=init?.method??'GET',body=typeof init?.body==='string'?JSON.parse(init.body):{};requests.push({path,method,body});
      expect(new URL(String(input)).origin).toBe(`https://${t.org}.example.test`);
      let response:unknown;
      if(delayOpening==='OPENED'&&deferredOpening&&path.endsWith('/profile')){
        await db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,deferredOpening));deferredOpening=null;
      }
      if(path.endsWith('/profile'))response={accounts:[{id:7,role:'administrator'}]};
      else if(path.endsWith('/inboxes/9'))response={id:9,name:'Synthetic',channel_type:'Channel::Api',greeting_enabled:false,enable_auto_assignment:false};
      else if(path.endsWith('/agents'))response=eligibleAgents.map(id=>({id,name:`Synthetic ${id}`,email:`synthetic-${id}@example.test`}));
      else if(path.endsWith('/inbox_members/9'))response={payload:eligibleAgents.map(id=>({id,name:`Synthetic ${id}`,email:`synthetic-${id}@example.test`}))};
      else if(path.endsWith('/teams'))response=[{id:4,name:'Support',account_id:7,allow_auto_assign:teamAutoAssignment}];
      else if(path.endsWith('/teams/4/team_members')){if(duringTeamMembers)await duringTeamMembers();response=teamMembers.map(id=>({id,name:'Synthetic'}));}
      else if(path.endsWith('/labels'))response={payload:[]};
      else if(path.endsWith('/custom_attribute_definitions'))response=[];
      else if(path.endsWith('/agent_bot'))response={agent_bot:null};
      else if(path.endsWith('/conversations/51'))response=canonical;
      else if(path.endsWith('/toggle_status')){
        if(beforeOpen)await beforeOpen();canonical.status=String(body.status);canonical.updated_at++;
        if(callback){if(delayOpening)deferredOpening={...structuredClone(canonical),event:'conversation_updated',account:{id:7}};else await record();}if(afterOpen)await afterOpen();if(timeout==='open')throw new Error('Synthetic timeout');response={};
      }else if(path.endsWith('/assignments')){
        if(delayOpening==='ASSIGNMENT_DISPATCHED'&&deferredOpening){await db.transact(t.org,tx=>recordChatwootAttendanceEvent(tx,scope,deferredOpening));deferredOpening=null;}
        if(Object.hasOwn(body,'team_id')){canonical.meta.team=body.team_id===null?null:{id:Number(body.team_id)};expect(body).not.toHaveProperty('assignee_id');
          if(teamAutoAssignment&&canonical.meta.team&&teamAssignee!==null){canonical.meta.assignee={id:teamAssignee,type:'user'};canonical.meta.assignee_type='User';}}
        else if(body.assignee_id===null){canonical.meta.assignee=null;canonical.meta.assignee_type=null;}
        else {canonical.meta.assignee={id:Number(body.assignee_id),type:'user'};canonical.meta.assignee_type='User';}
        canonical.updated_at++;if(callback)await record();if(timeout==='assign')throw new Error('Synthetic timeout');response={};
      }else throw new Error('Unexpected synthetic request '+path);
      return Response.json(response);
    });
    const client=()=>new ChatwootClient({baseUrl:`https://${t.org}.example.test`,token:'synthetic-only',fetch});
    const attendanceService=createChatwootAttendanceService({transact:db.transact,client});
    const service=(transact:typeof db.transact=db.transact)=>createNativeHandoffService({transact,client,attendanceService});
    const item:OutboxRow={id:outbox,organizationId:t.org,executionId:execution,channelId:t.channel,conversationId:t.conversation,nodeId:'handoff',ordinal:1,kind:'HANDOFF',payload,attempts:1,leaseToken:lease};
    const state=async()=>({operation:(await db.database.pool.query('SELECT * FROM attendance_handoff_operations WHERE organization_id=$1',[t.org])).rows[0],
      outbox:(await db.database.pool.query('SELECT * FROM automation_outbox WHERE id=$1',[outbox])).rows[0],
      session:(await db.database.pool.query('SELECT * FROM attendance_sessions WHERE organization_id=$1',[t.org])).rows[0],
      conversation:(await db.database.pool.query('SELECT mode FROM messaging_conversations WHERE id=$1',[t.conversation])).rows[0]});
    const expire=async()=>{await db.database.pool.query("UPDATE automation_outbox SET lease_expires_at=now()-interval '1 second' WHERE id=$1",[outbox]);await db.database.pool.query("UPDATE attendance_handoff_operations SET next_check_at=now()-interval '1 second' WHERE organization_id=$1",[t.org]);};
    const confirmMirror=async(messageId:string,remoteMessageId:number)=>{
      const leaseToken=randomUUID();
      const job=await db.database.pool.query(`UPDATE integration_jobs SET status='RUNNING',lease_token=$4,lease_expires_at=now()+interval '2 minutes'
        WHERE organization_id=$1 AND integration_id=$2 AND message_id=$3 AND kind='MIRROR_MESSAGE' AND status='PENDING'
        AND dedupe_key IN ('message:'||$3::uuid::text||':SENT','message:'||$3::uuid::text||':DELIVERED') RETURNING id`,
        [t.org,t.integration,messageId,leaseToken]);
      expect(job.rows).toHaveLength(1);
      const jobId=job.rows[0].id;
      const attempt=await db.transact(t.org,tx=>beginChatwootMirrorAttempt(tx,scope,
        {jobId,leaseToken,messageId,conversationId:t.conversation,remoteConversationId:51}));
      await db.transact(t.org,tx=>confirmChatwootMirrorAttempt(tx,scope,{attemptId:attempt.id,remoteMessageId}));
      await db.database.pool.query("UPDATE integration_jobs SET status='SUCCEEDED',lease_token=NULL,lease_expires_at=NULL WHERE organization_id=$1 AND id=$2",[t.org,jobId]);
    };
    return {...t,binding,execution,outbox,item,fetch,service,requests,state,human,expire,canonical,record,confirmMirror,attendanceService,
      setTeamDistribution:(enabled:boolean,agentId:number|null=12)=>{teamAutoAssignment=enabled;teamAssignee=agentId;},
      setTeamMembers:(ids:number[])=>{teamMembers=ids;},
      duringTeamMembers:(fn:()=>Promise<void>)=>{duringTeamMembers=fn;},
      setCallback:(value:boolean)=>{callback=value;},delayOpening:(value:typeof delayOpening)=>{delayOpening=value;},setTimeout:(value:typeof timeout)=>{timeout=value;},beforeOpen:(fn:()=>Promise<void>)=>{beforeOpen=fn;},afterOpen:(fn:()=>Promise<void>)=>{afterOpen=fn;}};
  }
  const oiaPositions=OIA_DEPARTMENTS.flatMap((department,di)=>Array.from({length:department.positions},(_,i)=>({
    key:`${department.id}-${i+1}`,agentId:department.id==='operations-poa'&&i===3?107:100+di*4+i,
  })));
  const oiaCases=(['pt','en'] as const).flatMap(language=>OIA_DEPARTMENTS.flatMap((department,di)=>Array.from({length:department.positions},(_,i)=>({
    language,department:department.id,departmentOption:String(di+1),option:String(i+1),key:`${department.id}-${i+1}`,
  }))));
  it.each(oiaCases)('OIA persisted $language/$department/$option confirms the exact canonical agent and pauses the bot',async route=>{
    const chosen=oiaPositions.find(position=>position.key===route.key)!;
    const t=await fixture({teamId:null,agentId:chosen.agentId},[...new Set(oiaPositions.map(position=>position.agentId))]);
    const destination={integrationId:t.integration,destinationRevision:1,credentialRevision:1,accountId:7,inboxId:9};
    const graph=oiaVisualReconstructionFlow({targets:Object.fromEntries(oiaPositions.map(position=>[position.key,{
      label:`Synthetic ${position.agentId}`,handoff:{handoffVersion:1 as const,destination,target:{teamId:null,agentId:position.agentId}},
    }])),schedule:{timezone:'America/Sao_Paulo',weekly:Array.from({length:7},(_,day)=>({day,start:'00:00',end:'24:00'}))}});
    await db.database.pool.query('DELETE FROM automation_outbox WHERE organization_id=$1',[t.org]);
    await db.database.pool.query('DELETE FROM automation_executions WHERE organization_id=$1',[t.org]);
    await db.database.pool.query('UPDATE automation_versions SET graph=$2,runtime_state_version=2 WHERE organization_id=$1',[t.org,JSON.stringify(graph)]);
    await db.database.pool.query("UPDATE automation_definitions SET lifecycle_status='PUBLISHED',active_version=1,draft_graph=$2 WHERE organization_id=$1",[t.org,JSON.stringify(graph)]);
    const router=createEventRouter({transact:db.transact,enabled:true});
    // Replace the worker at every turn to prove that the database, rather than its memory, owns the cursor.
    const worker=()=>createExecutionService({transact:db.transact,enabled:true});
    const dispatcher=createOutboxDispatcher({transact:db.transact,enabled:true},createAutomationEffectDispatcher({transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:t.service()}));
    const textDispatcher=createOutboxDispatcher({transact:db.transact,enabled:true},createAutomationEffectDispatcher({transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:t.service()}),['SEND_TEXT']);
    const input={channelId:t.channel,conversationId:t.conversation};
    async function syntheticTransport(){
      for(let i=0;i<10;i++){
        const dispatched=await textDispatcher.runOnce(t.org);if(!dispatched.processed)break;
        expect(dispatched.status).toBe('SENT');
        // Explicit synthetic provider receipt: this proves persistence/assignment, not delivery through WhatsApp.
        await db.database.pool.query("UPDATE messaging_messages SET state='SENT' WHERE organization_id=$1 AND source='AUTOMATION'",[t.org]);
        await db.database.pool.query('DELETE FROM messaging_outbox WHERE organization_id=$1',[t.org]);
      }
    }
    for(const [index,text] of ['Oi',route.language==='pt'?'1':'2',route.departmentOption,route.option].entries()){
      await router.route(t.org,{...input,eventKey:`synthetic-oia-${index}`,text});
      expect(await worker().runOnce(t.org)).toMatchObject({status:index===3?'HANDOFF':'WAITING'});
      await syntheticTransport();
    }
    await db.database.pool.query("UPDATE automation_outbox SET available_at=now() WHERE organization_id=$1 AND kind='HANDOFF'",[t.org]);
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'SENT'});
    const execution=(await db.database.pool.query('SELECT state FROM automation_executions WHERE organization_id=$1',[t.org])).rows[0];
    expect(execution.state.variables).toMatchObject({language:route.language,department:route.department,attendant_option:route.option,attendant_position:route.key});
    expect(t.canonical.meta.assignee).toEqual({id:chosen.agentId,type:'user'});
    expect((await t.state()).operation).toMatchObject({state:'APPLIED',phase:'CONFIRMED'});
    expect((await t.state()).conversation.mode).toBe('HUMAN');expect((await t.state()).session.state).toBe('HUMAN_ACTIVE');
    expect(t.requests.filter(r=>r.method==='POST').map(r=>r.path.split('/').at(-1))).toEqual(['toggle_status','assignments']);
    expect(t.requests.find(r=>r.path.endsWith('/assignments'))?.body).toMatchObject({assignee_id:chosen.agentId});
    expect(await router.route(t.org,{...input,eventKey:'synthetic-oia-after-human',text:'Hello'})).toMatchObject({execution:null});
    expect(await worker().runOnce(t.org)).toEqual({processed:false});
  },120000);
  it('cooperates with automatic team distribution and preserves the human callback in the real ledger',async()=>{
    const t=await fixture();t.setTeamDistribution(true);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    const state=await t.state();
    expect(state.operation).toMatchObject({state:'APPLIED',phase:'CONFIRMED'});
    expect(state.session.state).toBe('HUMAN_ACTIVE');expect(state.conversation.mode).toBe('HUMAN');
    expect(t.requests.some(r=>r.path.endsWith('/teams/4/team_members'))).toBe(true);
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
  });
  it('rejects a Meta team with no inbox agent before opening the conversation',async()=>{
    const t=await fixture();
    t.setTeamMembers([99]);
    await expect(t.attendanceService.validateTarget(t.scope,{teamId:4,agentId:null}))
      .rejects.toMatchObject({code:'ATTENDANCE_TEAM_WITHOUT_INBOX_AGENTS'});
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'FAILED',error:'ATTENDANCE_TEAM_WITHOUT_INBOX_AGENTS'});
    expect(t.requests.filter(r=>r.method==='POST')).toEqual([]);
    expect((await t.state()).operation.state).toBe('ACTION_REQUIRED');
  });
  it('does not confirm an actual team assignee who is absent from the authenticated team membership',async()=>{
    const t=await fixture({teamId:4,agentId:null},[12,13]);t.setTeamDistribution(true);t.setTeamMembers([13]);
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    const state=await t.state();expect(state.operation.state).toBe('UNKNOWN');expect(state.session.state).toBe('HUMAN_ACTIVE');
    expect(state.operation.last_error).toBe('ATTENDANCE_AGENT_NOT_IN_TEAM');
  });
  it('does not confirm a competing assignee observed during membership validation',async()=>{
    const t=await fixture();t.setTeamDistribution(true);
    t.duringTeamMembers(async()=>{
      if(t.canonical.meta.team===null)return;
      t.canonical.meta.assignee={id:13,type:'user'};t.canonical.updated_at++;
      await t.record();
    });
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    const state=await t.state();expect(state.operation.state).toBe('UNKNOWN');
    expect(state.operation.last_error).toBe('HANDOFF_HUMAN_CONTROL_CHANGED');
    expect(state.session.state).toBe('HUMAN_ACTIVE');expect(state.conversation.mode).toBe('HUMAN');
    await t.expire();expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'UNKNOWN'});
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
  });
  it('reconciles automatic team distribution after timeout without replaying any mutation',async()=>{
    const t=await fixture();t.setTeamDistribution(true);t.setTimeout('assign');
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    await t.expire();expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'APPLIED'});
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
    expect((await t.state()).session.state).toBe('HUMAN_ACTIVE');
  });
  it('runs a persisted menu journey through the real engine and worker into canonical team handoff with a synthetic transport receipt',async()=>{
    const t=await fixture(),node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
    const graph={nodes:[node('start','start'),node('menu','menu',{text:'Escolha',variable:'choice',options:[{value:'1',label:'Suporte'},{value:'2',label:'Encerrar'}]}),node('name','input',{text:'Qual seu nome?',variable:'nome'}),node('handoff','handoff',t.item.payload),node('end','end')],
      edges:[{id:'start',source:'start',target:'menu',port:'next'},{id:'support',source:'menu',target:'name',port:'option-1'},{id:'capture',source:'name',target:'handoff',port:'next'},{id:'end',source:'menu',target:'end',port:'option-2'}]};
    await db.database.pool.query('DELETE FROM automation_outbox WHERE organization_id=$1',[t.org]);
    await db.database.pool.query('DELETE FROM automation_executions WHERE organization_id=$1',[t.org]);
    await db.database.pool.query('UPDATE automation_versions SET graph=$2,runtime_state_version=2 WHERE organization_id=$1',[t.org,JSON.stringify(graph)]);
    await db.database.pool.query("UPDATE automation_definitions SET lifecycle_status='PUBLISHED',active_version=1,draft_graph=$2 WHERE organization_id=$1",[t.org,JSON.stringify(graph)]);
    const router=createEventRouter({transact:db.transact,enabled:true}),worker=()=>createExecutionService({transact:db.transact,enabled:true});
    const dispatcher=createOutboxDispatcher({transact:db.transact,enabled:true},createAutomationEffectDispatcher({transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:t.service()}));
    const input={channelId:t.channel,conversationId:t.conversation,eventKey:'synthetic-menu-start',text:'Oi'};
    const started=await router.route(t.org,input);expect(started.execution?.id).toBeTruthy();
    expect(await worker().runOnce(t.org)).toMatchObject({status:'WAITING'});
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'SENT'});
    const text=(await db.database.pool.query("SELECT id,content,state FROM messaging_messages WHERE organization_id=$1 AND source='AUTOMATION'",[t.org])).rows[0];
    expect(text).toMatchObject({content:{type:'TEXT',text:'Escolha\n1 - Suporte\n2 - Encerrar'},state:'ACCEPTED'});
    // Silence leaves the persisted wait untouched; an invalid choice only repeats the menu.
    expect(await worker().runOnce(t.org)).toEqual({processed:false});
    expect(await router.route(t.org,{...input,eventKey:'synthetic-menu-invalid',text:'9'})).toMatchObject({resumed:true});
    expect(await worker().runOnce(t.org)).toMatchObject({status:'WAITING'});
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'SENT'});
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(0);
    expect(await router.route(t.org,{...input,eventKey:'synthetic-menu-choice',text:'1'})).toMatchObject({resumed:true});
    expect(await worker().runOnce(t.org)).toMatchObject({status:'WAITING'});
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'SENT'});
    expect(await router.route(t.org,{...input,eventKey:'synthetic-name-capture',text:'Pessoa sintética'})).toMatchObject({resumed:true});
    expect(await worker().runOnce(t.org)).toMatchObject({status:'HANDOFF'});
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'NOT_SENT'});expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(0);
    // The provider is synthetic here. Its persisted successful transport receipt
    // is deliberately separate from the earlier automation enqueue acknowledgment.
    const prior=await db.database.pool.query("UPDATE messaging_messages SET state='SENT' WHERE organization_id=$1 AND source='AUTOMATION' RETURNING id",[t.org]);
    await db.database.pool.query('DELETE FROM messaging_outbox WHERE organization_id=$1',[t.org]);
    for(const [i,row] of prior.rows.entries())await t.confirmMirror(row.id,201+i);
    await db.database.pool.query("UPDATE automation_outbox SET available_at=now() WHERE organization_id=$1 AND kind='HANDOFF'",[t.org]);
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'SENT'});
    const handoff=(await db.database.pool.query("SELECT status,payload,remote_reference FROM automation_outbox WHERE organization_id=$1 AND kind='HANDOFF'",[t.org])).rows[0];
    expect(handoff).toMatchObject({status:'SENT',payload:t.item.payload});expect(handoff.remote_reference).toMatch(/^chatwoot-handoff:/);
    expect((await db.database.pool.query('SELECT mode FROM messaging_conversations WHERE id=$1',[t.conversation])).rows[0].mode).toBe('HUMAN');
    expect(await router.route(t.org,{...input,eventKey:'synthetic-after-handoff',text:'Oi novamente'})).toMatchObject({execution:null});
    expect(await worker().runOnce(t.org)).toEqual({processed:false});expect(await dispatcher.runOnce(t.org)).toEqual({processed:false});
    expect(t.requests.filter(r=>r.method==='POST').map(r=>r.path.split('/').at(-1))).toEqual(['toggle_status','assignments']);
    await t.human();
    const resumeService=createAttendanceResumeService({transact:db.transact}),context=await resumeService.getContext(t.org,t.conversation);
    const actor=(await db.database.pool.query('select user_id from memberships where organization_id=$1',[t.org])).rows[0].user_id;
    const inbound=await db.database.pool.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,direction,source,content,state,created_at)
      VALUES($1,$2,$3,'INCOMING','CONTACT','{"type":"TEXT","text":"Synthetic"}','DELIVERED',now()-interval '24 hours') RETURNING id`,[t.org,t.channel,t.conversation]);
    await expect(resumeService.requestAttendanceResume(t.org,actor,randomUUID(),{conversationId:t.conversation,expectedOwnerRevision:context.ownerRevision,
      expectedControlRevision:context.diagnostic.controlRevision,target:{kind:'MENU',nodeId:'menu'}}))
      .rejects.toMatchObject({code:'CUSTOMER_SERVICE_WINDOW_CLOSED'});
    expect(t.canonical.meta.team).toEqual({id:4});
    expect((await t.state()).conversation.mode).toBe('HUMAN');
    await db.database.pool.query('UPDATE messaging_messages SET created_at=now() WHERE organization_id=$1 AND id=$2',[t.org,inbound.rows[0].id]);
    const resume=await resumeService.requestAttendanceResume(t.org,actor,randomUUID(),{conversationId:t.conversation,expectedOwnerRevision:context.ownerRevision,
      expectedControlRevision:context.diagnostic.controlRevision,target:{kind:'MENU',nodeId:'menu'}});
    const resumeClient=()=>new ChatwootClient({baseUrl:`https://${t.org}.example.test`,token:'synthetic-only',fetch:t.fetch});
    expect(await createAttendanceResumeWorker({transact:db.transact,client:resumeClient}).processAttendanceResume(resume.id,t.org)).toMatchObject({state:'APPLIED'});
    expect(await worker().runOnce(t.org)).toMatchObject({status:'WAITING'});
    expect(await router.route(t.org,{...input,eventKey:'synthetic-new-cycle-choice',text:'2'})).toMatchObject({resumed:true});
    expect(await worker().runOnce(t.org)).toMatchObject({status:'COMPLETED'});
    expect((await db.database.pool.query("SELECT state FROM automation_executions WHERE organization_id=$1 AND status='COMPLETED'",[t.org])).rows[0].state.variables.nome).toBe('Pessoa sintética');
    const sessions=(await db.database.pool.query('select cycle,state from attendance_sessions where organization_id=$1 order by cycle',[t.org])).rows;
    // The engine completes its execution; attendance authority remains active until an explicit closing transition.
    expect(sessions).toEqual([{cycle:1,state:'RESOLVED'},{cycle:2,state:'BOT_ACTIVE'}]);
  });
  it.each([{teamId:4,agentId:null},{teamId:null,agentId:12}])('confirms $teamId/$agentId with real callback transitions and keeps bot paused',async target=>{
    const t=await fixture(target);expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    const state=await t.state();expect(state.operation).toMatchObject({state:'APPLIED',phase:'CONFIRMED'});expect(state.outbox.status).toBe('SENT');
    expect(state.conversation.mode).toBe('HUMAN');expect(state.session.state).toBe(target.agentId?'HUMAN_ACTIVE':'WAITING_HUMAN');
    expect(t.requests.filter(r=>r.method==='POST').map(r=>r.path.split('/').at(-1))).toEqual(['toggle_status','assignments']);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
  });
  it.each(['OPENED','ASSIGNMENT_DISPATCHED'] as const)('accepts delayed unassigned opening callback during %s without losing human protections',async phase=>{
    const t=await fixture();t.delayOpening(phase);expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    expect((await t.state()).operation.state).toBe('APPLIED');expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
  });
  it('pins an existing unassigned attendance session to the actual execution/version without changing its identity',async()=>{
    const t=await fixture(),session=randomUUID();
    await db.database.pool.query(`INSERT INTO attendance_sessions(organization_id,id,channel_id,conversation_id,integration_id,destination_revision,account_id,inbox_id,cycle,state,owner_revision)
      VALUES($1,$2,$3,$4,$5,1,7,9,1,'BOT_ACTIVE',1)`,[t.org,session,t.channel,t.conversation,t.integration]);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    expect((await t.state()).session).toMatchObject({id:session,execution_id:t.execution,automation_id:t.automation,version:1,state:'WAITING_HUMAN'});
  });
  it.each(['credential','destination','inbox'] as const)('pauses stale pinned %s config before any remote call',async changed=>{
    const t=await fixture(),payload=structuredClone(t.item.payload) as {destination:Record<string,unknown>};
    payload.destination[changed==='credential'?'credentialRevision':changed==='destination'?'destinationRevision':'inboxId']=99;
    await db.database.pool.query('UPDATE automation_outbox SET payload=$2 WHERE id=$1',[t.outbox,JSON.stringify(payload)]);
    expect(await t.service().dispatch(t.item)).toEqual({kind:'FAILED',error:'HANDOFF_CONTEXT_CHANGED'});
    const state=await t.state();expect(state.operation.state).toBe('ACTION_REQUIRED');expect(state.outbox.status).toBe('FAILED');expect(state.conversation.mode).toBe('HUMAN');expect(t.fetch).not.toHaveBeenCalled();
  });
  it.each(['INCOMING','OUTGOING'])('waits for the scoped %s mirror before reading the remote handoff revision',async direction=>{
    const t=await fixture(),pool=db.database.pool,message=randomUUID();
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,9].join('/'));
    try{
      await pool.query(`insert into messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state)
        values($1,$2,$3,$4,$5,$6,'{"type":"TEXT","text":"synthetic"}','DELIVERED')`,
        [message,t.org,t.channel,t.conversation,direction,direction==='INCOMING'?'CONTACT':'AUTOMATION']);
      expect((await pool.query("select id from integration_jobs where organization_id=$1 and message_id=$2 and status='PENDING'",[t.org,message])).rowCount).toBeGreaterThan(0);
      const worker=t.service();
      expect(await worker.dispatch(t.item)).toMatchObject({kind:'NOT_SENT',error:'HANDOFF_WAITING_MESSAGE_MIRROR'});
      expect((await t.state()).operation).toBeUndefined();
      expect((await t.state()).conversation.mode).toBe('BOT');expect(t.fetch).not.toHaveBeenCalled();
      await pool.query("update integration_jobs set status='SUCCEEDED' where organization_id=$1 and message_id=$2",[t.org,message]);
      expect(await worker.dispatch(t.item)).toMatchObject({kind:'SENT'});
      expect((await t.state()).operation.state).toBe('APPLIED');
    }finally{vi.unstubAllEnvs();}
  });
  it.each(['other inbox','history','expired'])('limits the wait for message mirrors to live scoped work within the deadline (%s)',async scenario=>{
    const t=await fixture(),pool=db.database.pool,message=randomUUID();
    vi.stubEnv('BRANEF_PERMANENT_REENTRY_SCOPE',[t.org,t.channel,t.integration,7,scenario==='other inbox'?10:9].join('/'));
    try{
      await pool.query(`insert into messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state)
        values($1,$2,$3,$4,'INCOMING','CONTACT','{"type":"TEXT","text":"synthetic"}','DELIVERED')`,
        [message,t.org,t.channel,t.conversation]);
      expect((await pool.query("select id from integration_jobs where organization_id=$1 and message_id=$2 and status='PENDING'",[t.org,message])).rowCount).toBeGreaterThan(0);
      if(scenario==='history')await pool.query(`update integration_jobs set payload=payload||'{"historical":true}'::jsonb where organization_id=$1 and message_id=$2`,[t.org,message]);
      if(scenario==='expired'){
        await pool.query("update automation_outbox set created_at=now()-interval '125 seconds' where organization_id=$1 and id=$2",[t.org,t.item.id]);
        expect(await t.service().dispatch(t.item)).toMatchObject({kind:'FAILED',error:'HANDOFF_MESSAGE_MIRROR_TIMEOUT'});
        expect(t.fetch).not.toHaveBeenCalled();
      }else expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    }finally{vi.unstubAllEnvs();}
  });
  it('waits for actual text transport rather than treating automation enqueue as delivery',async()=>{
    const t=await fixture(),message=randomUUID(),predecessor=randomUUID();
    await db.database.pool.query(`INSERT INTO messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state,idempotency_key,idempotency_body_hash)
      VALUES($1,$2,$3,$4,'OUTGOING','AUTOMATION','{"type":"TEXT","text":"Synthetic"}','ACCEPTED',$5,$6)`,[message,t.org,t.channel,t.conversation,`automation:${predecessor}`,'b'.repeat(64)]);
    await db.database.pool.query(`INSERT INTO automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,status,remote_reference)
      VALUES($1,$2,$3,'text',0,'SEND_TEXT','SENT',$4)`,[t.org,predecessor,t.execution,message]);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'NOT_SENT',error:'HANDOFF_WAITING_MESSAGE_DELIVERY'});
    expect((await t.state()).conversation.mode).toBe('BOT');expect(t.fetch).not.toHaveBeenCalled();
    await db.database.pool.query("UPDATE messaging_messages SET state='SENT' WHERE id=$1",[message]);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'NOT_SENT',error:'HANDOFF_WAITING_MESSAGE_MIRROR'});
    expect(t.requests).toEqual([]);
    await t.confirmMirror(message,201);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
  });
  it('waits for an admitted Meta voice input to appear in the same central before assigning a team',async()=>{
    const t=await fixture(),message=randomUUID();
    await db.database.pool.query(`INSERT INTO messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state)
      VALUES($1,$2,$3,$4,'INCOMING','CONTACT',$5,'DELIVERED')`,
      [message,t.org,t.channel,t.conversation,await voice(t)]);
    await db.database.pool.query(`INSERT INTO automation_events(organization_id,execution_id,event_key,type,status,admitted_at,consumed_at)
      VALUES($1,$2,$3,'MESSAGE','CONSUMED',now(),now())`,[t.org,t.execution,'message:'+message]);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'NOT_SENT',error:'HANDOFF_WAITING_MESSAGE_MIRROR'});
    expect(t.requests).toEqual([]);
    await t.confirmMirror(message,203);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    expect(t.canonical.meta).toMatchObject({team:{id:4},assignee:null});
  });
  it.each([
    ['ACCEPTED','HANDOFF_WAITING_MESSAGE_DELIVERY'],['UNKNOWN','HANDOFF_PREVIOUS_MESSAGE_UNCERTAIN'],
    ['FAILED','HANDOFF_PREVIOUS_MESSAGE_FAILED'],['SENT','HANDOFF_WAITING_MESSAGE_MIRROR'],
  ] as const)('guards team assignment on a %s voice reply, not just the automation receipt',async(state,error)=>{
    const t=await fixture(),message=randomUUID(),effect=randomUUID(),wamid='synthetic-'+randomUUID();
    await db.database.pool.query(`INSERT INTO messaging_messages(id,organization_id,channel_id,conversation_id,direction,source,content,state,
        idempotency_key,idempotency_body_hash,upstream_message_id)
      VALUES($1,$2,$3,$4,'OUTGOING','AUTOMATION',$5,$6,$7,$8,$9)`,
      [message,t.org,t.channel,t.conversation,await voice(t),
        state,'automation-media:'+effect,'b'.repeat(64),state==='SENT'?wamid:null]);
    // A media effect stores the provider reference, whereas SEND_TEXT stores the local UUID.
    await db.database.pool.query(`INSERT INTO automation_outbox(organization_id,id,execution_id,node_id,ordinal,kind,status,remote_reference)
      VALUES($1,$2,$3,'voice',0,'SEND_MEDIA',$4,$5)`,[t.org,effect,t.execution,state==='SENT'?'SENT':'UNKNOWN',state==='SENT'?wamid:null]);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:state==='FAILED'?'FAILED':'NOT_SENT',error});
    expect(t.requests).toEqual([]);
    if(state!=='SENT')return;
    await t.confirmMirror(message,202);
    expect(await t.service().dispatch(t.item)).toMatchObject({kind:'SENT'});
    expect(t.canonical.meta).toMatchObject({team:{id:4},assignee:null});
  });
  it('pauses and fails legacy empty payload without any remote success claim',async()=>{
    const t=await fixture();await db.database.pool.query("UPDATE automation_outbox SET payload='{}' WHERE id=$1",[t.outbox]);
    expect(await t.service().dispatch(t.item)).toEqual({kind:'FAILED',error:'HANDOFF_DESTINATION_REQUIRED_REPUBLISH'});
    expect((await t.state()).operation.state).toBe('ACTION_REQUIRED');expect((await t.state()).conversation.mode).toBe('HUMAN');expect(t.fetch).not.toHaveBeenCalled();
  });
  it.each(['open','assign'] as const)('keeps %s timeout UNKNOWN across restart without blind POST',async phase=>{
    const t=await fixture();t.setTimeout(phase);await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    expect((await t.state()).operation.state).toBe('UNKNOWN');await t.expire();
    expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:phase==='assign'?'APPLIED':'UNKNOWN'});
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(phase==='assign'?2:1);
  });
  it.each([{teamId:4,agentId:null},{teamId:null,agentId:12}])('reconciles exact manually completed $teamId/$agentId after an open timeout using only canonical reads',async target=>{
    const t=await fixture(target);t.setTimeout('open');await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    await t.expire();
    if(target.teamId)t.canonical.meta.team={id:target.teamId};else {t.canonical.meta.assignee={id:target.agentId!,type:'user'};t.canonical.meta.assignee_type='User';}
    t.canonical.updated_at++;await t.record();
    expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'APPLIED'});
    const state=await t.state();expect(state.operation.confirmed_by).toBe('CANONICAL_RECONCILIATION');expect(state.outbox.status).toBe('SENT');
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(1);expect(state.conversation.mode).toBe('HUMAN');
  });
  it('does not repeat either mutation when two workers dispatch the same claimed outbox concurrently',async()=>{
    const t=await fixture();let opened!:()=>void,release!:()=>void;
    const waiting=new Promise<void>(resolve=>{opened=resolve;}),continueOpen=new Promise<void>(resolve=>{release=resolve;});
    t.beforeOpen(async()=>{opened();await continueOpen;});
    const first=t.service().dispatch(t.item);await waiting;
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_RECONCILIATION_REQUIRED');release();
    expect(await first).toMatchObject({kind:'SENT'});expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(2);
    expect((await db.database.pool.query('SELECT id FROM attendance_handoff_operations WHERE organization_id=$1',[t.org])).rowCount).toBe(1);
  });
  it('explicit manual HUMAN to HUMAN action invalidates a handoff already paused by itself',async()=>{
    const t=await fixture();const messaging=createMessagingService({repository:createPostgresMessagingRepository(),runInOrganizationTransaction:db.transact,
      resolveMetaClient:async()=>{throw new Error('UNUSED');},resolveTypebotClient:async()=>{throw new Error('UNUSED');}});
    t.afterOpen(async()=>{expect((await t.state()).conversation.mode).toBe('HUMAN');await messaging.setMode(t.org,t.conversation,'HUMAN');});
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    expect((await t.state()).session.state).toBe('HUMAN_ACTIVE');expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(1);
    await t.expire();expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'UNKNOWN'});
  });
  it('recovers a crash after prepared ledger commit without initiating either remote mutation',async()=>{
    const t=await fixture();await db.transact(t.org,tx=>createPostgresHandoffRepository().prepare(tx,t.item));await t.expire();
    expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'ACTION_REQUIRED'});expect(t.fetch).not.toHaveBeenCalled();
    const state=await t.state();expect(state.outbox.status).toBe('FAILED');expect(state.conversation.mode).toBe('HUMAN');
  });
  it('human callback during HTTP takes channel lock and prevents the subsequent assignment',async()=>{
    const t=await fixture();t.afterOpen(t.human);await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');
    const state=await t.state();expect(state.operation.state).toBe('UNKNOWN');expect(state.session.state).toBe('HUMAN_ACTIVE');
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(1);await t.expire();expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'UNKNOWN'});
  });
  it.each(['credential','owner','cancel','destination'] as const)('blocks a stale %s before the next write',async change=>{
    const t=await fixture();t.afterOpen(async()=>{
      const query=change==='credential'?'UPDATE chatwoot_accounts SET credential_version=credential_version+1 WHERE organization_id=$1':change==='owner'?"UPDATE attendance_owners SET executor='NONE',automation_id=NULL,version=NULL,revision=revision+1 WHERE organization_id=$1":change==='cancel'?"UPDATE automation_executions SET status='CANCELED' WHERE organization_id=$1":"UPDATE chatwoot_destinations SET approval_status='REVOKED' WHERE organization_id=$1";
      await db.database.pool.query(query,[t.org]);
    });
    await expect(t.service().dispatch(t.item)).rejects.toThrow('HANDOFF_REMOTE_OUTCOME_UNKNOWN');expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(1);
    expect((await t.state()).operation.state).toBe('UNKNOWN');
  });
  it('recovers expired claimed HANDOFF without a ledger as actionable paused failure',async()=>{
    const t=await fixture();await t.expire();expect(await t.service().reconcileOnce(t.org)).toMatchObject({state:'ACTION_REQUIRED'});
    const state=await t.state();expect(state.operation.snapshot).toBeNull();expect(state.outbox.status).toBe('FAILED');expect(state.conversation.mode).toBe('HUMAN');expect(t.fetch).not.toHaveBeenCalled();
  });
  it('isolates two companies with the same numeric remote IDs and rejects forged tenant scope',async()=>{
    const a=await fixture(),b=await fixture();expect(await a.service().dispatch(a.item)).toMatchObject({kind:'SENT'});
    expect((await db.transact(b.org,tx=>tx.query('SELECT * FROM attendance_handoff_operations WHERE outbox_id=$1',[a.outbox]))).rows).toEqual([]);
    await expect(b.service().dispatch({...a.item,organizationId:b.org})).rejects.toThrow('CHANNEL_NOT_FOUND');
    expect(b.fetch).not.toHaveBeenCalled();expect((await b.state()).conversation.mode).toBe('BOT');
    await expect(db.transact(b.org,tx=>tx.query(`INSERT INTO attendance_handoff_operations(organization_id,outbox_id,execution_id,channel_id,conversation_id,lease_token,state)
      VALUES($1,$2,$3,$4,$5,$6,'ACTION_REQUIRED')`,[b.org,a.outbox,a.execution,b.channel,b.conversation,randomUUID()]))).rejects.toMatchObject({code:'23503'});
  });
  it('keeps UNKNOWN operations in lifecycle pending accounting and required RLS readiness',async()=>{
    const t=await fixture();t.setTimeout('open');await expect(t.service().dispatch(t.item)).rejects.toThrow();
    expect(await probeRequiredRuntimeSchema(sql=>db.database.pool.query(sql))).toBe(true);
    expect((await db.database.pool.query('SELECT lifecycle_pending_count($1,NULL,NULL) AS count',[t.org])).rows[0].count).not.toBe('0');
    const client=await db.database.pool.connect();try{await client.query('BEGIN');await client.query('ALTER TABLE attendance_handoff_operations NO FORCE ROW LEVEL SECURITY');
      expect(await probeRequiredRuntimeSchema(sql=>client.query(sql))).toBe(false);
    }finally{await client.query('ROLLBACK');client.release();}
  });

  it('recognizes only the committed central ledger and exact receipt without another remote mutation',async()=>{
    const t=await fixture(),repository=createPostgresAutomationRepository();
    const result=await t.service().dispatch(t.item);
    expect(result.kind).toBe('SENT');
    if(result.kind!=='SENT'||!result.remoteReference)throw Error('Expected synthetic handoff receipt');
    const terminal={status:'SENT' as const,remoteReference:result.remoteReference};
    const before=await t.state(),posts=t.requests.filter(r=>r.method==='POST').length;
    await db.transact(t.org,async tx=>{
      expect(await repository.hasCommittedHandoffResult(tx,t.item,terminal)).toBe(true);
      expect(await repository.hasCommittedHandoffResult(tx,{...t.item,leaseToken:randomUUID()},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,{...t.item,nodeId:'another-node'},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,t.item,{status:'SENT',remoteReference:'chatwoot-handoff:'+randomUUID()})).toBe(false);
    });
    expect(await t.state()).toEqual(before);
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(posts);
  });
  it('reports an already failed central handoff only with its matching ACTION_REQUIRED ledger',async()=>{
    const t=await fixture(),repository=createPostgresAutomationRepository();
    await db.database.pool.query("UPDATE automation_outbox SET payload='{}',status='PENDING',lease_token=NULL,lease_expires_at=NULL WHERE id=$1",[t.outbox]);
    const dispatcher=createOutboxDispatcher({transact:db.transact,repository,enabled:true},createAutomationEffectDispatcher({transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:t.service()}));
    expect(await dispatcher.runOnce(t.org)).toMatchObject({processed:true,status:'FAILED'});
    const before=await t.state(),terminal={status:'FAILED' as const,error:'HANDOFF_DESTINATION_REQUIRED_REPUBLISH'};
    const claimed={...t.item,payload:{},leaseToken:before.operation.lease_token};
    await db.transact(t.org,async tx=>{
      expect(await repository.hasCommittedHandoffResult(tx,claimed,terminal)).toBe(true);
      expect(await repository.hasCommittedHandoffResult(tx,{...claimed,leaseToken:randomUUID()},terminal)).toBe(false);
      expect(await repository.hasCommittedHandoffResult(tx,claimed,{status:'FAILED',error:'DIFFERENT_ERROR'})).toBe(false);
    });
    expect(await t.state()).toEqual(before);expect(t.fetch).not.toHaveBeenCalled();
    expect(await dispatcher.runOnce(t.org)).toEqual({processed:false});
  });

  it('recognizes a proven pre-HTTP failure after the opening phase commit acknowledgment is lost',async()=>{
    const t=await fixture(),repository=createPostgresAutomationRepository();
    await db.database.pool.query("UPDATE automation_outbox SET status='PENDING',lease_token=NULL,lease_expires_at=NULL WHERE id=$1",[t.outbox]);
    let lostAcknowledgment=false;
    const loseOpeningCommitAck:typeof db.transact=async(org,work)=>{
      const value=await db.transact(org,work);
      if(!lostAcknowledgment){
        const row=(await db.database.pool.query('SELECT phase FROM attendance_handoff_operations WHERE organization_id=$1 AND outbox_id=$2',[t.org,t.outbox])).rows[0];
        if(row?.phase==='OPEN_DISPATCHED'){
          lostAcknowledgment=true;throw Error('SYNTHETIC_COMMIT_ACK_LOST');
        }
      }
      return value;
    };
    const dispatcher=createOutboxDispatcher({transact:db.transact,repository,enabled:true},createAutomationEffectDispatcher({transact:db.transact,messaging:createPostgresMessagingRepository(),handoff:t.service(loseOpeningCommitAck)}));
    expect(await dispatcher.runOnce(t.org)).toMatchObject({status:'FAILED'});
    const state=await t.state();
    expect(lostAcknowledgment).toBe(true);
    expect(state.operation).toMatchObject({state:'ACTION_REQUIRED',phase:'OPEN_DISPATCHED',last_error:'SYNTHETIC_COMMIT_ACK_LOST'});
    expect(state.outbox).toMatchObject({status:'FAILED',last_error:'SYNTHETIC_COMMIT_ACK_LOST',remote_reference:null});
    expect(t.requests.filter(r=>r.method==='POST')).toHaveLength(0);
    expect(await dispatcher.runOnce(t.org)).toEqual({processed:false});
  });
});
