import {probeRequiredRuntimeSchema} from '../../src/db/runtime-schema.js';
import {randomBytes,randomUUID} from 'node:crypto';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {attendanceDatabase,seedAttendanceTenant} from './helpers/attendance.js';
import {createJadeIdentityStore} from '../../src/modules/jade-identity/store.js';
import {createJadeReceipts} from '../../src/modules/jade-identity/receipts.js';
import {createJadeIdentityService} from '../../src/modules/jade-identity/service.js';

describe('Jade | isolamento e consumo atômico',()=>{
  let h:Awaited<ReturnType<typeof attendanceDatabase>>;
  beforeAll(async()=>{h=await attendanceDatabase()});
  afterAll(async()=>{await h?.dispose()});
  it('recusa a prontidão se faltar a proteção ou a permissão de uma tabela da Jade',async()=>{
    const client=await h.database.pool.connect();
    const ready=()=>probeRequiredRuntimeSchema(sql=>client.query(sql));
    try{
      await client.query('BEGIN');
      expect(await ready()).toBe(true);
      for(const change of [
        'ALTER TABLE jade_identity_challenges NO FORCE ROW LEVEL SECURITY',
        'REVOKE UPDATE(reference) ON jade_operation_receipts FROM jrc_app',
        'GRANT UPDATE(organization_id) ON jade_identity_results TO jrc_app',
      ]){
        await client.query('SAVEPOINT previous');
        await client.query(change);
        expect.soft(await ready(),change).toBe(false);
        await client.query('ROLLBACK TO previous');
      }
    }finally{await client.query('ROLLBACK');client.release();}
  });
  it('deduplica reserva e recibo por ação mesmo com outra confirmação e bloqueia a alteração da requisição',async()=>{
    const a=await seedAttendanceTenant(h.database),b=await seedAttendanceTenant(h.database);
    const store=createJadeReceipts(h.transact);
    const base={organizationId:a.org,operation:'BTV_SECOND_COPY' as const,
      businessHash:randomBytes(32).toString('hex'),requestHash:randomBytes(32).toString('hex')};
    const attempts=Array.from({length:5},()=>({...base,attemptId:randomUUID(),confirmationId:randomUUID()}));
    const outcomes=await Promise.all(attempts.map(attempt=>store.reserve(attempt)));
    expect(outcomes.filter(result=>result.kind==='RESERVED')).toHaveLength(1);
    const winner=attempts[outcomes.findIndex(result=>result.kind==='RESERVED')]!;
    const ref=randomUUID();
    expect(await store.confirm({...winner,attemptId:randomUUID()},ref)).toBe(false);
    expect(await store.confirm(winner,ref)).toBe(true);
    expect(await store.reserve({...winner,confirmationId:randomUUID()})).toEqual({kind:'REPLAY',reference:ref});
    expect(await store.reserve({...winner,requestHash:randomBytes(32).toString('hex')})).toEqual({kind:'CONFLICT'});
    expect(await store.lookup({...winner,organizationId:b.org})).toBeNull();
  });
  it('só uma solicitação chega à validação e a outra empresa não vê o vínculo',async()=>{
    const a=await seedAttendanceTenant(h.database),b=await seedAttendanceTenant(h.database);
    const scope={organizationId:a.org,channelId:a.channel,conversationId:a.conversation,cycleId:randomUUID(),
      executionId:randomUUID(),waitId:randomUUID(),sender:'55'+'0'.repeat(11),purpose:'SUPPORT' as const};
    const customerRef=randomUUID();
    const match={organizationId:a.org,sender:scope.sender,customerRef,billingAuthorized:false};
    let calls=0,owner=scope.sender;
    const store=createJadeIdentityStore({transact:h.transact,
      resolveSender:async(_tx,binding)=>binding.cycleId===scope.cycleId?owner:null,
      resume:async(tx,binding,outcome)=>{
        if(!outcome.verified||outcome.customerRef!==customerRef)return false;
        await tx.query(`INSERT INTO automation_events(organization_id,event_key,type,payload)
          VALUES($1,$2,'JADE_VERIFIED','{}')`,[binding.organizationId,binding.waitId]);
        return true;
      }});
    const service=createJadeIdentityService({store,publicOrigin:'https://broker.example.test',secret:randomBytes(32),
      erp:{identify:async()=>match,verify:async(_scope,document)=>{calls++;return {...match,document}}}});
    const link=await service.issue(scope);
    expect(link).toBeTruthy();
    expect(await service.issue(scope)).toBeNull();
    expect(await h.transact(b.org,async tx=>(await tx.query('SELECT 1 FROM jade_identity_challenges')).rowCount)).toBe(0);
    const post={token:new URL(link!.url).hash.slice(1),document:'123456789'+'09'};
    const outcomes=await Promise.all(Array.from({length:6},()=>service.submit(post)));
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(calls).toBe(1);
    const events=await h.transact(a.org,async tx=>tx.query("SELECT type FROM automation_events WHERE event_key=$1",[scope.waitId]));
    expect(events.rows).toEqual([{type:'JADE_VERIFIED'}]);
    const verified=await h.transact(a.org,async tx=>tx.query(`SELECT customer_ref,purpose FROM jade_identity_results
      WHERE execution_id=$1 AND wait_id=$2 AND expires_at>clock_timestamp()`,[scope.executionId,scope.waitId]));
    expect(verified.rows).toEqual([{customer_ref:customerRef,purpose:'SUPPORT'}]);
    expect(await h.transact(b.org,async tx=>(await tx.query('SELECT 1 FROM jade_identity_results')).rowCount)).toBe(0);
    const next=await service.issue({...scope,waitId:randomUUID()});
    owner='';
    expect(await service.submit({...post,token:new URL(next!.url).hash.slice(1)})).toBe(false);
    expect(calls).toBe(1);
  });
});
