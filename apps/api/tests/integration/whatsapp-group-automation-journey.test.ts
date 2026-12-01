import {createHmac,randomUUID} from 'node:crypto';
import {afterAll,beforeAll,expect,it} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createAutomationService} from '../../src/modules/automations/service.js';
import {reconcileWhatsAppGroupParticipation,createWhatsAppGroupEvents} from '../../src/modules/whatsapp-groups/events.js';
import {createGroupAutomationRuntime,type GroupRuntimeOptions,type GroupControlInput} from '../../src/modules/whatsapp-groups/automation-runtime.js';
import {normalizeQrEvent} from '../../src/modules/messaging/qr-events.js';
import {createEvolutionGroupTextSender} from '../../../../packages/providers/src/evolution/group-text.js';
import {Pool} from 'pg';
import {createPostgresMessagingRepository} from '../../src/modules/messaging/repository.js';
import {createPostgresAutomationRepository} from '../../src/modules/automations/repository.js';
import {createEventRouter,createExecutionService} from '../../src/modules/automations/service.js';
import {persistQrHistoryPage} from '../../src/modules/history-import/qr-writer.js';
import {ensureQrChannel} from '../../src/modules/messaging/qr-service.js';
const roleUrl=(connection:string,role:'jrc_platform'|'jrc_lifecycle')=>{const url=new URL(connection);url.username=role;return url.toString();};
const key=Buffer.alloc(32,13).toString('base64'),configurationScope='synthetic-g3-scope',phone='5511999990999',group='120363999000001@g.us',author='5511999990001@s.whatsapp.net',other='5511999990002@s.whatsapp.net';
const node=(id:string,type:string,data:Record<string,unknown>={})=>({id,type,label:id,position:{x:0,y:0},data});
const graph={nodes:[node('start','start'),node('hello','message',{text:'Bem-vindo ao grupo'}),node('menu','menu',{text:'Escolha',variable:'opcao',options:[{value:'1',label:'Resposta'}]}),node('answer','message',{text:'Resposta do fluxo'}),node('end','end')],
  edges:[{id:'a',source:'start',target:'hello',port:'next'},{id:'b',source:'hello',target:'menu',port:'next'},{id:'c',source:'menu',target:'answer',port:'option-1'},{id:'d',source:'answer',target:'end',port:'next'}]};
