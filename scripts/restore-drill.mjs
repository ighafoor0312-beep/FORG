#!/usr/bin/env node
/**
 * Restore drill: point-in-time recovery, end to end, on throwaway clusters.
 *
 *   pnpm build && node scripts/restore-drill.mjs
 *
 * 1. Starts a scratch PostgreSQL 17 with WAL archiving, applies the migrations and
 *    adds a tenant with a program and an application (phone encrypted).
 * 2. Takes an online base backup while it runs (pg_backup_start / pg_backup_stop).
 * 3. Makes more changes, notes the time, then simulates a disaster (deletes every program).
 * 4. Restores the backup into a new cluster and replays the WAL archive to just before
 *    the disaster.
 * 5. Checks the result: migrations, the data written after the backup is there, the
 *    disaster is not, row-level security and the API's login work, encrypted fields
 *    decrypt with the key (and not without it). Prints how long the restore took.
 *
 * Uses only the PostgreSQL server binaries (from embedded-postgres), so it runs where
 * pg_dump is not installed. A managed database does steps 2 and 4 for you; the checks in
 * step 5 are the part to repeat against a restored copy there (see docs/operations/backups-and-restore.md).
 * Never touches the dev database: everything lives in a temporary folder and is deleted.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { runMigrations } = await load('packages/db/dist/index.js');
const { provisionTenant } = await load('apps/api/dist/cli/provision-tenant.js');
const { FieldCipher } = await load('apps/api/dist/common/field-cipher.js');
const { createDb } = await load('packages/db/dist/index.js');
const { ensureApiLogin } = await load('scripts/embedded-pg.mjs');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'foroz-restore-drill-'));
const dirs = { source: path.join(work, 'source'), archive: path.join(work, 'wal-archive'), backup: path.join(work, 'base-backup'), restored: path.join(work, 'restored') };
fs.mkdirSync(dirs.archive);
const PORTS = { source: 54391, restored: 54392 };
const url = (port, db = 'foroz', user = 'postgres:postgres') => `postgres://${user}@localhost:${port}/${db}`;
const key = Buffer.alloc(32, 42).toString('base64');
const cipher = new FieldCipher(key);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push({ check: name, result: ok ? 'pass' : 'FAIL', detail }); };
const servers = [];

async function query(u, text, params) {
  const c = new pg.Client({ connectionString: u });
  await c.connect();
  try { return (await c.query(text, params)).rows; } finally { await c.end(); }
}

function server(dir, port) {
  const s = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'postgres', port, persistent: true, onLog: () => {} });
  servers.push(s);
  return s;
}

try {
  // 1. Source cluster with continuous archiving.
  console.log('1. Source cluster with WAL archiving, migrations and data…');
  const source = server(dirs.source, PORTS.source);
  await source.initialise();
  fs.appendFileSync(path.join(dirs.source, 'postgresql.conf'), `
wal_level = replica
archive_mode = on
archive_command = 'test ! -f "${dirs.archive}/%f" && cp "%p" "${dirs.archive}/%f"'
archive_timeout = 60
`);
  await source.start();
  await query(url(PORTS.source, 'postgres'), 'create database foroz');
  const admin = url(PORTS.source);
  await runMigrations(admin);
  await ensureApiLogin(admin);
  const handle = createDb(admin, { max: 1 });
  const tenant = await provisionTenant(handle.db, { slug: 'drill', name: 'Drill Org', ownerEmail: 'owner@drill.test', reason: 'restore drill' });
  await handle.close();
  const org = tenant.organizationId;
  const [{ id: program }] = await query(admin, "insert into programs (organization_id, name) values ($1, 'Before backup') returning id", [org]);
  const [{ id: app }] = await query(admin,
    `insert into applications (organization_id, program_id, applicant_user_id, full_name, phone, answers, status, submitted_at)
     values ($1, $2, $3, 'Restore Test', $4, $5, 'submitted', now()) returning id`,
    [org, program, tenant.ownerUserId, cipher.sealText(org, '+93 70 123 4567'), JSON.stringify(cipher.sealJson(org, { why: 'to learn' }))]);
  const [{ n: migrationsApplied }] = await query(admin, 'select count(*)::int as n from drizzle.__drizzle_migrations');

  // 2. Online base backup.
  console.log('2. Online base backup…');
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  await c.query("select pg_backup_start('restore-drill', true)");
  fs.cpSync(dirs.source, dirs.backup, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(dirs.source, src);
      return !(rel.startsWith(`pg_wal${path.sep}`) || rel === 'postmaster.pid' || rel === 'postmaster.opts');
    },
  });
  const [{ labelfile, spcmapfile }] = (await c.query('select labelfile, spcmapfile from pg_backup_stop(true)')).rows;
  await c.end();
  fs.writeFileSync(path.join(dirs.backup, 'backup_label'), labelfile);
  if (spcmapfile) fs.writeFileSync(path.join(dirs.backup, 'tablespace_map'), spcmapfile);
  fs.mkdirSync(path.join(dirs.backup, 'pg_wal', 'archive_status'), { recursive: true });

  // 3. Work after the backup, then the disaster.
  console.log('3. Changes after the backup, then a simulated disaster…');
  await query(admin, "insert into programs (organization_id, name) values ($1, 'After backup')", [org]);
  await sleep(1100);
  const [{ t: target }] = await query(admin, 'select clock_timestamp()::text as t');
  await sleep(1100);
  await query(admin, 'delete from programs'); // someone runs the wrong statement
  const [{ n: afterDisaster }] = await query(admin, 'select count(*)::int as n from programs');
  const [{ w: lastSegment }] = await query(admin, 'select pg_walfile_name(pg_switch_wal()) as w');
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dirs.archive, lastSegment)); i++) await sleep(100);
  check('WAL archived through the disaster', fs.existsSync(path.join(dirs.archive, lastSegment)), lastSegment);
  await source.stop();

  // 4. Restore to just before the disaster.
  console.log(`4. Restoring to ${target}…`);
  const t0 = Date.now();
  fs.cpSync(dirs.backup, dirs.restored, { recursive: true });
  fs.appendFileSync(path.join(dirs.restored, 'postgresql.conf'), `
archive_mode = off
restore_command = 'cp "${dirs.archive}/%f" "%p"'
recovery_target_time = '${target}'
recovery_target_action = 'promote'
`);
  fs.writeFileSync(path.join(dirs.restored, 'recovery.signal'), '');
  const restored = server(dirs.restored, PORTS.restored);
  await restored.start();
  const radmin = url(PORTS.restored);
  for (let i = 0; i < 100; i++) {
    const [{ r }] = await query(radmin, 'select pg_is_in_recovery() as r');
    if (!r) break;
    await sleep(100);
  }
  const restoreSeconds = (Date.now() - t0) / 1000;

  // 5. Checks.
  console.log('5. Checking the restored database…');
  check('Disaster happened on the source', afterDisaster === 0, `${afterDisaster} programs left`);
  const [{ n: migrations }] = await query(radmin, 'select count(*)::int as n from drizzle.__drizzle_migrations');
  check('All migrations present', migrations === migrationsApplied, `${migrations} of ${migrationsApplied}`);
  const names = (await query(radmin, 'select name from programs order by name')).map((r) => r.name);
  check('Data from before the backup restored', names.includes('Before backup'));
  check('Data written after the backup replayed from WAL', names.includes('After backup'));
  check('Disaster not replayed', names.length === 2, names.join(', '));
  const noRls = await query(radmin, `
    select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id'
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      and c.relname <> 'outbox_events'`); // by design: the API may only insert there, only the worker reads (rls.test.ts)
  check('Row-level security on every tenant table', noRls.length === 0, noRls.map((r) => r.relname).join(', '));
  const api = url(PORTS.restored, 'foroz', 'foroz_api:foroz_api_dev');
  const [{ n: unscoped }] = await query(api, 'select count(*)::int as n from programs');
  check('API login works; sees nothing without a tenant', unscoped === 0, `${unscoped} rows`);
  const ac = new pg.Client({ connectionString: api });
  await ac.connect();
  await ac.query('begin');
  await ac.query("select set_config('app.org_id', $1, true)", [org]);
  const scoped = (await ac.query('select count(*)::int as n from programs')).rows[0].n;
  await ac.query('commit');
  await ac.end();
  check('API login sees its tenant’s rows', scoped === 2, `${scoped} rows`);
  const [row] = await query(radmin, 'select phone, answers from applications where id = $1', [app]);
  check('Encrypted fields decrypt with the key', cipher.openText(org, row.phone) === '+93 70 123 4567' && cipher.openJson(org, row.answers).why === 'to learn');
  let wrongKeyFails = false;
  try { new FieldCipher(Buffer.alloc(32, 1).toString('base64')).openText(org, row.phone); } catch { wrongKeyFails = true; }
  check('…and not without it', wrongKeyFails && !row.phone.includes('123'));
  check('Restore time', true, `${restoreSeconds.toFixed(1)} s (copy + WAL replay)`);
} catch (err) {
  check('Drill ran to the end', false, err instanceof Error ? err.message : String(err));
} finally {
  for (const s of servers) await s.stop().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true });
}

console.table(results);
const failed = results.some((r) => r.result !== 'pass');
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
