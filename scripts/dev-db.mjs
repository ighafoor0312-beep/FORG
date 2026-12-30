// Runs a persistent local PostgreSQL on port 54329, applies migrations, creates the API and worker logins.
// Leave it running; Ctrl+C stops it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureApiLogin, ensureWorkerLogin, startPostgres } from './embedded-pg.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { runMigrations } = await import(path.join(root, 'packages/db/dist/index.js'));

const pgServer = await startPostgres({ dir: path.join(root, '.data/pg'), port: 54329 });
await runMigrations(pgServer.adminUrl);
const apiUrl = await ensureApiLogin(pgServer.adminUrl);
const workerUrl = await ensureWorkerLogin(pgServer.adminUrl);
console.log(`PostgreSQL ready.\n  DATABASE_ADMIN_URL=${pgServer.adminUrl}\n  DATABASE_URL=${apiUrl}\n  DATABASE_WORKER_URL=${workerUrl}`);

const shutdown = async () => { await pgServer.stop(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
