import {randomBytes,randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createAutomationService,createEventRouter,createOutboxDispatcher} from '../../src/modules/automations/service.js';
import {initializeChatwootAttendanceMap} from '../../src/modules/integrations/chatwoot-attendance-store.js';
import {signCoreGrant} from '../../src/modules/jade-identity/core-grants.js';
import {createJadeBridge} from '../../src/modules/automations/jade-native-bridge.js';

describe('Jade | execução vinculada ao formulário',()=>{
 let lab:Awaited<ReturnType<typeof attendanceDatabase>>;
 beforeAll(async()=>{lab=await attendanceDatabase()},180000);
 afterAll(async()=>{await lab?.dispose()});
 async function setup(purpose='SUPPORT',direct=false,access=true){
  const t=await seedAttendanceTenant(lab.database),pool=lab.database.pool;
  const options={transact:lab.transact,enabled:true};
  const sender='5511'+'9'.repeat(9),customerRef=randomUUID(),document=direct?'11222333'+'000181':'123456789'+'09';
  const profiles=Object.fromEntries(['IDENTIFY','VERIFY','BTV_FIND_CLIENT','BTV_GET_CLIENT_CONTEXT','BTV_SECOND_COPY',
   'KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE','KSYS_CREATE_TICKET'].map(key=>[key,
   {credentialId:randomUUID(),credentialRevision:1,url:'https://erp.example.test/'+key}]));
  await pool.query('insert into flow_features(organization_id,enabled) values($1,true)',[t.org]);
  const service=createAutomationService(options);
  const draft=await service.create(t.org,{name:'Synthetic',graph:{
   nodes:['start','end'].map((id,x)=>({id,type:id,label:id,position:{x,y:0},data:{}})),
   edges:[{id:'edge',source:'start',target:'end',port:'next'}]}});
  await service.publish(t.org,draft.id,draft.draft.revision);
  await service.bind(t.org,draft.id,{channelId:t.channel});
  await pool.query("update messaging_contacts set external_id=$2 where organization_id=$1",[t.org,sender]);
  await pool.query("update messaging_conversations set mode='BOT' where organization_id=$1 and id=$2",[t.org,t.conversation]);
  await pool.query(`insert into chatwoot_conversations(organization_id,integration_id,conversation_id,contact_id,source_id,remote_conversation_id)
    values($1,$2,$3,41,'synthetic',51)`,[t.org,t.integration,t.conversation]);
  await lab.transact(t.org,tx=>initializeChatwootAttendanceMap(tx,{...t.scope,credentialRevision:1},{
    conversationId:t.conversation,remoteConversationId:51,canonical:{id:51,account_id:7,inbox_id:9,status:'pending',
      updated_at:100,meta:{sender:{id:41},assignee:null,assignee_type:null,team:null}}}));
  const event={eventKey:randomUUID(),channelId:t.channel,conversationId:t.conversation,text:'LAB'};
  const initial=await createEventRouter(options).route(t.org,event);
  const id=initial.execution!.id;
  const calls:string[]=[];
  const secret=randomBytes(32);
  const common={organizationId:t.org,credentialRevision:1,credentialId:randomUUID()};
  const origin='https://erp.example.test';
  const directProfiles={driver:'CORE_V1',btv:{...common,origin,documentOrigin:'https://redemption.example.test',mode:'EXECUTE',
    documentField:'cadastro',billingField:'permitido'},ksys:{...common,baseUrl:origin+'/php-helpdesk'}};
  const grantKey=randomBytes(32);
  const binding=signCoreGrant({organizationId:t.org,channelId:t.channel,conversationId:t.conversation,executionId:id,
   purpose:purpose==='SUPPORT'?'SUPPORT':'BILLING',btv:'28',ksys:'17',verifiedAt:Date.now(),billingAuthorized:true},grantKey);
  const bridge=createJadeBridge({JADE_IDENTITY_KEY:secret.toString('base64'),...(access?{JADE_CORE_GRANT_KEY:grantKey.toString('base64')}:{}),
    JADE_NATIVE_CONFIG_JSON:JSON.stringify({...t.scope,automationId:draft.id,version:1,profiles:direct?directProfiles:profiles,
      publicOrigin:'https://broker.example.test',documentOrigin:'https://redemption.example.test'})},{transact:lab.transact,readGrants:async()=>JSON.stringify([binding]),
    resolveCredential:async()=>({revision:1,type:'BEARER',secret:{token:randomBytes(16).toString('hex')},metadata:{allowedOrigins:['https://erp.example.test']}}),
    saveDocument:async(execution,url)=>execution===id&&url==='https://redemption.example.test/pedido/opaco'?'A'.repeat(43):null,
    async request(req){
     if(direct){
      const {pathname}=new URL(req.url);
      calls.push(req.method+' '+pathname);
      const body=JSON.stringify(pathname==='/cliente'?[{codcliente:28,cadastro:document,permitido:true}]:
       pathname==='/cobrancas'?[{codcliente:28,codcobranca:92,aberta:true}]:
        pathname==='/cobranca/segundaVia'?{codcliente:28,codcobranca:92,link_boleto:'https://redemption.example.test/pedido/opaco'}:null);
      return {body,status:200,outcome:'success',bytes:body.length,headers:{}};
     }
     const {version,organizationId,requestId,operation}=JSON.parse(req.body!);
     calls.push(operation);
     const body=JSON.stringify({version,organizationId,requestId,operation,customerRef,
       ...(['IDENTIFY','VERIFY'].includes(operation)?{unique:true,authorized:true,registeredSender:sender,billingAuthorized:true}:
        operation==='KSYS_CHECK_TICKET_DUPLICATE'?{duplicate:false}:
        operation==='BTV_GET_CLIENT_CONTEXT'?{chargeRefs:['charge'],billingAuthorized:true}:
        operation==='BTV_SECOND_COPY'?{chargeRef:'charge',confirmed:true,reference:'opaque_code'}:
        operation==='KSYS_CREATE_TICKET'?{confirmed:true,reference:'ticket'}:{found:true}),
       ...(operation==='VERIFY'?{registeredDocument:document,documentVerified:true}:{})});
     return {body,status:200,outcome:'success',bytes:body.length,headers:{}};
    }})!;
  const read=async()=>(await pool.query('SELECT status,input FROM automation_executions WHERE organization_id=$1 AND id=$2',[t.org,id])).rows[0];
  // Drive the actual outbox claim, dispatch, recheck and settle around synthetic Flow waits.
  let ordinal=0;
  async function wait(node:string,operation:string){
   const state={automationId:draft.id,version:1,variables:{setor:purpose,pedido:'ajuda'},waiting:{kind:'IO',nodeId:node},nodeId:node};
   const params=[t.org,id,node,JSON.stringify(state)];
   await pool.query("UPDATE automation_executions SET status='WAITING',current_node_id=$3,state=$4 WHERE organization_id=$1 AND id=$2",params);
   await pool.query("INSERT INTO automation_waits(organization_id,execution_id,node_id,kind,state) VALUES($1,$2,$3,'IO',$4)",params);
   await pool.query("INSERT INTO automation_outbox(organization_id,execution_id,node_id,kind,payload,ordinal) VALUES($1,$2,$3,'IO_HTTP',$4,$5)",
    [t.org,id,node,JSON.stringify({jadeConfigVersion:1,operation}),ordinal++]);
   return createOutboxDispatcher(options,bridge,['IO_HTTP']).runOnce(t.org);
  }
  async function confirm(node:string){
   const mid=randomUUID();
   await pool.query("INSERT INTO automation_outbox(organization_id,execution_id,node_id,kind,payload,ordinal,status) VALUES($1,$2,$3,'SEND_TEXT','{}',$4,'SENT')",[t.org,id,node,ordinal++]);
   await pool.query(`INSERT INTO messaging_messages(organization_id,channel_id,conversation_id,id,direction,source,content,state,upstream_message_id)
     VALUES($1,$2,$3,$4,'INCOMING','CONTACT','{"type":"TEXT","text":"sim"}','DELIVERED',$5)`,[t.org,t.channel,t.conversation,mid,randomUUID()]);
   await pool.query("UPDATE automation_executions SET input=$3 WHERE organization_id=$1 AND id=$2",[t.org,id,JSON.stringify({messageId:mid,eventType:'MESSAGE',text:'sim'})]);
  }
  return {id,t,pool,bridge,wait,read,calls,document,confirm};
 }
 it('emite uma vez, retoma a mesma execução uma vez, confere pendências e recusa escrita sem confirmação',async()=>{
  const h=await setup();
  expect(await h.wait('issue_identity','ISSUE')).toMatchObject({status:'SENT'});
  const issued=await h.read();
  expect(issued).toMatchObject({status:'QUEUED',input:{outcome:'success'}});
  const post={token:new URL(issued.input.output).hash.slice(1),document:h.document};
  expect(await h.wait('wait_identity','WAIT')).toMatchObject({status:'SENT'});
  expect((await h.read()).status).toBe('WAITING');
  expect(await h.bridge.service.submit(post)).toBe(true);
  expect(await h.bridge.service.submit(post)).toBe(false);
  expect(await h.read()).toMatchObject({status:'QUEUED',input:{output:'VERIFIED'}});
  expect(await h.wait('support_lookup','CHECK_TICKET')).toMatchObject({status:'SENT'});
  expect(await h.read()).toMatchObject({status:'QUEUED',input:{output:'CLEAR'}});
  expect(await h.wait('support_write','CREATE_TICKET')).toMatchObject({status:'UNKNOWN'});
  expect(h.calls).toEqual(['IDENTIFY','VERIFY','KSYS_FIND_CLIENT','KSYS_CHECK_TICKET_DUPLICATE']);
 });
 it.each(['SUPPORT','BILLING'])('usa confirmação do remetente e o recibo do fornecedor apenas uma vez em %s',async purpose=>{
   const h=await setup(purpose),support=purpose==='SUPPORT';
   const sector=support?'support':'billing';
   await h.wait('issue_identity','ISSUE');
   const post={token:new URL((await h.read()).input.output).hash.slice(1),document:h.document};
   await h.wait('wait_identity','WAIT');
   expect(await h.bridge.service.submit(post)).toBe(true);
   await h.wait(sector+'_lookup',support?'CHECK_TICKET':'CHECK_BILLING');
   expect(await h.read()).toMatchObject({status:'QUEUED',input:{output:'CLEAR'}});
   await h.confirm(sector+'_confirm');
   expect(await h.wait(sector+'_write',support?'CREATE_TICKET':'SECOND_COPY')).toMatchObject({status:'SENT'});
   expect((await h.read()).input.output).toContain(support?'ticket':'https://redemption.example.test/opaque_code');
   expect(h.calls.filter(op=>op===(support?'KSYS_CREATE_TICKET':'BTV_SECOND_COPY'))).toHaveLength(1);
   expect((await h.pool.query('SELECT status FROM jade_operation_receipts WHERE organization_id=$1',[h.t.org])).rows).toEqual([{status:'CONFIRMED'}]);
 });
 it.each(['SUPPORT','BILLING'])('CNPJ é suficiente para identificar %s sem telefone ou autorização privada',async purpose=>{
   const h=await setup(purpose,true,false);
   await h.wait('issue_identity','ISSUE');
   expect(h.calls).toEqual([]);
   const post={token:new URL((await h.read()).input.output).hash.slice(1),document:h.document};
   await h.wait('wait_identity','WAIT');
   expect(await h.bridge.service.submit(post)).toBe(true);
   expect(await h.bridge.service.submit(post)).toBe(false);
   expect(await h.read()).toMatchObject({status:'QUEUED',input:{output:'COMPANY_IDENTIFIED'}});
   expect(h.calls).toEqual(['GET /cliente']);
   expect((await h.pool.query('SELECT customer_ref FROM jade_identity_results WHERE organization_id=$1',[h.t.org])).rowCount).toBe(0);
 });
 it('não envia CPF ao ERP em uma identificação de empresa',async()=>{
   const h=await setup('BILLING',true);
   await h.wait('issue_identity','ISSUE');
   const token=new URL((await h.read()).input.output).hash.slice(1);
   await h.wait('wait_identity','WAIT');
   expect(await h.bridge.service.submit({token,document:'123456789'+'09'})).toBe(false);
   expect(h.calls).toEqual([]);
 });
 it('usa o contrato direto BTV, separa titular e cobrança, emitindo somente um link de resgate local',async()=>{
   const h=await setup('BILLING',true);
   await h.wait('issue_identity','ISSUE');
   const post={token:new URL((await h.read()).input.output).hash.slice(1),document:h.document};
   await h.wait('wait_identity','WAIT');
   expect(await h.bridge.service.submit(post)).toBe(true);
   const start=h.calls.length;
   await h.wait('billing_lookup','CHECK_BILLING');
   expect(h.calls.slice(start)).toEqual(['GET /cliente','GET /cobrancas']);
   expect(await h.read()).toMatchObject({status:'QUEUED',input:{output:'CLEAR'}});
   await h.confirm('billing_confirm');
   expect(await h.wait('billing_write','SECOND_COPY')).toMatchObject({status:'SENT'});
   const output=(await h.read()).input.output;
   expect(output).toContain('https://broker.example.test/v1/jade/documents#');
   expect(output).not.toContain('redemption.example.test');
   expect(h.calls.filter(op=>op.startsWith('POST'))).toEqual(['POST /cobranca/segundaVia']);
 });
 it('um atendente que assumiu bloqueia a retomada e a segunda chamada ao ERP',async()=>{
  const h=await setup();
  await h.wait('issue_identity','ISSUE');
  const post={token:new URL((await h.read()).input.output).hash.slice(1),document:h.document};
  await h.wait('wait_identity','WAIT');
  await h.pool.query("UPDATE messaging_conversations SET mode='HUMAN' WHERE organization_id=$1 AND id=$2",[h.t.org,h.t.conversation]);
  expect(await h.bridge.service.submit(post)).toBe(false);
  expect(h.calls).toEqual(['IDENTIFY']);
 });
});
