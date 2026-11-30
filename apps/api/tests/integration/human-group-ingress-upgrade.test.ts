import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {createIsolatedPostgresDatabase,requireTestDatabaseAdminUrl} from './helpers/postgres.js';
import {withGlobalRoleLock} from './helpers/global-role-lock.js';

it('refuses a busy FK parent immediately and leaves legacy group writers and data intact after a clean upgrade',async()=>{
 const admin=requireTestDatabaseAdminUrl(),db=await createIsolatedPostgresDatabase(admin);
 const migration=await readFile('apps/api/drizzle/migrations/0098_human_group_ingress.sql','utf8');
 const trans=await db.pool.connect(),writer=await db.pool.connect();
 try{
  await withGlobalRoleLock(admin,async()=>{await db.pool.query(await readFile('infra/app/postgres/init-roles.sql','utf8'));});
  await trans.query('SET ROLE jrc_migrator');
  await trans.query(`CREATE TABLE chatwoot_onboarding_operations(organization_id uuid,id uuid,PRIMARY KEY(organization_id,id));
    CREATE TABLE chatwoot_connections(organization_id uuid,id uuid,channel_id uuid,PRIMARY KEY(organization_id,id,channel_id));
    CREATE TABLE whatsapp_group_catalogs(organization_id uuid,channel_id uuid,PRIMARY KEY(organization_id,channel_id));
    CREATE TABLE lifecycle_purge_catalogue(table_name text PRIMARY KEY);
    CREATE FUNCTION lifecycle_reject_channel_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`);
  const org=randomUUID(),channel=randomUUID();
  await writer.query('INSERT INTO whatsapp_group_catalogs VALUES($1,$2)',[org,channel]);
  for(const parent of ['chatwoot_connections','chatwoot_onboarding_operations','whatsapp_group_catalogs']){
   await writer.query('BEGIN');
   await writer.query(`LOCK TABLE ${parent} IN ROW EXCLUSIVE MODE`);
   await trans.query('BEGIN');
   await trans.query("SET LOCAL statement_timeout='1500ms'");
   await expect(trans.query(migration)).rejects.toMatchObject({code:'55P03'});
   await trans.query('ROLLBACK');
   expect((await writer.query("SELECT to_regclass('whatsapp_group_ingress_policies') p,to_regclass('whatsapp_group_ingress_exclusions') e")).rows).toEqual([{p:null,e:null}]);
   await writer.query('ROLLBACK');
  }
  await trans.query('BEGIN');await trans.query(migration);await trans.query('COMMIT');
  expect((await writer.query('SELECT * FROM whatsapp_group_catalogs WHERE organization_id=$1',[org])).rows).toEqual([{organization_id:org,channel_id:channel}]);
  await writer.query('INSERT INTO whatsapp_group_catalogs VALUES($1,$2)',[org,randomUUID()]);
  expect((await writer.query('SELECT count(*)::int AS n FROM whatsapp_group_ingress_policies')).rows).toEqual([{n:0}]);
  expect((await writer.query('SELECT count(*)::int AS n FROM whatsapp_group_ingress_exclusions')).rows).toEqual([{n:0}]);
 }finally{
  await trans.query('ROLLBACK');await writer.query('ROLLBACK');trans.release();writer.release();await db.dispose();
 }
},60_000);
