import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { compareMigrationStatus, loadExpectedMigrations, type AppliedMigration, type ExpectedMigration } from './schema-status.js';

const baseline = '0096_chatwoot_live_claim_streak';
const targets = ['0097_qr_dispatch_trace', '0098_human_group_ingress'];
const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../../drizzle/migrations');

export function plan0098(expected: ExpectedMigration[], applied: AppliedMigration[], approved: string[]) {
  if (expected.length !== 98 || expected[95]?.name !== baseline || approved.length !== 2 ||
      targets.some((name, i) => expected[96 + i]?.name !== name || expected[96 + i]?.hash !== approved[i])) {
    throw new Error('UPGRADE_MANIFEST_MISMATCH');
  }
  const status = compareMigrationStatus(expected, applied);
  if (status.state === 'CURRENT') return 'CURRENT';
  if (status.state !== 'PENDING' || status.appliedVersion !== baseline ||
      targets.some((name, i) => status.pending[i] !== name) || status.pending.length !== 2) {
    throw new Error('UPGRADE_BASELINE_MISMATCH');
  }
  return 'PENDING';
}

interface UpgradeTarget {
  connectionString: string;
  database: string;
  organizationId: string;
  sharedInventory?: { count: number; sha256: string };
}

export function sharedInventoryForMode(mode: string | undefined, env: NodeJS.ProcessEnv): UpgradeTarget['sharedInventory'] {
  if (mode === '--check' || mode === '--apply') return undefined;
  if (mode !== '--check-shared' && mode !== '--apply-shared') throw new Error('UPGRADE_INPUT_REQUIRED');
  const rawCount = env.UPGRADE_ORGANIZATION_COUNT ?? '';
  const count = Number(rawCount);
  const sha256 = env.UPGRADE_INVENTORY_SHA256 ?? '';
  if (!/^[1-9][0-9]*$/.test(rawCount) || !Number.isSafeInteger(count) || count < 2 || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('UPGRADE_INVENTORY_APPROVAL_REQUIRED');
  }
  return { count, sha256 };
}

export function plan0104(expected: ExpectedMigration[], applied: AppliedMigration[], approved:string[]) {
  if(expected.length!==105 || expected[103]?.name!=='0103_meta_flow_waits' ||
    expected[104]?.name!=='0104_login_organization_share' || approved.length!==1 || approved[0]!==expected[104].hash)
    throw new Error('UPGRADE_MANIFEST_MISMATCH');
  if(applied.some((row,i)=>row.hash!==expected[i]?.hash || row.createdAt!==expected[i]?.createdAt)) throw new Error('UPGRADE_BASELINE_MISMATCH');
  const status=compareMigrationStatus(expected,applied);
  if(status.state==='CURRENT') return 'CURRENT';
  if(status.state!=='PENDING'||status.appliedCount!==104) throw new Error('UPGRADE_BASELINE_MISMATCH');
  return 'PENDING';
}

type UpgradeOptions = { apply: false } | { apply: true; approved: string[] };

export function upgrade0098(target:UpgradeTarget,options:UpgradeOptions) {
  return boundedUpgrade(target,options,98);
}

export function upgrade0104(target:UpgradeTarget,options:UpgradeOptions) {
  return boundedUpgrade(target,options,105);
}

