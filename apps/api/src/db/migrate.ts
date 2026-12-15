import { createHash } from 'node:crypto';
import { compareMigrationStatus, loadExpectedMigrations } from './schema-status.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = resolve(moduleDirectory, '../../drizzle/migrations');
const roleBootstrapFile = resolve(moduleDirectory, '../../../../infra/app/postgres/init-roles.sql');

// Drizzle uses the most recent timestamp as its lower bound. R05 already
// passed the earlier QR timestamp, so running the normal migrator alone
// would silently leave the QR media constraints behind.
async function checkConsolidation(client: Client, reconcile: boolean): Promise<void> {
  const present = await client.query("SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present");
  if (!present.rows[0].present) return;
  const expected = await loadExpectedMigrations(migrationsFolder);
  const qr = expected.find(m => m.name === '0099_qr_media_20_mib');
  const r05 = expected.filter(m => m.createdAt <= 1797250004000 && m !== qr);
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout='1s'; SET LOCAL statement_timeout='10s'; SET LOCAL search_path=public");
    await client.query('LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT');
    const ledger = await client.query<{hash:string; created_at:string}>(
      'SELECT hash,created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at',
    );
    const applied = ledger.rows.map(row => ({hash:row.hash,createdAt:Number(row.created_at)}));
    if (compareMigrationStatus(expected,applied).state === 'DIVERGED') {
      if (!qr || qr.createdAt !== 1796126400000 || r05.length !== 103 ||
          compareMigrationStatus(r05,applied).state !== 'CURRENT') {
        throw new Error('MIGRATION_LEDGER_DIVERGED');
      }
      if (!reconcile) throw new Error('R05_RECONCILIATION_REQUIRED');
      const sql = await readFile(resolve(migrationsFolder,qr.name+'.sql'),'utf8');
      if (qr.hash !== '6eb51f165512e15f54b0dc290eceaf72a0a08cb72c717fd7616dba0e417fdaf6' ||
          createHash('sha256').update(sql).digest('hex') !== qr.hash) throw new Error('QR_MIGRATION_HASH_MISMATCH');
      await client.query(sql);
      await client.query('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)',[qr.hash,qr.createdAt]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export async function runMigrations(connectionString: string, options: {reconcileR05?: boolean} = {}): Promise<void> {
  const client = new Client({ connectionString });
  let connected = false;
  try {
    await client.connect();
    connected = true;
    await client.query(await readFile(roleBootstrapFile, 'utf8'));

    const access = await client.query<{ can_set_role: boolean }>(
      "select pg_has_role(current_user, 'jrc_migrator', 'SET') as can_set_role",
    );
    if (access.rows[0]?.can_set_role !== true) {
      throw new Error('Migration connection cannot SET ROLE jrc_migrator');
    }

    await client.query('set role jrc_migrator');
    const identity = await client.query<{ current_user: string }>('select current_user');
    if (identity.rows[0]?.current_user !== 'jrc_migrator') {
      throw new Error('Migration connection did not assume jrc_migrator');
    }

    await checkConsolidation(client,options.reconcileR05 === true);
    await migrate(drizzle(client), {
      migrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
  } finally {
    if (connected) {
      try {
        await client.query('reset role');
      } finally {
        await client.end();
      }
    }
  }
}

const entrypoint = process.argv[1];
if (entrypoint && pathToFileURL(resolve(entrypoint)).href === import.meta.url) {
  const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('TEST_DATABASE_URL or DATABASE_URL is required');
  }
  await runMigrations(connectionString,{reconcileR05:process.argv.includes('--reconcile-r05')});
}
