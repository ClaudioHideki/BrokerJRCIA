import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {expect,it,vi} from 'vitest';
import {attendanceDatabase} from './helpers/attendance.js';
import {createConnectorWriteStore} from '../../src/modules/automations/connector-write-store.js';
import {dispatchConnectorWrite,type ConnectorWriteInput,type ConnectorWriteRequest} from '../../src/modules/automations/connector-write-receipt.js';

// Run only in a disposable test database, with a direct jrc_app connection.
// This DDL is intentionally outside the migration and deployment paths.
it('reserves once across independent workers, replays on restart and enforces organization scope',async()=>{
 const lab=await attendanceDatabase();
 try{
  const ddl=await readFile(new URL('../../../../docs/operations/flow-connector-lab.sql',import.meta.url),'utf8');
  await lab.database.pool.query(ddl);
  const store=()=>createConnectorWriteStore(lab.transact);
  const org=randomUUID(),other=randomUUID(),id=randomUUID(),operation='glpi.ticket.create';
  function input(organizationId=org,subject='synthetic marker',outbox=id):ConnectorWriteInput{
   return {item:{kind:'IO_HTTP',organizationId,id:outbox},authority:{organizationId,operation,authenticated:true},
    body:{schemaVersion:1,blockId:'JRC-064',operation,inputs:{entity:'LAB',requester:'LAB',subject,description:'test'}}};
  }
  const invoke=vi.fn(async (r:ConnectorWriteRequest)=>({key:r.headers['Idempotency-Key'],operation,
   requestHash:r.requestHash,status:'CONFIRMED',reference:'hml-reference'}));
  const results=await Promise.all(Array.from({length:8},()=>dispatchConnectorWrite(store(),input(),invoke)));
  expect(results.filter(r=>r.kind==='CONFIRMED')).toHaveLength(1);
  expect(results.every(r=>['PENDING','REPLAY','CONFIRMED'].includes(r.kind))).toBe(true);
  expect((await dispatchConnectorWrite(store(),input(),invoke)).kind).toBe('REPLAY');
  expect((await dispatchConnectorWrite(store(),input(org,'changed'),invoke)).kind).toBe('CONFLICT');
  expect(invoke).toHaveBeenCalledTimes(1);
  expect((await dispatchConnectorWrite(store(),input(other),invoke)).kind).toBe('CONFIRMED');
  const lost=input(org,'synthetic marker',randomUUID());
  expect((await dispatchConnectorWrite(store(),lost,async()=>{throw Error('uncertain')})).kind).toBe('UNKNOWN');
  expect((await dispatchConnectorWrite(store(),lost,invoke)).kind).toBe('UNKNOWN');
  expect(invoke).toHaveBeenCalledTimes(2);
  for(const [scope,count] of [[org,2],[other,1]] as const){
   const rows=await lab.transact(scope,async tx=>(await tx.query('select * from flow_lab.connector_receipts')).rows);
   expect(rows).toHaveLength(count);
   expect(rows.every(r=>r.organization_id===scope)).toBe(true);
   expect(JSON.stringify(rows)).not.toContain('synthetic marker');
  }
 }finally{await lab.dispose()}
},120000);