async function boundedUpgrade(target:UpgradeTarget,options:UpgradeOptions,version:98|105) {
  const manifest=await loadExpectedMigrations(folder);
  // Keep the historical command pinned to its original two SQL files.
  const expected=version===98?manifest.slice(0,98):manifest;
  const plan=version===98?plan0098:plan0104;
  const steps=expected.slice(version===98?96:104);
  const hashes = steps.map(migration => migration.hash);
  const client = new Client({ connectionString: target.connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query(options.apply ? 'BEGIN' : 'BEGIN READ ONLY');
    await client.query("SET LOCAL lock_timeout='1s'; SET LOCAL statement_timeout='10s'; SET LOCAL idle_in_transaction_session_timeout='10s'");
    await client.query('SET LOCAL ROLE jrc_migrator; SET LOCAL search_path TO public');
    if ((await client.query('SELECT current_database() = $1 AS matched', [target.database])).rows[0]?.matched !== true) {
      throw new Error('UPGRADE_DATABASE_MISMATCH');
    }
    if (options.apply) {
      // Freeze only the tenant inventory and migration journal during the short transaction.
      await client.query('LOCK TABLE public.organizations IN SHARE MODE NOWAIT');
      await client.query('LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT');
    }
    // FORCE RLS also applies to the owner. Prove that the migrator can enumerate all organizations
    // before comparing the authorized inventory. No tenant identifiers leave the database.
    const visibility = await client.query(`SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_policy
      WHERE polrelid='public.organizations'::regclass AND polname='organizations_migrator_integrity'
      AND 'jrc_migrator'::regrole::oid = ANY(polroles) AND polpermissive AND polcmd IN ('*','r')
      AND pg_catalog.pg_get_expr(polqual,polrelid)='true')
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid='public.organizations'::regclass
        AND NOT polpermissive AND polcmd IN ('*','r')) AS complete`);
    if (visibility.rows[0]?.complete !== true) throw new Error('UPGRADE_TENANT_INVENTORY_UNVERIFIED');
    const inventory = target.sharedInventory;
    const scope = inventory
      ? await client.query(`SELECT count(*) = $2::bigint AND bool_or(id = $1::uuid)
          AND encode(sha256(convert_to(string_agg(id::text, ',' ORDER BY id), 'UTF8')), 'hex') = $3 AS matched
          FROM public.organizations`, [target.organizationId, inventory.count, inventory.sha256])
      : await client.query('SELECT count(*) = 1 AND bool_and(id = $1::uuid) AS matched FROM public.organizations', [target.organizationId]);
    if (scope.rows[0]?.matched !== true) throw new Error('UPGRADE_ORGANIZATION_MISMATCH');
    const journal = await client.query<{hash: string; created_at: string}>('SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at');
    const state = plan(expected, journal.rows.map(row => ({hash: row.hash, createdAt: Number(row.created_at)})), options.apply ? options.approved : hashes);
    if (options.apply && state === 'PENDING') {
      for (const migration of steps) {
        const sql = await readFile(resolve(folder, migration.name + '.sql'), 'utf8');
        if (createHash('sha256').update(sql).digest('hex') !== migration.hash) throw new Error('UPGRADE_MANIFEST_MISMATCH');
        await client.query(sql);
        await client.query('INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)', [migration.hash, migration.createdAt]);
      }
    }
    await client.query('COMMIT');
    return { state: options.apply ? 'CURRENT' : state, hashes };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    const mode = args[0];
    const { MIGRATION_DATABASE_URL: connectionString, UPGRADE_DATABASE: database, UPGRADE_ORGANIZATION_ID: organizationId } = process.env;
    if (args.length !== 1 || !connectionString || !database || !organizationId) {
      throw new Error('UPGRADE_INPUT_REQUIRED');
    }
    const sharedInventory = sharedInventoryForMode(mode, process.env);
    const options = mode === '--check' || mode === '--check-shared' ? { apply: false as const } : { apply: true as const,
      approved: [process.env.APPROVED_0097_SHA256 ?? '', process.env.APPROVED_0098_SHA256 ?? ''] };
    console.log(JSON.stringify(await upgrade0098({connectionString, database, organizationId, ...(sharedInventory ? {sharedInventory} : {})}, options)));
  } catch (error) {
    const pgCode = (error as {code?: string})?.code;
    const diagnostic = error instanceof Error && /^UPGRADE_[A-Z_]+$/.test(error.message) ? error.message :
      pgCode && /^[0-9A-Z]{5}$/.test(pgCode) ? pgCode : 'UPGRADE_FAILED';
    console.error(JSON.stringify({code: diagnostic}));
    process.exitCode = 1;
  }
}
