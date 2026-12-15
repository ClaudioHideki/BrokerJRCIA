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

it.each(['R05', 'QR', 'diverged'] as const)('consolidates the exact %s ledger without replaying either 0099', async origin => {
  const admin = requireTestDatabaseAdminUrl();
  const db = await createIsolatedPostgresDatabase(admin);
  const folder = await mkdtemp(join(tmpdir(), 'broker-r05-'));
  try {
    const source = resolve('apps/api/drizzle/migrations');
    const journal = JSON.parse(await readFile(join(source, 'meta/_journal.json'), 'utf8')) as {
      entries: Array<{idx: number; tag: string; when: number}>;
    };
    journal.entries = journal.entries.filter(entry => origin === 'QR'
      ? entry.when <= 1796126400000
      : entry.when <= 1797250004000 && entry.tag !== '0099_qr_media_20_mib');
    expect(journal.entries).toHaveLength(origin === 'QR' ? 99 : 103);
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
      if (origin === 'R05') {
        await expect(runMigrations(db.connectionString)).rejects.toThrow('R05_RECONCILIATION_REQUIRED');
      }
      await runMigrations(db.connectionString,{ reconcileR05:origin === 'R05' });
      await runMigrations(db.connectionString);
      expect(await inspectSchemaStatus(db.connectionString)).toMatchObject({state:'CURRENT',compatible:true,appliedCount:104});
      const rows = await db.pool.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='messaging_media'::regclass AND conname='messaging_media_byte_size_check'");
      expect(rows.rows[0].def).toContain('20971520');
      expect((await db.pool.query("SELECT to_regclass('automation_ligo_origin') AS idx")).rows[0].idx).toBe('automation_ligo_origin');
    });
  } finally {
    await db.dispose();
    await rm(folder,{recursive:true,force:true});
  }
},60000);