let db:Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async()=>{db=await attendanceDatabase();});
afterAll(async()=>{await db?.dispose();});
async function fixture(overrides:Partial<GroupRuntimeOptions>={}) {
  const t=await seedAttendanceTenant(db.database,false),instance=randomUUID();
  const actor=(await db.database.pool.query('SELECT user_id FROM memberships WHERE organization_id=$1',[t.org])).rows[0]!.user_id as string;
  const provider=(await db.database.pool.query('SELECT provider_account_id FROM messaging_channels WHERE id=$1',[t.channel])).rows[0]!.provider_account_id;
  await db.database.pool.query("UPDATE provider_accounts SET provider='BAILEYS' WHERE id=$1",[provider]);
  await db.database.pool.query("INSERT INTO instances(id,organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1::uuid,$2,$3,'Synthetic group',$1::text,'CONNECTED')",[instance,t.org,provider]);
  await db.database.pool.query("UPDATE messaging_channels SET provider='BAILEYS',instance_id=$2,phone_number_id=NULL,waba_id=NULL WHERE id=$1",[t.channel,instance]);
  await db.database.pool.query('INSERT INTO flow_features(organization_id,enabled) VALUES($1,true)',[t.org]);
  await db.database.pool.query("UPDATE automation_definitions SET lifecycle_status='PUBLISHED',active_version=1 WHERE organization_id=$1 AND id=$2",[t.org,t.automation]);
  await db.database.pool.query('UPDATE automation_versions SET graph=$3,runtime_state_version=2 WHERE organization_id=$1 AND automation_id=$2',[t.org,t.automation,JSON.stringify(graph)]);
  await createAutomationService({transact:db.transact}).bind(t.org,t.automation,{channelId:t.channel});
  const binding=(await db.database.pool.query('SELECT id,revision FROM automation_bindings WHERE organization_id=$1 AND channel_id=$2',[t.org,t.channel])).rows[0]!;
  const owner=(await db.database.pool.query('SELECT revision FROM attendance_owners WHERE organization_id=$1 AND channel_id=$2',[t.org,t.channel])).rows[0]!;
  const fingerprint=createHmac('sha256',Buffer.from(key,'base64')).update(`whatsapp-group-identity:v1:${t.org}:${t.channel}:${phone}`).digest('hex');
  const snapshot=randomUUID();
  await db.database.pool.query(`INSERT INTO whatsapp_group_catalogs(organization_id,channel_id,identity_revision,identity_fingerprint,catalog_revision,snapshot_id,observed_at,valid_until)
    VALUES($1,$2,1,$3,1,$4,clock_timestamp(),clock_timestamp()+interval '5 minutes')`,[t.org,t.channel,fingerprint,snapshot]);
  await db.database.pool.query(`INSERT INTO whatsapp_group_catalog_items(organization_id,channel_id,group_jid,subject,participant_count,announce,is_community,is_community_announce,selected)
    VALUES($1,$2,$3,'Synthetic group',2,false,false,false,true)`,[t.org,t.channel,group]);
  await db.transact(t.org,tx=>reconcileWhatsAppGroupParticipation(tx,t.org,t.channel));
  await db.database.pool.query(`INSERT INTO whatsapp_group_webhook_operations(organization_id,channel_id,instance_id,actor_id,binding_fingerprint,expected_identity_revision,catalog_revision,identity_revision,identity_fingerprint,phase,observed_at)
    VALUES($1,$2,$3,$4,$5,1,1,1,$6,'CONFIRMED',clock_timestamp())`,[t.org,t.channel,instance,actor,
      createHmac('sha256',Buffer.from(key,'base64')).update('whatsapp-group-webhook-binding:v2\0').update(JSON.stringify([configurationScope,t.org,t.channel,instance,instance])).digest('hex'),fingerprint]);
  const sends:Array<{groupJid:string;text:string}>=[];
  const options:GroupRuntimeOptions={transact:db.transact,encryptionKey:key,configurationScope,requestTimeoutMs:30000,
    readIdentity:async()=>({connected:true,phone,groupsIgnore:false}),sendText:async(_ctx,_instance,recipient,text)=>{sends.push({groupJid:recipient.groupJid,text});return{upstreamMessageId:'provider-'+sends.length};},...overrides};
  const runtime=createGroupAutomationRuntime(options),principal={organizationId:t.org,actorId:actor};
  const input:GroupControlInput={groupJid:group,triggerText:'/iniciar',expectedOwnerRevision:owner.revision,expectedBindingId:binding.id,
    expectedBindingRevision:binding.revision,expectedIdentityRevision:1,expectedIdentityFingerprint:fingerprint};
  const event=(text:string,id:string=randomUUID(),participant=author,fromMe=false)=>normalizeQrEvent({instance:instance,event:'messages.upsert',data:{key:{id,remoteJid:group,fromMe,participant},message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)}},instance)[0]!;
  const ingest=(text:string,id?:string,participant?:string,fromMe?:boolean)=>db.transact(t.org,tx=>runtime.ingestWithinTransaction(tx,t.org,t.channel,event(text,id,participant,fromMe) as never));
  return{...t,actor,instance,principal,input,runtime,options,sends,ingest,event};
}
async function drain(t:Awaited<ReturnType<typeof fixture>>) {
  for(let i=0;i<10;i++){const result=await t.runtime.enqueueEffectsOnce(t.org);if(!result.processed)break;}
  for(let i=0;i<10;i++){const result=await t.runtime.dispatchOnce(t.org);if(!result.processed)break;}
}

