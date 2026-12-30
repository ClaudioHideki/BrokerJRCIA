import {randomUUID} from 'node:crypto';
import {afterAll,afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {AUTOMATION_ORIGIN} from '@jrc/contracts';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createAutomationService,createEventRouter,createExecutionService} from '../../src/modules/automations/service.js';
import {createPostgresAutomationRepository} from '../../src/modules/automations/repository.js';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';

const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,data,position:{x:0,y:0}});
const edge=(source:string,target:string,port='next')=>({id:source+port,source,target,port});
const graph={nodes:[
  node('start','start',{entryConfigVersion:1,trigger:'MESSAGE_RECEIVED',reentry:'ALWAYS',audioInputVersion:1,audioReplyMode:'MATCH'}),
  node('question','input',{inputConfigVersion:2,inputType:'text',variable:'subject',text:'Qual o assunto?',maxAttempts:2}),
  node('end','end'),
],edges:[edge('start','question'),edge('question','end'),edge('question','end','exhausted')]};

describe('Jade voice media admission',()=>{
  let lab:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{lab=await attendanceDatabase();},60000);
  afterAll(async()=>{await lab?.dispose();});
  afterEach(()=>vi.unstubAllEnvs());
  async function setup(reply=false){
    const t=await seedAttendanceTenant(lab.database,false);
    const db=lab.database.pool;
    await db.query('insert into flow_features(organization_id,enabled) values($1,true)',[t.org]);
    const options={transact:lab.transact,enabled:true};
    const service=createAutomationService(options);
    const draft=await service.create(t.org,{name:'Synthetic voice',graph});
    await service.publish(t.org,draft.id,draft.draft.revision);
    await service.bind(t.org,draft.id,{channelId:t.channel});
    await db.query("update messaging_conversations set mode='BOT',bot_public_id=$3,bot_origin_reference=$4 where organization_id=$1 and id=$2",
      [t.org,t.conversation,draft.id,AUTOMATION_ORIGIN]);
    const scope={organizationId:t.org,channelId:t.channel,automationId:draft.id,version:1,
      credentialId:randomUUID(),credentialRevision:1,inputNodes:['question'],replyNodes:['question'],maxMonthlyCalls:20};
    vi.stubEnv('JADE_VOICE_SCOPE_JSON',JSON.stringify(scope));
    const router=createEventRouter(options),worker=createExecutionService(options);
    const address={channelId:t.channel,conversationId:t.conversation};
    if(reply){
      await router.route(t.org,{...address,eventKey:randomUUID(),text:'Olá'});
      expect(await worker.runOnce(t.org)).toMatchObject({status:'WAITING'});
    }
    const mediaId=randomUUID(),messageId=randomUUID();
    await db.query("insert into messaging_media(id,organization_id,channel_id,source,source_key,kind,file_name,descriptor,created_at) values($1,$2,$3,'META',$4,'audio','voice.ogg','{}',now()-interval '3 seconds')",
      [mediaId,t.org,t.channel,randomUUID()]);
    await lab.transact(t.org,tx=>createPostgresMessagingRepository().recordIncoming(tx,{
      ...address,id:messageId,organizationId:t.org,webhookEventKey:messageId,upstreamMessageId:messageId,
      content:{type:'MEDIA',mediaId,kind:'audio',fileName:'voice.ogg',voice:true},
    }));
    const event={...address,eventKey:'message:'+messageId,text:'',mediaMessageId:messageId};
    const routed=await router.route(t.org,event);
    expect(routed.execution?.status).toBe('QUEUED');
    const executionId=routed.execution!.id;
    const state=async()=>(await db.query('select status,attempts,lease_token,lease_expires_at,input,state from automation_executions where organization_id=$1 and id=$2',[t.org,executionId])).rows[0];
    const claim=()=>lab.transact(t.org,tx=>createPostgresAutomationRepository().claimExecution(tx,t.org,randomUUID(),120000));
    return {...t,mediaId,executionId,claim,scope,router,worker,state,event,db};
  }
  it.each([false,true])('waits without a lease and consumes a delayed recording once (answer=%s)',async reply=>{
    const t=await setup(reply);
    const original=await t.state();
    if(reply)expect(original.input.jadeAudioWait).toEqual(original.state.waiting.waitId);
    expect(await t.router.route(t.org,t.event)).toMatchObject({duplicate:true});
    expect(await Promise.all([t.claim(),t.claim()])).toEqual([null,null]);
    expect(await t.state()).toEqual(original);
    await t.db.query("update messaging_media set status='READY',encrypted_data='synthetic',byte_size=10,sha256=repeat('a',64),mime_type='audio/ogg' where id=$1",[t.mediaId]);
    const prepareInput=vi.fn(async()=>({validate:async()=>'Preciso de suporte'}));
    const voice={scope:t.scope,prepareInput,prepareReply:async()=>undefined};
    const turns=await Promise.all([t.worker.runOnce(t.org,voice),t.worker.runOnce(t.org,voice)]);
    expect(turns.filter(turn=>turn.processed)).toHaveLength(1);
    expect(prepareInput).toHaveBeenCalledOnce();
    expect(await t.state()).toMatchObject({attempts:original.attempts+1,status:reply?'COMPLETED':'WAITING',
      state:{variables:{[reply?'subject':'message']:'Preciso de suporte'}}});
  });
  it('allows a later text conversation, then takes the expired audio for text recovery',async()=>{
    const t=await setup(true);
    const contact=(await t.db.query("insert into messaging_contacts(organization_id,external_id) values($1,'synthetic-alt') returning id",[t.org])).rows[0];
    const thread=(await t.db.query("insert into messaging_conversations(organization_id,channel_id,contact_id,mode) values($1,$2,$3,'BOT') returning id",[t.org,t.channel,contact.id])).rows[0];
    const next=await t.router.route(t.org,{channelId:t.channel,conversationId:thread.id,eventKey:randomUUID(),text:'Olá'});
    expect(await t.claim()).toMatchObject({id:next.execution!.id});
    await t.db.query("update messaging_media set created_at=now()-interval '13 seconds' where id=$1",[t.mediaId]);
    const {state}=await t.state();
    const turn=await t.worker.runOnce(t.org,{scope:t.scope,prepareInput:async()=>({validate:async()=>null}),prepareReply:async()=>undefined});
    expect(turn).toMatchObject({executionId:t.executionId,status:'WAITING'});
    const after=await t.state();
    expect(after.state.waiting.waitId).not.toBe(state.waiting.waitId);
    expect(after.state.waiting.invalidAttempts).toBe(0);
  });
  it('never defers a different pilot version or a terminal media failure',async()=>{
    const t=await setup();
    vi.stubEnv('JADE_VOICE_SCOPE_JSON',JSON.stringify({...t.scope,version:2}));
    expect(await t.claim()).toMatchObject({id:t.executionId});
    const failed=await setup();
    await failed.db.query("update messaging_media set status='FAILED' where id=$1",[failed.mediaId]);
    expect(await failed.claim()).toMatchObject({id:failed.executionId});
  });
});
