import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { inspectSchemaStatus } from '../../src/db/schema-status.js';
import { withGlobalRoleLock } from './helpers/global-role-lock.js';
import { createIsolatedPostgresDatabase, requireTestDatabaseAdminUrl } from './helpers/postgres.js';

it.each(['R05', 'R05-lab', 'QR', '0104', 'diverged'] as const)('consolidates the exact %s ledger without replaying either 0099', async origin => {
  const admin = requireTestDatabaseAdminUrl();
  const db = await createIsolatedPostgresDatabase(admin);
  const folder = await mkdtemp(join(tmpdir(), 'broker-r05-'));
  try {
    const source = resolve('apps/api/drizzle/migrations');
    const journal = JSON.parse(await readFile(join(source, 'meta/_journal.json'), 'utf8')) as {
      entries: Array<{idx: number; tag: string; when: number}>;
    };
    journal.entries = journal.entries.filter(entry => origin === '0104'
      ? entry.when <= 1797948000000
      : origin === 'QR'
      ? entry.when <= 1796126400000
      : entry.when <= 1797250004000 && entry.tag !== '0099_qr_media_20_mib');
    expect(journal.entries).toHaveLength(origin === '0104' ? 105 : origin === 'QR' ? 99 : 103);
    await mkdir(join(folder, 'meta'));
    await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify(journal));
    for (const entry of journal.entries) {
      await copyFile(join(source, entry.tag+'.sql'), join(folder, entry.tag+'.sql'));
    }
    await withGlobalRoleLock(admin, async () => {
      const client = await db.pool.connect();
      try {
        await client.query(await readFile('infra/app/postgres/init-roles.sql','utf8'));
        await client.query('SET ROLE jrc_migrator');
        await migrate(drizzle(client), { migrationsFolder:folder, migrationsSchema:'drizzle', migrationsTable:'__drizzle_migrations' });
      } finally {
        await client.query('RESET ROLE');
        client.release();
      }
      if (origin === 'diverged') {
        await db.pool.query("UPDATE drizzle.__drizzle_migrations SET hash='mismatch' WHERE created_at=1797250000000");
        await expect(runMigrations(db.connectionString, { reconcileR05:true })).rejects.toThrow('MIGRATION_LEDGER_DIVERGED');
        expect((await db.pool.query('SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1796126400000')).rowCount).toBe(0);
        return;
      }
      const original = [
        '63addda9be058643b5f51c6e725a2ec8fc4cf37b8a68f2712ca77ec3a18cc568',
        '577f4430d0e37c3a28fc054f300a34cad0003df8bddbf28122789258b9efb2f2',
        '67f5867c989488e14d034a202a9f0c5cd5bd797ee4d2ccbd79aa3d4f9dbc4424',
        '29db9144ef87d2b59418d7df71993737eda3d351cd7da26d31bd4ba894d2af9e',
        '42b7eb8d5f0208e8b008ff4208d142761e38590da1749a21d4f351ef4f60fe4c'
];
      const readHashes = async () => (await db.pool.query<{hash:string}>(
        'SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at >= 1797250000000 ORDER BY created_at'
      )).rows.map(row => row.hash);
      if (origin === 'R05-lab') {
        // Synthetic fixture only. Mixed ledgers must fail even with explicit reconciliation.
        for (const [i, hash] of original.entries()) {
          await db.pool.query('UPDATE drizzle.__drizzle_migrations SET hash=$1 WHERE created_at=$2',
            [hash,1797250000000+i*1000]);
          if (i === 3) await expect(runMigrations(db.connectionString,{reconcileR05:true})).rejects.toThrow('MIGRATION_LEDGER_DIVERGED');
        }
      }
      if (origin === '0104') {
        const pending = { state: 'PENDING', appliedCount: 105, pending: ['0105_flow_authors','0106_jade_identity'] };
        expect(await inspectSchemaStatus(db.connectionString)).toMatchObject(pending);
        // Contention must leave the table, trigger, purge catalogue and journal unchanged.
        const writer = await db.pool.connect();
        try {
          await writer.query('BEGIN; LOCK TABLE public.memberships IN ROW EXCLUSIVE MODE');
          await expect(runMigrations(db.connectionString)).rejects.toMatchObject({cause: {code: '55P03'}});
        } finally {
          await writer.query('ROLLBACK');
          writer.release();
        }
        expect(await inspectSchemaStatus(db.connectionString)).toMatchObject(pending);
        expect((await db.pool.query(
          "SELECT to_regclass('public.flow_author_grants') AS tbl, " +
          "to_regprocedure('public.clear_flow_author_grant()') AS fn, " +
          "EXISTS(SELECT 1 FROM lifecycle_purge_catalogue WHERE table_name='flow_author_grants') AS listed"
        )).rows).toEqual([{tbl:null, fn:null, listed:false}]);
      } else if (origin !== 'QR') {
        await expect(runMigrations(db.connectionString)).rejects.toThrow('R05_RECONCILIATION_REQUIRED');
      }
      await runMigrations(db.connectionString,{ reconcileR05:origin !== 'QR' && origin !== '0104' });
      await runMigrations(db.connectionString);
      expect(await inspectSchemaStatus(db.connectionString)).toMatchObject({state:'CURRENT',compatible:true,appliedCount:107,appliedVersion:'0106_jade_identity'});
      if (origin === '0104') {
        expect((await db.pool.query('SELECT count(*)::int AS n FROM flow_author_grants')).rows).toEqual([{n:0}]);
        expect((await db.pool.query("SELECT count(*)::int AS n FROM pg_trigger WHERE tgname='clear_flow_author_grant' AND tgrelid='public.memberships'::regclass AND tgenabled='O'")).rows).toEqual([{n:1}]);
      }
      if (origin === 'R05-lab') expect(await readHashes()).toEqual([
        ...original,
        'e4a6d48ed2a7b323193f1a8b609fcb98a16e3e0b811aa12b65405c2a4b8a7d42', // 0104
        '26c5097fba538e43b89bc9a2e0c3e15f2381dbf76f5ac91c6932b804f0502b7a', // 0105
        '94401c66784175f50e13b89004446ba8e524d4a208829be28933a66cdc502e00', // 0106
      ]);
      const rows = await db.pool.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='messaging_media'::regclass AND conname='messaging_media_byte_size_check'");
      expect(rows.rows[0].def).toContain('20971520');
      expect((await db.pool.query("SELECT to_regclass('automation_ligo_origin') AS idx")).rows[0].idx).toBe('automation_ligo_origin');
    });
  } finally {
    await db.dispose();
    await rm(folder,{recursive:true,force:true});
  }
},60000);
