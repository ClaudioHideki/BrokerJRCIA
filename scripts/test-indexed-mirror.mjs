import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const docker = (...args) => execFileSync('docker', args, { cwd, encoding: 'utf8', timeout: 30000 }).trim();
const host = docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
if (process.env.DOCKER_HOST || !/^(npipe|unix):/.test(host)) throw new Error('Use um Docker local.');
// No application volumes. Only the ephemeral database is published, on loopback.
const password = randomBytes(32).toString('hex');
const id = execFileSync('docker', ['run', '--pull=never', '--rm', '-d', '--tmpfs', '/var/lib/postgresql/data',
  '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', 'postgres:16-alpine'],
  { cwd, encoding:'utf8', env:{ ...process.env, POSTGRES_PASSWORD: password } }).trim();
if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Unexpected container ID');
try {
  const port = /^127\.0\.0\.1:(\d+)$/.exec(docker('port', id, '5432/tcp'))?.[1];
  if (!port) throw new Error('Missing loopback mapping');
  for (let i = 0; ; i++) {
    if (spawnSync('docker', ['exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
      { stdio:'ignore', timeout:5000 }).status === 0) break;
    if (i >= 45) throw new Error('PostgreSQL unavailable');
    await wait(500);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(META_|PG|.*DATABASE_URL|REDIS_URL|NODE_OPTIONS|TEST_DATABASE_)/i.test(key)));
  // The project's test pools switch roles on the same disposable cluster.
  const bootstrap = ['jrc_app','jrc_lifecycle','jrc_platform','jrc_auth']
    .map(role => "CREATE ROLE " + role + " LOGIN NOINHERIT PASSWORD '" + password + "';").join('\n');
  execFileSync('docker', ['exec','-i',id,'psql','-Xq','-v','ON_ERROR_STOP=1','-U','postgres'],
    { input:bootstrap, timeout:15000 });
  env.TEST_ONLINE_MIRROR_INDEXES = '1';
  env.PGPASSWORD = password;
  env.TEST_DATABASE_ADMIN_URL = 'postgresql://postgres@127.0.0.1:' + port + '/postgres';
  const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs','run',
    '--config','vitest.integration.config.ts','--maxWorkers=1',
    'apps/api/tests/integration/branef-mirror-filter.test.ts',...(process.argv.includes('--all') ? ['apps/api/tests/integration/individual-mirror-lane.test.ts','apps/api/tests/integration/permanent-reentry.test.ts'] : [])],
    { cwd, env, stdio:'inherit', timeout:480000 });
  process.exitCode = result.status ?? 1;
} finally {
  docker('stop', '-t', '3', id);
}
