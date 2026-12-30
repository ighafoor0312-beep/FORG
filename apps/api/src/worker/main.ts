import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createDb } from '@foroz/db';
import { createMailer, loadWorkerConfig } from './config.js';
import { createHandlers } from './handlers.js';
import { OutboxWorker } from './outbox-worker.js';
import { describeError } from '../common/log-safe.js';

const logger = new Logger('Worker');
const config = loadWorkerConfig();
const handle = createDb(config.DATABASE_WORKER_URL, { max: 2 });
const worker = new OutboxWorker(handle, createHandlers(createMailer(config), config.WEB_BASE_URL));

let stopping = false;
const stop = () => { stopping = true; };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

logger.log(`Outbox worker started (mail: ${config.MAIL_PROVIDER})`);
let lastPurge = 0;
while (!stopping) {
  try {
    const handled = await worker.runOnce();
    if (Date.now() - lastPurge > 3600_000) {
      lastPurge = Date.now();
      const purged = await worker.purge();
      if (purged) logger.log(`Purged ${purged} finished event(s)`);
    }
    // Keep going straight away while there is a backlog.
    if (handled > 0) continue;
  } catch (err) {
    logger.error(`Batch failed: ${describeError(err)}`);
  }
  await new Promise((r) => setTimeout(r, config.WORKER_POLL_MS));
}
await handle.close();
logger.log('Outbox worker stopped');
