import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestProject } from 'vitest/node';
// @ts-expect-error plain JS helper shared with the dev script
import { ensureApiLogin, ensureWorkerLogin, startPostgres } from '../../../scripts/embedded-pg.mjs';
import { runMigrations } from '@foroz/db';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
    apiUrl: string;
    workerUrl: string;
  }
}

/** One throwaway PostgreSQL 17 per test run, migrated exactly as production is. */
export default async function setup(project: TestProject) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foroz-pg-'));
  const port = 55000 + Math.floor(Math.random() * 2000);
  const pg = await startPostgres({ dir, port, persistent: false });
  await runMigrations(pg.adminUrl);
  const apiUrl: string = await ensureApiLogin(pg.adminUrl);
  project.provide('adminUrl', pg.adminUrl);
  project.provide('apiUrl', apiUrl);
  project.provide('workerUrl', await ensureWorkerLogin(pg.adminUrl));
  return async () => {
    await pg.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  };
}
