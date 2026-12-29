import {randomUUID} from 'node:crypto';
import {afterAll,afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createCredentialService,createCredentialVault} from '../../src/modules/automation-integrations/credentials.js';
import {createAgentAuthorityCheck,createN8nAgentGuard} from '../../src/modules/automations/n8n-agent-guard.js';
import {createAutomationHttpEffectDispatcher} from '../../src/modules/automations/http-effect.js';
import {createAutomationService,createEventRouter,createExecutionService,createOutboxDispatcher} from '../../src/modules/automations/service.js';
import {initializeChatwootAttendanceMap} from '../../src/modules/integrations/chatwoot-attendance-store.js';

const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
const edge=(source:string,target:string,port='next')=>({id:source+'-'+port,source,target,port});
const origin='https://synthetic.example';
const url=origin+'/webhook-test/synthetic';

describe('n8n test conversation with durable HTTP reservation',()=>{
  let lab:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{lab=await attendanceDatabase()},180000);
  afterAll(async()=>{await lab?.dispose()});
  afterEach(()=>{vi.unstubAllEnvs()});
  async function setup(agent=true){
    const t=await seedAttendanceTenant(lab.database);
    const pool=lab.database.pool;
    await pool.query('insert into flow_features(organization_id,enabled) values($1,true)',[t.org]);
    const vault=createCredentialVault(JSON.stringify({'1':Buffer.alloc(32,12).toString('base64')}));
    const options={transact:lab.transact,enabled:true};
    const credentials=createCredentialService({transact:lab.transact,vault});
    const key=await credentials.create(t.org,{name:'Synthetic agent',type:'BEARER',secret:{token:'synthetic'},metadata:{}});
    await credentials.updateHttpPolicy(t.org,key.id,{revision:1,allowedOrigins:[origin]});
    const graph={nodes:[node('start','start'),node('agent','http',{
      httpConfigVersion:2,method:'POST',url,...(agent?{requestProfile:'N8N_AGENT_HML'}:{}),credentialId:key.id,credentialRevision:2,
      queryParameters:{},headers:{},bodyJson:JSON.stringify({operacao:'AGENT',texto:'{{message}}'}),
      target:'agentStatus',timeoutMs:8000,retryAttempts:0,maxResponseBytes:32768,responseMode:'selected',
      responseFields:['kind','texto','complemento','setor','grupo'].map(path=>({path,target:'out_'+path})),
    }),node('done','end')],edges:[edge('start','agent'),...['success','client_error','server_error','timeout','unknown']
      .map(port=>edge('agent','done',port))]};
    const service=createAutomationService(options);
    const draft=await service.create(t.org,{name:'Synthetic agent',graph});
    const grant={...t.scope,conversationId:t.conversation,automationId:draft.id,version:1,nodeId:'agent',
      credentialId:key.id,credentialRevision:2,url,tenantId:'demo',workflowId:'test',profileId:'synthetic',groups:[],routes:[]};
    vi.stubEnv('FLOW_N8N_AGENT_LAB_JSON',undefined);
    if(agent){
      await expect(service.publish(t.org,draft.id,draft.draft.revision)).rejects.toThrow('AUTOMATION_AGENT_LAB_REQUIRED');
      vi.stubEnv('FLOW_N8N_AGENT_LAB_JSON',JSON.stringify([grant]));
    }
    await service.publish(t.org,draft.id,draft.draft.revision);
    if(agent)await expect(service.bind(t.org,draft.id,{channelId:randomUUID()})).rejects.toThrow('AUTOMATION_AGENT_LAB_REQUIRED');
    await service.bind(t.org,draft.id,{channelId:t.channel});
    await pool.query("update messaging_conversations set mode='BOT' where organization_id=$1 and id=$2",[t.org,t.conversation]);
    await pool.query(`insert into chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
      values($1,$2,$3,41,'synthetic',51)`,[t.org,t.integration,t.conversation]);
    await lab.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,{...t.scope,credentialRevision:1},{
      conversationId:t.conversation,remoteConversationId:51,canonical:{id:51,account_id:7,inbox_id:9,status:'pending',
        updated_at:100,meta:{sender:{id:41},assignee:null,assignee_type:null,team:null}}}));
    const event={eventKey:randomUUID(),channelId:t.channel,conversationId:t.conversation,text:'LAB'};
    const input=createEventRouter(options);
    const initial=await input.route(t.org,event);
    expect(initial.execution?.id).toBeTruthy();
    await input.route(t.org,event);
    const executor=createExecutionService(options);
    expect(await executor.runOnce(t.org)).toMatchObject({status:'WAITING'});
    const calls=vi.fn();
    const run=(change={},during?:()=>Promise<void>)=>{
      const agentGuard=createN8nAgentGuard(JSON.stringify([{...grant,...change}]),createAgentAuthorityCheck(lab.transact));
      const effect=createAutomationHttpEffectDispatcher({agentGuard,audit:async()=>{},resolveCredential:credentials.resolve,
        request:async req=>{
          const data=JSON.parse(String(req.body));
          calls(data);
          await during?.();
          const body=JSON.stringify({message_id:data.message_id,conversation_id:data.conversation_id,tenant_id:'demo',
            ok_ligo:'SIM',acao:'RESPONDER',mensagem:'Recebido',tem_mensagem_2:'NAO',ignorar_ligo:'NAO',
            transferir_ligo:'NAO',encerrar_ligo:'NAO',estado_conversa:'BOT_ACTIVE',handoff_status:'NONE'});
          return {body,status:200,outcome:'success',bytes:body.length,headers:{}};
        }});
      return createOutboxDispatcher(options,effect,['IO_HTTP']).runOnce(t.org);
    };
    const states=async()=>(await pool.query(`select o.status,w.status as wait from automation_outbox o
      join automation_waits w using(organization_id,execution_id) where o.organization_id=$1`,[t.org])).rows;
    const diagnostic=async()=>(await pool.query(
      'select last_error from automation_outbox where organization_id=$1',[t.org])).rows[0]?.last_error;
    const manual=(eventKey:string)=>executor.resume(t.org,initial.execution!.id,eventKey,{eventType:'RESUME',text:'LAB'});
    return {run,calls,states,t,executor,diagnostic,manual};
  }
  it('rejects a manual resume before and during dispatch, even with the exact event key, then accepts the receipt',async()=>{
    const {run,calls,states,t,executor,manual}=await setup();
    await expect(manual(randomUUID())).rejects.toThrow('AUTOMATION_EXECUTION_NOT_RESUMABLE');
    expect(await states()).toEqual([{status:'PENDING',wait:'WAITING'}]);
    const result=await run({},async()=>{
      await expect(manual('io:'+calls.mock.calls[0]![0].message_id)).rejects.toThrow('AUTOMATION_EXECUTION_NOT_RESUMABLE');
      expect(await states()).toEqual([{status:'UNKNOWN',wait:'WAITING'}]);
    });
    expect(result).toMatchObject({status:'SENT'});
    expect(calls).toHaveBeenCalledTimes(1);
    expect(await states()).toEqual([{status:'SENT',wait:'RESUMED'}]);
    expect(await executor.runOnce(t.org)).toMatchObject({status:'COMPLETED'});
  });
  it('keeps the existing manual resume of a generic HTTP v2 wait on the same node and URL',async()=>{
    const {manual,states}=await setup(false);
    await expect(manual(randomUUID())).resolves.toEqual({ok:true});
    expect(await states()).toEqual([{status:'PENDING',wait:'RESUMED'}]);
  });
  it('allows one correlated receipt across repeated input and racing workers',async()=>{
    const {run,calls,states,t,executor}=await setup();
    const results=await Promise.all([run(),run()]);
    expect(results).toContainEqual(expect.objectContaining({status:'SENT'}));
    expect(calls).toHaveBeenCalledTimes(1);
    expect(calls.mock.calls[0]![0]).toMatchObject({mensagem:'LAB',conversation_id:t.conversation});
    expect(await states()).toEqual([{status:'SENT',wait:'RESUMED'}]);
    expect(await executor.runOnce(t.org)).toMatchObject({status:'COMPLETED'});
  });
  it('denies the wrong inbox before sending and never replays',async()=>{
    const {run,calls,states,manual}=await setup();
    expect(await run({inboxId:10})).toMatchObject({status:'UNKNOWN'});
    await expect(manual(randomUUID())).rejects.toThrow('AUTOMATION_EXECUTION_NOT_RESUMABLE');
    expect(await run()).toMatchObject({processed:false});
    expect(calls).not.toHaveBeenCalled();
    expect(await states()).toEqual([{status:'UNKNOWN',wait:'WAITING'}]);
  });
  it.each(['human','credential','binding'])('retains a diagnostic for a change to %s while awaiting the webhook',async change=>{
    const {run,calls,states,t,diagnostic}=await setup();
    const result=await run({},async()=>{
      if(change==='human')await lab.database.pool.query(
        "update messaging_conversations set mode='HUMAN' where organization_id=$1 and id=$2",[t.org,t.conversation]);
      if(change==='credential')await lab.database.pool.query(
        'update automation_credentials set revision=revision+1 where organization_id=$1',[t.org]);
      if(change==='binding')await lab.database.pool.query(
        "update automation_bindings set status='PAUSED' where organization_id=$1",[t.org]);
    });
    expect(result).toMatchObject({status:'UNKNOWN'});
    expect(await diagnostic()).toBe('AUTOMATION_AGENT_AUTHORITY_CHANGED');
    expect(await states()).toEqual([{status:'UNKNOWN',wait:'WAITING'}]);
    expect(await run()).toMatchObject({processed:false});
    expect(calls).toHaveBeenCalledTimes(1);
  });
});
