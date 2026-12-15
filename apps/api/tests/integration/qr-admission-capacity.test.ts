import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { withOrganizationTransaction } from '../../src/db/tenant-transaction.js';
import { createOrganization, runInAdminTransaction } from '../../src/modules/organizations/repository.js';
import { buildApp } from '../../src/app.js';
import { createQrMessagingService, ensureQrChannel } from '../../src/modules/messaging/qr-service.js';
import { createIsolatedPostgresDatabase, requireTestDatabaseAdminUrl, type IsolatedPostgresDatabase } from './helpers/postgres.js';
import { connectionStringForRole } from './helpers/task7.js';
import { withGlobalRoleLock } from './helpers/global-role-lock.js';

describe('QR admission on isolated PostgreSQL', () => {
  let db: IsolatedPostgresDatabase, pool: Pool;
  let org: string, other: string, instance: string, channel: string;
  let qr: ReturnType<typeof createQrMessagingService>;
  let settlementQueries=0,mirrorUpdates=0,inFlight=0,peak=0;
  const timings = new Map<string,{n:number;total:number;max:number}>();
  const key = 'test-qr-key-'.repeat(4);
  beforeAll(async () => {
    const admin = requireTestDatabaseAdminUrl();
    db = await createIsolatedPostgresDatabase(admin);
    await withGlobalRoleLock(admin, () => runMigrations(db.connectionString));
    [org, other] = await runInAdminTransaction(db.pool, async tx => {
      const ids = [
        (await createOrganization(tx, { name: 'QR empresa A', slug: 'qr-company-a' })).id,
        (await createOrganization(tx, { name: 'QR empresa B', slug: 'qr-company-b' })).id,
      ];
      for (const id of ids) {
        const user = (await tx.query<{ id: string }>('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id', [`owner-${id}@example.test`, 'test-only-hash'])).rows[0]!;
        await tx.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'OWNER')", [id, user.id]);
      }
      return [ids[0]!, ids[1]!] as const;
    });
    pool = new Pool({ connectionString: connectionStringForRole(db.connectionString, 'jrc_app') });
    channel = await withOrganizationTransaction(pool, org, async tx => {
      const provider = (await tx.query<{ id: string }>("INSERT INTO provider_accounts(organization_id,provider,name) VALUES($1,'BAILEYS','QR JRC') RETURNING id", [org])).rows[0]!.id;
      instance = (await tx.query<{ id: string }>("INSERT INTO instances(organization_id,provider_account_id,name,upstream_instance_key,status) VALUES($1,$2,'Teste','private-test-engine','CONNECTED') RETURNING id", [org, provider])).rows[0]!.id;
      return (await ensureQrChannel(tx, org, instance)).id;
    });
    qr = createQrMessagingService({ baseUrl: 'https://engine.test', apiKey: 'test-only', signingKey: key, webhookOrigin: 'https://broker.test',
      transact: async (id, op) => {
        peak=Math.max(peak,++inFlight);
        try{return await withOrganizationTransaction(pool, id, tx => {
        const profile=process.env.JRC_TEST_QR_PROFILE==='1';
        return op(new Proxy(tx,{get(target,k){
          if(k!=='query')return Reflect.get(target,k);
          return async(sql:string,values:unknown[])=>{
            if(sql.includes('JOIN chatwoot_attendance_observations observation')&&sql.includes('JOIN automation_versions v'))settlementQueries++;
            if(sql.includes('UPDATE integration_jobs job SET'))mirrorUpdates++;
            if(!profile)return tx.query(sql,values);
            const statement=sql.trim().replace(/\s+/g,' ').split(' ').slice(0,4).join(' ');
            const label=statement.replace(/[^a-zA-Z_ ]/g,'').slice(0,56);
            const start=performance.now();
            try{return await tx.query(sql,values)}
            finally{
              const duration=performance.now()-start;
              const item=timings.get(label)??{n:0,total:0,max:0};
              item.n++;item.total+=duration;item.max=Math.max(item.max,duration);timings.set(label,item);
            }
          };
        }}));
      });}finally{inFlight--}
      },
      async resolveChannel(id) {
        const row = (await pool.query<{ organization_id: string; instance_id: string }>('SELECT * FROM resolve_qr_channel($1)', [id])).rows[0];
        return row ? { organizationId: row.organization_id, instanceId: row.instance_id } : undefined;
      } });
  });
  afterAll(async () => { await pool?.end(); await db?.dispose(); });
  const auth = () => 'Bearer ' + createHmac('sha256', key).update(`qr-webhook\0${org}\0${channel}`).digest('base64url');
  const payload = () => ({ event: 'messages.upsert', instance: 'private-test-engine', data: { key: { id: 'qr-ingress-1', remoteJid: '15550000001@s.whatsapp.net', fromMe: false }, messageTimestamp: Math.floor(Date.now() / 1000) - 48 * 3600, message: { conversation: 'Oi JRC' } } });
  it('confirms durable admission of 50 unique messages and 50 concurrent repetitions',async()=>{
    const app=buildApp({nodeEnv:'test',loggerDestination:{write(){}},
      passwordVerifierInitializer:async()=>({async verifyPasswordOrDummy(){return false;}}),
      integrations:{jwtSecret:'synthetic-test-signing-key-'.repeat(2),authenticateApiKey:async()=>null,resolveCurrentRole:async()=>null,qr}});
    const latency:number[]=[];
    try{
      await app.ready();
      for(let batch=0;batch<10;batch++){
        const jobs=Array.from({length:5},()=>{
          const event=payload();
          event.data.key.id=randomUUID();
          event.data.messageTimestamp=Math.floor(Date.now()/1000);
          const sourceEventId=randomUUID();
          const body=JSON.stringify(event);
          const send=async()=>{
            const begin=performance.now();
            const result=await app.inject({method:'POST',url:'/v1/webhooks/whatsapp/'+channel,payload:body,
              headers:{'content-type':'application/json',authorization:auth(),'x-jrc-origin-event-id':sourceEventId,
              'x-jrc-origin-content-sha256':createHash('sha256').update(body).digest('hex')}});
            latency.push(performance.now()-begin);
            expect(result.statusCode).toBe(200);
            expect(result.json()).toMatchObject({sourceEventId,durablyAccepted:true});
          };
          return [send,send];
        });
        await Promise.all(jobs.flat().map(send=>send()));
        // A new connection must see every acknowledged receipt and message.
        const expected=(batch+1)*5;
        const rows=await db.pool.query(`SELECT
          (SELECT count(*)::int FROM qr_origin_receipts WHERE organization_id=$1) AS receipts,
          (SELECT count(*)::int FROM messaging_messages WHERE organization_id=$1) AS messages,
          (SELECT count(DISTINCT upstream_message_id)::int FROM messaging_messages WHERE organization_id=$1) AS originals`,[org]);
        expect(rows.rows[0]).toEqual({receipts:expected,messages:expected,originals:expected});
      }
      const otherRows=await withOrganizationTransaction(pool,other,tx=>tx.query('SELECT id FROM messaging_messages WHERE organization_id=$1',[org]));
      expect(otherRows.rows).toHaveLength(0);
      for(const [label,timing] of [...timings].sort((a,b)=>b[1].total-a[1].total).slice(0,8)){
        console.info('QR_ADMISSION',JSON.stringify({label,...timing}));
      }
      expect(settlementQueries).toBe(0);
      latency.sort((a,b)=>a-b);
      console.info('QR_ADMISSION',JSON.stringify({requests:latency.length,p50:latency[49],p95:latency[94],p99:latency[98],max:latency.at(-1),peak,mirrorUpdates}));
      expect(peak).toBe(1);
      expect(mirrorUpdates).toBe(0);
    }finally{await app.close()}
  },60000);
});
