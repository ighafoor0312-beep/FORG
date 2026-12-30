import { runMigrations } from './migrate.js';

const url = process.env.DATABASE_ADMIN_URL;
if (!url) {
  console.error('DATABASE_ADMIN_URL is required');
  process.exit(1);
}
await runMigrations(url);
console.log('Migrations applied.');
