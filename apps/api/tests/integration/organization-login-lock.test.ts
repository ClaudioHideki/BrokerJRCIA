import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {runMigrations } from '../../src/db/migrate.js';
import { createPostgresAuthRepository } from '../../src/modules/auth/repository.js';
import { withGlobalRoleLock } from './helpers/global-role-lock.js';
import { createIsolatedPostgresDatabase, type IsolatedPostgresDatabase, requireTestDatabaseAdminUrl } from './helpers/postgres.js';

const NOW = new Date('2030-01-01T00:00:00Z');
const expiry = new Date('2030-02-01T00:00:00Z');
function asRole(url: string, role: string) { const parsed = new URL(url); parsed.username = role; parsed.password = ''; return parsed.toString(); }

describe('organization selection during messaging', () => {
  let database: IsolatedPostgresDatabase;
  let authPool: Pool;
  let repository: ReturnType<typeof createPostgresAuthRepository>;
  beforeAll(async () => {
    const admin = requireTestDatabaseAdminUrl();
    database = await createIsolatedPostgresDatabase(admin);
    await withGlobalRoleLock(admin, () => runMigrations(database.connectionString));
    authPool = new Pool({ options:'-c lock_timeout=900ms',connectionString: asRole(database.connectionString, 'jrc_auth'), max: 6 });
    repository = createPostgresAuthRepository(authPool);
  });
  afterAll(async () => { await authPool?.end(); await database?.dispose(); });

  async function fixture() {
    const userId = randomUUID(); const otherId = randomUUID(); const orgs = [randomUUID(), randomUUID()];
    const email = `${userId}@example.test`;
    const connection = await database.pool.connect();
    try {
      await connection.query('BEGIN');
    await connection.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3),($4,$5,$3)', [userId,email,'old-synthetic-hash',otherId,`${otherId}@example.test`]);
    for (const id of orgs) {
      await connection.query("INSERT INTO organizations(id,name,slug) VALUES($1::uuid,'Synthetic',$1::text)", [id]);
      await connection.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'OWNER'),($1,$3,'VIEWER')", [id,userId,otherId]);
    }
      await connection.query('COMMIT');
    } catch (error) { await connection.query('ROLLBACK'); throw error; }
    finally { connection.release(); }
    return { userId, otherId, orgs, email };
  }
  async function selection(userId: string, version = 0) {
    const tokenHash = randomUUID();
    expect(await repository.createSelectionSession({ userId, tokenHash, expiresAt: expiry, expectedAuthVersion: version })).toBe(true);
    return tokenHash;
  }
  function consume(tokenHash: string, organizationId: string) {
    return repository.consumeSelection({ selectionTokenHash: tokenHash, organizationId, now: NOW, refreshTokenId: randomUUID(), refreshFamilyId: randomUUID(), refreshTokenHash: randomUUID(), refreshExpiresAt: expiry });
  }
  it('allows concurrent organization readers but fails closed on a status update',async()=>{
    const {userId,orgs}=await fixture();
    const id=orgs[0]!;
    const db=await database.pool.connect();
    try{
      const pending=await selection(userId);
      await db.query('BEGIN');
      await db.query('SELECT id FROM organizations WHERE id=$1 FOR SHARE',[id]);
      expect((await consume(pending,id)).outcome).toBe('SELECTED');
      await db.query('ROLLBACK');
      expect((await consume(pending,id)).outcome).toBe('REUSED');
      const second=await selection(userId);
      await db.query('BEGIN');
      await db.query("UPDATE organizations SET status='SUSPENDED' WHERE id=$1",[id]);
      await expect(consume(second,id)).rejects.toMatchObject({code:'55P03'});
      await db.query('COMMIT');
      expect((await consume(second,id)).outcome).toBe('INVALID');
    }finally{await db.query('ROLLBACK');db.release();}
  });
});
