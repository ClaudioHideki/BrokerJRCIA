import { afterAll,beforeAll,expect,it } from 'vitest';
import { attendanceDatabase } from './helpers/attendance.js';
import { probeRequiredRuntimeSchema,RUNTIME_SCHEMA_BASELINE } from '../../src/db/runtime-schema.js';
let db:Awaited<ReturnType<typeof attendanceDatabase>>;
beforeAll(async()=>{db=await attendanceDatabase();},60000);
afterAll(async()=>{await db?.dispose();});
it('requires central persistence as the runtime baseline',async()=>{
 expect(RUNTIME_SCHEMA_BASELINE).toBe('0104_login_organization_share');
 expect(await probeRequiredRuntimeSchema(sql=>db.database.pool.query(sql))).toBe(true);
});
it.each([
 'ALTER TABLE meta_flow_waits NO FORCE ROW LEVEL SECURITY',
 'DROP POLICY meta_inboxes_tenant ON meta_inboxes',
 'ALTER POLICY meta_flow_tenant ON meta_flow_waits USING (true)',
 'CREATE POLICY open_inboxes ON meta_inboxes FOR SELECT TO PUBLIC USING (true)',
 'GRANT UPDATE ON meta_inboxes TO jrc_app',
 'REVOKE UPDATE(receipt_hash) ON meta_flow_waits FROM jrc_app',
 'DROP INDEX meta_flow_pending',
 'DROP INDEX meta_inboxes_name',
 'ALTER TABLE central_runtime_events NO FORCE ROW LEVEL SECURITY',
 'DROP POLICY central_tenant ON central_transport_bindings',
 'REVOKE INSERT ON central_runtime_events FROM jrc_app',
 'GRANT SELECT ON central_runtime_events TO PUBLIC',
 'ALTER TABLE messaging_channels DROP CONSTRAINT messaging_channels_organization_fk',
 'ALTER TABLE messaging_channels DROP CONSTRAINT messaging_channels_kind_fields',
 'ALTER TABLE central_transport_bindings DROP CONSTRAINT central_transport_bindings_origin_account_id_inbox_id_key',
 'ALTER TABLE central_runtime_events DROP CONSTRAINT central_runtime_events_organization_id_channel_id_event_key_key',
 'ALTER TABLE messaging_channels DROP COLUMN transport CASCADE',
 'ALTER TABLE chatwoot_mirror_attempts DROP CONSTRAINT central_dispatch_identity',
 'ALTER TABLE chatwoot_mirror_attempts DROP CONSTRAINT central_dispatch_execution_fk',
 'DROP INDEX central_dispatch_one_message',
 'ALTER TABLE central_runtime_events DROP COLUMN available_at',
])('rejects a weakened central storage boundary: %s',async change=>{
 const tx=await db.database.pool.connect();
 try{await tx.query('BEGIN');await tx.query('SET LOCAL ROLE jrc_migrator');await tx.query(change);await tx.query('SET LOCAL ROLE jrc_app');
 expect(await probeRequiredRuntimeSchema(sql=>tx.query(sql))).toBe(false);
 }finally{await tx.query('ROLLBACK');tx.release();}
});
