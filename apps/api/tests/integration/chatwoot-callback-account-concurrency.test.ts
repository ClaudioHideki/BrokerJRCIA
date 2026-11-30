import {createHmac,randomUUID} from 'node:crypto';
import {afterAll,beforeAll,expect,it} from 'vitest';
import {buildApp} from '../../src/app.js';
import {createChatwootService,chatwootEnvironment,type ChatwootOptions} from '../../src/modules/integrations/chatwoot-service.js';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';

let database:Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async()=>{database=await attendanceDatabase();},60000);
afterAll(async()=>{await database?.dispose();});

it('persists concurrent signed callbacks for two inboxes of the same account',async()=>{
  const {database:{pool},transact}=database;
  const tenant=await seedAttendanceTenant(database.database);
  const options:ChatwootOptions={
    baseUrl:`https://${tenant.org}.example.test`,publicOrigin:'https://broker.example.test',
    encryptionKey:Buffer.alloc(32,9).toString('base64'),transact,
    resolveIntegration:async id=>(await pool.query('SELECT organization_id FROM chatwoot_connections WHERE id=$1',[id])).rows[0]?.organization_id,
  };
  const vault=chatwootEnvironment(options).vault;
  const first={integration:tenant.integration,channel:tenant.channel,inbox:9};
  const second={integration:randomUUID(),channel:randomUUID(),inbox:10};
  await pool.query(`INSERT INTO messaging_channels(id,organization_id,provider_account_id,phone_number_id,waba_id,credential_reference)
    SELECT $2,organization_id,provider_account_id,$3,waba_id,credential_reference FROM messaging_channels WHERE id=$1`,
    [first.channel,second.channel,randomUUID()]);
  await pool.query(`INSERT INTO chatwoot_connections(id,organization_id,channel_id,inbox_id,name,status)
    VALUES($1,$2,$3,$4,'Second synthetic inbox','READY')`,[second.integration,tenant.org,second.channel,second.inbox]);
  await pool.query(`INSERT INTO chatwoot_destinations(organization_id,base_url,mode,approval_status)
    VALUES($1,$2,'MANAGED','APPROVED') ON CONFLICT(organization_id) DO NOTHING`,[tenant.org,options.baseUrl]);
  const secret='synthetic-callback-key';
  const inboxes=[first,second];
  for(const inbox of inboxes){
    await pool.query('UPDATE chatwoot_connections SET encrypted_webhook_secret=$2 WHERE id=$1',
      [inbox.integration,vault.encrypt(tenant.org+':chatwoot-webhook:'+inbox.integration,secret)]);
  }

  const blockedWrites:string[]=[];
  const stages=inboxes.map(()=>({pid:0,atInsert:false,release:Promise.withResolvers<void>()}));
  const apps=inboxes.map((_inbox,index)=>{
    const stage=stages[index]!;
    const service=createChatwootService({...options,transact:async(org,work)=>{
      let writingObservation=false;
      try{
        return await transact(org,async tx=>{
          stage.pid=(await tx.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
          return work({query:async(sql:string,values:unknown[])=>{
            if(sql.trimStart().startsWith('INSERT INTO chatwoot_attendance_observations')){
              writingObservation=true;stage.atInsert=true;
              await stage.release.promise;
              // If both writers reached this point, the first must finish its
              // own transaction even while the other is still a reader.
              if(index===0&&stages[1]!.atInsert)await tx.query("SET LOCAL lock_timeout='500ms'");
            }
            try{return await tx.query(sql,values);}
            catch(error){
              if((error as {code?:string}).code==='55P03'&&sql.includes('UPDATE chatwoot_accounts a SET capabilities'))blockedWrites.push('55P03 updating account capabilities');
              throw error;
            }
          }} as typeof tx);
        });
      } finally {
        if(index===0&&writingObservation)stages[1]!.release.resolve();
      }
    }});
    return buildApp({nodeEnv:'test',passwordVerifierInitializer:async()=>({verifyPasswordOrDummy:async()=>false}),
      integrations:{service,jwtSecret:'synthetic-callback-test-key-at-least-32',authenticateApiKey:async()=>null,resolveCurrentRole:async()=>null}});
  });
  const submit=(index:number,signingKey=secret,event='conversation_status_changed')=>{
    const inbox=inboxes[index]!;
    const payload=JSON.stringify({event,id:101+index,account:{id:7},inbox_id:inbox.inbox,
      status:'pending',updated_at:1,meta:{assignee:null,assignee_type:null,team:null}});
    const timestamp=String(Math.floor(Date.now()/1000));
    return apps[index]!.inject({method:'POST',url:'/v1/integrations/chatwoot/'+inbox.integration+'/events',payload,
      headers:{'content-type':'application/json','x-chatwoot-timestamp':timestamp,
        'x-chatwoot-signature':'sha256='+createHmac('sha256',signingKey).update(timestamp+'.'+payload).digest('hex')}}).then(result=>result.statusCode);
  };
  const requests:Promise<number>[]=[];
  try{
    await Promise.all(apps.map(app=>app.ready()));
    expect(await submit(0,'synthetic-invalid-key')).toBe(401);
    expect(await submit(0,secret,'contact_updated')).toBe(200);
    expect(stages[0]!.atInsert).toBe(false);
    const earlyEvidence=await pool.query(`SELECT count(*)::int AS verified FROM chatwoot_connection_health
      WHERE organization_id=$1 AND callback_verified_at IS NOT NULL`,[tenant.org]);
    expect(earlyEvidence.rows[0]!.verified).toBe(0);
    requests.push(submit(0));
    await expect.poll(()=>stages[0]!.atInsert,{timeout:5000}).toBe(true);
    requests.push(submit(1));
    // A writer lock may already have serialized the second request before
    // INSERT. Observe the actual blocker instead of requiring both to arrive.
    await expect.poll(async()=>stages[1]!.atInsert||Boolean(stages[1]!.pid&&
      (await pool.query('SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS blocked',[stages[0]!.pid,stages[1]!.pid])).rows[0]!.blocked),{timeout:5000}).toBe(true);
    stages[0]!.release.resolve();
    expect({responses:await Promise.all(requests),blockedWrites}).toEqual({responses:[200,200],blockedWrites:[]});
    expect(await submit(0)).toBe(200); // a repeated signed event must reuse the original observation
    const evidence=await pool.query(`SELECT
      (SELECT count(*)::int FROM chatwoot_attendance_observations WHERE organization_id=$1) AS observations,
      (SELECT count(DISTINCT inbox_id)::int FROM chatwoot_attendance_observations WHERE organization_id=$1) AS observed,
      (SELECT count(*)::int FROM chatwoot_connection_health WHERE organization_id=$1 AND callback_verified_at IS NOT NULL
        AND callback_destination_revision=1 AND callback_credential_version=1) AS verified,
      (SELECT capabilities->'observations'->'signedCallback' FROM chatwoot_accounts WHERE organization_id=$1) AS signed,
      (SELECT count(*)::int FROM integration_jobs WHERE organization_id=$1 AND kind='CHATWOOT_REPLY') AS replies,
      (SELECT count(*)::int FROM messaging_outbox WHERE organization_id=$1) AS outgoing`,[tenant.org]);
    expect(evidence.rows).toEqual([{observations:2,observed:2,verified:2,signed:true,replies:0,outgoing:0}]);
  }finally{
    for(const stage of stages)stage.release.resolve();
    await Promise.allSettled(requests);
    await Promise.all(apps.map(app=>app.close()));
  }
},30000);
