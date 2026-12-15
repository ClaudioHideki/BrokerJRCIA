import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readMigrationFiles } from 'drizzle-orm/migrator';
import { Client } from 'pg';

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
const defaultMigrationsFolder = resolve(moduleDirectory, '../../drizzle/migrations');

export interface ExpectedMigration {
  name: string;
  hash: string;
  createdAt: number;
}

export interface AppliedMigration {
  hash: string;
  createdAt: number;
}

export interface MigrationStatus {
  state: 'CURRENT' | 'PENDING' | 'DIVERGED';
  compatible: boolean;
  expectedVersion: string | null;
  appliedVersion: string | null;
  expectedCount: number;
  appliedCount: number;
  pending: string[];
}

// ADR 0012: the first R05 LAB build (bcf8ce0) used mixed line endings.
// Only the complete original cohort is equivalent. Never rewrite ledger rows.
const r05Lab = [
  { name: '0099_ligo_origin', createdAt: 1797250000000,
    canonical: '74e1c68d65d8617990de7193e778d1c82aa93c5f01efc9003e70db57da37166c',
    original: '63addda9be058643b5f51c6e725a2ec8fc4cf37b8a68f2712ca77ec3a18cc568' },
  { name: '0100_bot_description', createdAt: 1797250001000,
    canonical: 'bdefbfb173d35a44395b266a87003c606b291a0ebd3b194afbd998f2ca4b3468',
    original: '577f4430d0e37c3a28fc054f300a34cad0003df8bddbf28122789258b9efb2f2' },
  { name: '0101_meta_inboxes', createdAt: 1797250002000,
    canonical: '101ce9d2f13969403a8904497ae2b10acab496a655ac467fcb4835b88334f74e',
    original: '67f5867c989488e14d034a202a9f0c5cd5bd797ee4d2ccbd79aa3d4f9dbc4424' },
  { name: '0102_meta_inbox_lifecycle', createdAt: 1797250003000,
    canonical: 'd9a9467402220a911e3c03c546f4accd7414d913ea316b2475e239766237d738',
    original: '29db9144ef87d2b59418d7df71993737eda3d351cd7da26d31bd4ba894d2af9e' },
  { name: '0103_meta_flow_waits', createdAt: 1797250004000,
    canonical: '5bd2ce8ecd8c6f6bbbe304a24f0d67e6015fcf88aaf61a6ab1313a1e212afcdf',
    original: '42b7eb8d5f0208e8b008ff4208d142761e38590da1749a21d4f351ef4f60fe4c' },
] as const;

function matchesOriginalR05(expected: ExpectedMigration[], applied: AppliedMigration[], start: number) {
  return (start === 98 || start === 99) && r05Lab.every((pair, offset) => {
    const target = expected[start + offset];
    const actual = applied[start + offset];
    return target?.name === pair.name && target.createdAt === pair.createdAt
      && target.hash === pair.canonical && actual?.createdAt === pair.createdAt
      && actual.hash === pair.original;
  });
}

export function compareMigrationStatus(
  expectedInput: readonly ExpectedMigration[],
  appliedInput: readonly AppliedMigration[],
): MigrationStatus {
  const expected = [...expectedInput].sort((left, right) => left.createdAt - right.createdAt);
  const applied = [...appliedInput].sort((left, right) => left.createdAt - right.createdAt);
  const start = expected.findIndex(entry => entry.name === r05Lab[0].name);
  const originalR05 = matchesOriginalR05(expected, applied, start);
  const prefixMatches = applied.length <= expected.length && applied.every((migration, index) => {
    const expectedMigration = expected[index];
    if (originalR05 && index >= start && index < start + r05Lab.length) return true;
    return expectedMigration?.hash === migration.hash
      && expectedMigration.createdAt === migration.createdAt;
  });
  const appliedVersion = prefixMatches && applied.length > 0
    ? expected[applied.length - 1]?.name ?? null
    : null;
  const pending = prefixMatches
    ? expected.slice(applied.length).map(({ name }) => name)
    : [];
  const current = prefixMatches && pending.length === 0;

  return {
    state: current ? 'CURRENT' : prefixMatches ? 'PENDING' : 'DIVERGED',
    compatible: current,
    expectedVersion: expected.at(-1)?.name ?? null,
    appliedVersion,
    expectedCount: expected.length,
    appliedCount: applied.length,
    pending,
  };
}

interface Journal {
  entries: Array<{ tag: string; when: number }>;
}

export async function loadExpectedMigrations(
  migrationsFolder = defaultMigrationsFolder,
): Promise<ExpectedMigration[]> {
  const journal = JSON.parse(
    await readFile(resolve(migrationsFolder, 'meta/_journal.json'), 'utf8'),
  ) as Journal;
  const files = readMigrationFiles({ migrationsFolder });
  if (journal.entries.length !== files.length) {
    throw new Error('MIGRATION_MANIFEST_MISMATCH');
  }
  return journal.entries.map((entry, index) => ({
    name: entry.tag,
    createdAt: entry.when,
    hash: files[index]!.hash,
  }));
}

export async function inspectSchemaStatus(
  connectionString: string,
  migrationsFolder = defaultMigrationsFolder,
): Promise<MigrationStatus> {
  const expected = await loadExpectedMigrations(migrationsFolder);
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const table = await client.query<{ present: boolean }>(
      "SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present",
    );
    const applied = table.rows[0]?.present
      ? (await client.query<{ hash: string; created_at: string }>(
          'SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at',
        )).rows.map((row) => ({ hash: row.hash, createdAt: Number(row.created_at) }))
      : [];
    await client.query('COMMIT');
    return compareMigrationStatus(expected, applied);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

const entrypoint = process.argv[1];
if (entrypoint && pathToFileURL(resolve(entrypoint)).href === import.meta.url) {
  const connectionString = process.env.SCHEMA_STATUS_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) {
    console.error(JSON.stringify({ state: 'UNAVAILABLE', code: 'SCHEMA_STATUS_DATABASE_URL_REQUIRED' }));
    process.exitCode = 2;
  } else {
    try {
      const status = await inspectSchemaStatus(connectionString);
      console.log(JSON.stringify(status, null, 2));
      if (!status.compatible) process.exitCode = 1;
    } catch {
      console.error(JSON.stringify({ state: 'UNAVAILABLE', code: 'SCHEMA_STATUS_UNAVAILABLE' }));
      process.exitCode = 2;
    }
  }
}