import {createQrMessagingService} from '../../src/modules/messaging/qr-service.js';
import {createMessagingWorker} from '../../src/modules/messaging/worker.js';
import {createWhatsAppGroupCatalog} from '../../src/modules/whatsapp-groups/service.js';
it('refuses to acknowledge opted-in group ingress without custody and deduplicates retries after identity returns', async () => {
  const a = await fixture(), b = await fixture();
  const signing = 'synthetic-ingress-custody-signing-key';
  const prior = process.env.QR_GROUP_INGRESS_CUSTODY_SCOPES;
  const firstStamp = Math.floor(Date.now()/1000)-30;
  const configure = (revision:number,fingerprint:string,after:number) => {
    process.env.QR_GROUP_INGRESS_CUSTODY_SCOPES = [a.org,a.channel,revision,fingerprint,after].join('/');
  };
  configure(1,a.input.expectedIdentityFingerprint,firstStamp-1);
  try {
    const build = () => createQrMessagingService({baseUrl:'https://engine.invalid',apiKey:'synthetic',webhookOrigin:'https://broker.invalid',
      signingKey:signing, transact:db.transact, groupAutomation:a.runtime, resolveChannel:async channel => {
        const t = [a,b].find(item => item.channel === channel);
        return t && {organizationId:t.org,instanceId:t.instance};
      }});
    let ingress = build();
    const send = (t:typeof a, mixed:boolean,owner=phone,stamp=firstStamp,id='scoped-mixed-id') => ingress.ingest(t.channel,
      'Bearer '+createHmac('sha256',signing).update('qr-webhook\0'+t.org+'\0'+t.channel).digest('base64url'),
      {instance:t.instance,event:'messages.upsert',sender:owner+'@s.whatsapp.net',data:{key:{id,remoteJid:group,participant:author,fromMe:false},
        messageTimestamp:stamp,message:{conversation:'Synthetic received text',...(mixed?{senderKeyDistributionMessage:{}}:{})}}});
    const counts = async(t:typeof a) => (await db.database.pool.query(
      'SELECT count(*)::int AS n FROM messaging_messages WHERE organization_id=$1 AND channel_id=$2 AND upstream_message_id=$3',
      [t.org,t.channel,'scoped-mixed-id'])).rows[0]!.n;
    await db.database.pool.query('UPDATE whatsapp_group_catalogs SET identity_fingerprint=NULL,snapshot_id=NULL,catalog_revision=0,observed_at=NULL,valid_until=NULL WHERE organization_id=$1 AND channel_id=$2',[a.org,a.channel]);
    await expect(send(a,false)).rejects.toMatchObject({status:503,code:'GROUP_IDENTITY_REQUIRED'});
    await expect(send(a,true)).rejects.toMatchObject({status:503,code:'GROUP_IDENTITY_REQUIRED'});
    const delayed = () => send(a,true,phone,firstStamp,'only-seen-without-custody');
    await expect(delayed()).rejects.toMatchObject({status:503,code:'GROUP_IDENTITY_REQUIRED'});
    expect(await counts(a)).toBe(0);
    await send(b,true);
    expect(await counts(b)).toBe(0);
    await db.database.pool.query("UPDATE whatsapp_group_catalogs SET identity_fingerprint=$3,snapshot_id=$4,catalog_revision=1,observed_at=now(),valid_until=now()+interval '5 minutes' WHERE organization_id=$1 AND channel_id=$2",
      [a.org,a.channel,a.input.expectedIdentityFingerprint,randomUUID()]);
    await Promise.all([send(a,true),send(a,true)]);
    expect(await counts(a)).toBe(1);
    await db.database.pool.query('UPDATE whatsapp_group_catalogs SET identity_revision=2 WHERE organization_id=$1 AND channel_id=$2',[a.org,a.channel]);
    await expect(send(a,true)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    const newOwner = '5511999990888';
    const newFingerprint = createHmac('sha256',Buffer.from(key,'base64')).update(`whatsapp-group-identity:v1:${a.org}:${a.channel}:${newOwner}`).digest('hex');
    await db.database.pool.query('UPDATE whatsapp_group_catalogs SET identity_fingerprint=$3 WHERE organization_id=$1 AND channel_id=$2',[a.org,a.channel,newFingerprint]);
    await expect(send(a,true)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    configure(2,newFingerprint,firstStamp+10);
    ingress = build();
    await expect(delayed()).rejects.toMatchObject({status:409,code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    expect((await db.database.pool.query('SELECT id FROM messaging_messages WHERE organization_id=$1 AND upstream_message_id=$2',
      [a.org,'only-seen-without-custody'])).rows).toHaveLength(0);
    // Even after explicit re-authorization, neither a newer clock with the old sender nor an old clock with the new sender grants custody.
    await expect(send(a,true)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    await expect(send(a,true,phone,firstStamp+11)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    await expect(send(a,true,newOwner,firstStamp+10)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    await expect(send(a,true,'',firstStamp+11)).rejects.toMatchObject({code:'GROUP_INGRESS_CUSTODY_CHANGED'});
    await send(a,true,newOwner,firstStamp+11,'new-owner-fact');
    expect(await counts(a)).toBe(1);
    expect((await db.database.pool.query('SELECT count(*)::int AS n FROM messaging_messages WHERE organization_id=$1 AND upstream_message_id=$2',[a.org,'new-owner-fact'])).rows[0]!.n).toBe(1);
  } finally {
    if(prior === undefined) delete process.env.QR_GROUP_INGRESS_CUSTODY_SCOPES;
    else process.env.QR_GROUP_INGRESS_CUSTODY_SCOPES = prior;
  }
});
it('authenticates two companies into the existing GROUP engine, opt-in view, outbox and messaging worker without replaying UNKNOWN',async()=>{
  let uncertainPosts=0;
  const a=await fixture(),b=await fixture({sendText:async()=>{uncertainPosts++;throw Object.assign(new Error('QR_SEND_UNKNOWN'),{code:'QR_SEND_UNKNOWN'});}});
  const catalog=createWhatsAppGroupCatalog({...a.options,readGroups:async()=>[]});
  expect((await catalog.page(a.principal,a.channel,{limit:50})).items[0]!.automationEnabled).toBe(false);
  await a.runtime.configure(a.principal,a.channel,a.input);await b.runtime.configure(b.principal,b.channel,b.input);
  // Configured opt-in is separate from catalogue selection and runtime authority.
  expect((await catalog.page(a.principal,a.channel,{limit:50})).items[0]!.automationEnabled).toBe(true);
  const signing='synthetic-g3-integration-signing-at-least-32-bytes';
  const ingress=createQrMessagingService({baseUrl:'https://engine.invalid',apiKey:'synthetic-engine',webhookOrigin:'https://broker.invalid',signingKey:signing,
    transact:db.transact,groupAutomation:{ingestWithinTransaction:a.runtime.ingestWithinTransaction},
    resolveChannel:async id=>id===a.channel?{organizationId:a.org,instanceId:a.instance}:id===b.channel?{organizationId:b.org,instanceId:b.instance}:undefined});
  const authorization=(t:typeof a)=>'Bearer '+createHmac('sha256',signing).update('qr-webhook\0'+t.org+'\0'+t.channel).digest('base64url');
  const payload=(t:typeof a,text:string,id:string,participant=author)=>({instance:t.instance,event:'messages.upsert',data:{key:{id,remoteJid:group,fromMe:false,participant},message:{conversation:text},messageTimestamp:Math.floor(Date.now()/1000)}});
  await expect(ingress.ingest(b.channel,authorization(a),payload(b,'/iniciar','same-provider-id'))).rejects.toMatchObject({code:'QR_WEBHOOK_UNAUTHORIZED'});
  await ingress.ingest(a.channel,authorization(a),payload(a,'/iniciar','same-provider-id'));
  await ingress.ingest(a.channel,authorization(a),payload(a,'/iniciar','same-provider-id'));
  await ingress.ingest(b.channel,authorization(b),payload(b,'/iniciar','same-provider-id'));
  for(const t of [a,b]){
    expect(await t.runtime.executeOnce(t.org)).toMatchObject({status:'WAITING'});
    for(let i=0;i<3;i++)expect(await t.runtime.enqueueEffectsOnce(t.org)).toMatchObject({processed:true});
  }
  const worker=(t:typeof a)=>createMessagingWorker({repository:createPostgresMessagingRepository(),transact:db.transact,groupAutomation:t.runtime,
    resolveMetaClient:async()=>{throw new Error('UNEXPECTED_META');},resolveTypebotClient:async()=>{throw new Error('UNEXPECTED_TYPEBOT');}});
  const wa=worker(a),wb=worker(b);
  for(let i=0;i<3;i++)await wa.runOnce(a.org);
  for(let i=0;i<3;i++)await wb.runOnce(b.org);
  expect(a.sends.map(s=>s.text)).toEqual(['Este atendimento segue somente as respostas de quem iniciou. Outros participantes não avançam o menu.','Bem-vindo ao grupo','Escolha\n1 - Resposta']);
  expect(uncertainPosts).toBe(1);
  const replacement=worker(b);await replacement.runOnce(b.org);expect(uncertainPosts).toBe(1);
  expect((await db.database.pool.query('SELECT state FROM qr_dispatch_attempts WHERE organization_id=$1',[b.org])).rows).toEqual([{state:'UNKNOWN'}]);
  await ingress.ingest(a.channel,authorization(a),payload(a,'1','other-response',other));expect(await a.runtime.executeOnce(a.org)).toMatchObject({processed:false});
  await ingress.ingest(a.channel,authorization(a),payload(a,'1','author-response'));
  expect(await a.runtime.executeOnce(a.org)).toMatchObject({status:'COMPLETED'});await a.runtime.enqueueEffectsOnce(a.org);await wa.runOnce(a.org);
  expect(a.sends.at(-1)!.text).toBe('Resposta do fluxo');
  for(const t of [a,b]){
    expect((await db.database.pool.query('SELECT count(*)::int AS n FROM automation_executions WHERE organization_id=$1',[t.org])).rows[0]!.n).toBe(1);
    expect((await db.database.pool.query('SELECT count(*)::int AS n FROM messaging_contacts WHERE organization_id=$1',[t.org])).rows[0]!.n).toBe(1);
    expect((await db.database.pool.query('SELECT count(*)::int AS n FROM messaging_bot_jobs WHERE organization_id=$1',[t.org])).rows[0]!.n).toBe(0);
  }
  expect(await b.runtime.inspect(b.principal,b.channel,group)).toMatchObject({state:'UNKNOWN',nextAction:'RECONCILE_OUTCOME',initiatorJid:author});
});

it('holds group ingestion and existing group sends by organization while individual traffic continues', async () => {
  const a = await fixture(), b = await fixture();
  await a.runtime.configure(a.principal, a.channel, a.input);
  await b.runtime.configure(b.principal, b.channel, b.input);
  await a.ingest('/iniciar', 'queued-before-pause');
  expect(await a.runtime.executeOnce(a.org)).toMatchObject({ status: 'WAITING' });
  expect(await a.runtime.enqueueEffectsOnce(a.org)).toMatchObject({ processed: true });
  const groupPausedOrganizations = new Set([a.org]);
  const groupRuntime = createGroupAutomationRuntime({ ...a.options, pausedOrganizations: groupPausedOrganizations });
  const signingKey = 'synthetic-scope-pause-signing-key';
  const ingress = createQrMessagingService({ baseUrl: 'https://engine.invalid', apiKey: 'synthetic',
    webhookOrigin: 'https://broker.invalid', signingKey, transact: db.transact, groupAutomation: groupRuntime,
    groupPausedOrganizations, resolveChannel: async channel => {
      const t = [a, b].find(item => item.channel === channel);
      return t && { organizationId: t.org, instanceId: t.instance };
    },
  });
  const send = (t: typeof a, id: string, remoteJid: string) => ingress.ingest(t.channel,
    'Bearer '+createHmac('sha256', signingKey).update('qr-webhook\0'+t.org+'\0'+t.channel).digest('base64url'),
    { instance: t.instance, event: 'messages.upsert', sender: phone+'@s.whatsapp.net',
      data: { key: { id, remoteJid, fromMe: false, ...(remoteJid===group ? { participant: author } : {}) },
        message: { conversation: '/iniciar' }, messageTimestamp: Math.floor(Date.now()/1000) } });
  await send(a, 'paused-group', group);
  await send(a, 'same-tenant-individual', author);
  await send(b, 'other-tenant-group', group);
  const facts = await db.database.pool.query<{ upstream_message_id: string }>(
    'SELECT upstream_message_id FROM messaging_messages WHERE upstream_message_id=ANY($1::text[]) ORDER BY upstream_message_id',
    [['paused-group', 'same-tenant-individual', 'other-tenant-group']]);
  expect(facts.rows.map(row => row.upstream_message_id)).toEqual(['other-tenant-group', 'same-tenant-individual']);
  expect(await groupRuntime.dispatchOnce(a.org)).toEqual({ processed: false });
  expect(a.sends).toHaveLength(0);
  expect((await db.database.pool.query(
    `SELECT o.attempt_count FROM messaging_outbox o JOIN messaging_messages m ON m.organization_id=o.organization_id AND m.id=o.message_id
     WHERE o.organization_id=$1 AND m.source='AUTOMATION'`, [a.org])).rows).toEqual([{ attempt_count: 0 }]);
  expect(await a.runtime.dispatchOnce(a.org)).toMatchObject({ processed: true });
  expect(a.sends).toHaveLength(1);
});

it('holds unsolicited retroactive callbacks while preserving manual history and another tenant', async () => {
  const paused = await fixture(), other = await fixture(), signingKey = 'synthetic-history-pause-signing-key';
  const ingress = createQrMessagingService({ baseUrl: 'https://engine.invalid', apiKey: 'synthetic',
    webhookOrigin: 'https://broker.invalid', signingKey, transact: db.transact,
    autoHistoryPausedOrganizations: new Set([paused.org]), resolveChannel: async channel => {
      const t = [paused, other].find(item => item.channel === channel);
      return t && { organizationId: t.org, instanceId: t.instance };
    },
  });
  const messageTimestamp = Math.floor(Date.now()/1000) - 300;
  const callback = async (t: typeof paused, id: string) => ingress.ingest(t.channel,
    'Bearer '+createHmac('sha256', signingKey).update('qr-webhook\0'+t.org+'\0'+t.channel).digest('base64url'),
    { instance: t.instance, event: 'messages.set', data: [{ key: { id, remoteJid: author, fromMe: false },
      message: { conversation: 'Synthetic historical text' }, messageTimestamp }] });
  await callback(paused, 'automatic-paused');
  await callback(other, 'automatic-other');
  expect(await db.transact(paused.org, tx => persistQrHistoryPage(tx, paused.org, paused.channel, [{
    providerMessageId: 'manual-paused-tenant', fromMe: false, remoteJid: author, text: 'Synthetic manual history',
    displayName: null, messageTimestamp,
  }]))).toEqual({ imported: 1, duplicates: 0 });
  const facts = await db.database.pool.query(
    'SELECT upstream_message_id,is_historical FROM messaging_messages WHERE upstream_message_id=ANY($1::text[]) ORDER BY upstream_message_id',
    [['automatic-paused', 'automatic-other', 'manual-paused-tenant']]);
  expect(facts.rows).toEqual([
    { upstream_message_id: 'automatic-other', is_historical: true },
    { upstream_message_id: 'manual-paused-tenant', is_historical: true },
  ]);
});

it('invalidates group identity during a pause and refuses an old provider receipt after owner rotation',async()=>{
 const t=await fixture(),signingKey='synthetic-rotated-group-signing-key';
 await t.runtime.configure(t.principal,t.channel,t.input);
 await t.ingest('/iniciar','group-before-owner-rotation');
 await t.runtime.executeOnce(t.org);
 await t.runtime.enqueueEffectsOnce(t.org);
 expect(await t.runtime.dispatchOnce(t.org)).toMatchObject({status:'SENT'});
 const n=await db.database.pool.query<{last_error_code:string|null}>(
  'SELECT last_error_code FROM whatsapp_group_catalogs WHERE organization_id=$1 AND channel_id=$2',[t.org,t.channel]);
 expect(n.rows[0]!.last_error_code).toBeNull();
 const ingress=createQrMessagingService({baseUrl:'https://engine.invalid',apiKey:'synthetic',webhookOrigin:'https://broker.invalid',
   signingKey,transact:db.transact,groups:createWhatsAppGroupEvents({encryptionKey:key}),groupAutomation:t.runtime,
   groupPausedOrganizations:new Set([t.org]),resolveChannel:async()=>({organizationId:t.org,instanceId:t.instance})});
 const token='Bearer '+createHmac('sha256',signingKey).update('qr-webhook\0'+t.org+'\0'+t.channel).digest('base64url');
 const clock=Date.now()-3000;
 const changeConnection=(step:number,data:Record<string,unknown>)=>ingress.ingest(t.channel,token,
   {instance:t.instance,event:'connection.update',date_time:new Date(clock+step*1000).toISOString(),data});
 await changeConnection(0,{state:'close'});
 await changeConnection(1,{state:'open',wuid:phone+'@s.whatsapp.net'});
 expect((await db.database.pool.query('SELECT last_error_code,valid_until<=clock_timestamp() AS stale FROM whatsapp_group_catalogs WHERE organization_id=$1 AND channel_id=$2',
   [t.org,t.channel])).rows[0]).toEqual({last_error_code:null,stale:true});
 const reconciled=await db.transact(t.org,tx=>t.runtime.ingestWithinTransaction(tx,t.org,t.channel,
   {kind:'group-status',groupJid:group,upstreamMessageId:'provider-1',state:'DELIVERED'}));
 expect(reconciled.reason).toBeNull();
 await changeConnection(2,{state:'open',wuid:'5511999990888@s.whatsapp.net'});
 expect((await db.database.pool.query('SELECT last_error_code FROM whatsapp_group_catalogs WHERE organization_id=$1 AND channel_id=$2',
   [t.org,t.channel])).rows[0]).toEqual({last_error_code:'IDENTITY_CHANGED'});
 const receipt=await db.transact(t.org,tx=>t.runtime.ingestWithinTransaction(tx,t.org,t.channel,
   {kind:'group-status',groupJid:group,upstreamMessageId:'provider-1',state:'READ'}));
 expect(receipt.reason).toBe('GROUP_IDENTITY_REQUIRED');
 expect((await db.database.pool.query('SELECT state FROM messaging_messages WHERE organization_id=$1 AND upstream_message_id=$2',
   [t.org,'provider-1'])).rows).toEqual([{state:'DELIVERED'}]);
});
