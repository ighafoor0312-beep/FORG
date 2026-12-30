import { connectionConfig } from './client.js';
import { runMigrations } from './migrate.js';
import pg from 'pg';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error('DATABASE_ADMIN_URL is required');
  process.exit(1);
}
await runMigrations(url);
console.log('Migrations applied.');

/**
 * On a managed database the login users are made in the provider's control panel;
 * name them here and each gets its group role (no other rights). Safe to repeat.
 */
const logins: Array<[string | undefined, string]> = [
  [process.env.DATABASE_APP_LOGIN, 'foroz_app'],
  [process.env.DATABASE_WORKER_LOGIN, 'foroz_worker'],
];
if (logins.some(([login]) => login)) {
  const client = new pg.Client(connectionConfig(url));
  await client.connect();
  try {
    for (const [login, group] of logins) {
      if (!login) continue;
      if (!/^[a-z_][a-z0-9_]{0,62}$/.test(login)) throw new Error(`not a plain role name: ${login}`);
      const { rows } = await client.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1', [login]);
      if (!rows[0]) throw new Error(`login ${login} does not exist; create it first`);
      if (rows[0].rolsuper || rows[0].rolbypassrls) throw new Error(`login ${login} can bypass row-level security; use an ordinary user`);
      await client.query(`GRANT ${group} TO "${login}"`);
      console.log(`${login} is in ${group}.`);
    }
  } finally {
    await client.end();
  }
}
