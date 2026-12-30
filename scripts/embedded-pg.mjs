// Real PostgreSQL 17 binaries from npm, for machines without Docker (dev and tests).
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

/**
 * Starts PostgreSQL and makes sure `database` exists.
 * Returns the admin URL and a stop function.
 */
export async function startPostgres({ dir, port, database = 'foroz', persistent = true }) {
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent,
    onLog: () => {},
  });
  const fs = await import('node:fs');
  if (!fs.existsSync(`${dir}/PG_VERSION`)) await server.initialise();
  await server.start();
  const client = new pg.Client({ connectionString: `postgres://postgres:postgres@localhost:${port}/postgres` });
  await client.connect();
  const exists = await client.query('select 1 from pg_database where datname = $1', [database]);
  if (exists.rowCount === 0) await client.query(`create database "${database}"`);
  await client.end();
  return {
    adminUrl: `postgres://postgres:postgres@localhost:${port}/${database}`,
    stop: () => server.stop(),
  };
}

/**
 * Creates a login role as a member of a group role that the migrations create
 * (foroz_app for the API, foroz_worker for the outbox worker).
 * In production the operator does this with a secret password, never a migration.
 */
export async function ensureLogin(adminUrl, { user, password, group }) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const exists = await client.query('select 1 from pg_roles where rolname = $1', [user]);
    if (exists.rowCount === 0) {
      await client.query(`create role "${user}" login nobypassrls password '${password.replaceAll("'", "''")}'`);
    }
    await client.query(`grant "${group}" to "${user}"`);
  } finally {
    await client.end();
  }
  const u = new URL(adminUrl);
  u.username = user;
  u.password = password;
  return u.toString();
}

export const ensureApiLogin = (adminUrl) =>
  ensureLogin(adminUrl, { user: 'foroz_api', password: 'foroz_api_dev', group: 'foroz_app' });

export const ensureWorkerLogin = (adminUrl) =>
  ensureLogin(adminUrl, { user: 'foroz_worker_login', password: 'foroz_worker_dev', group: 'foroz_worker' });
