import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DbHandle } from '@foroz/db';
import { SENSITIVE_TYPES, type OutboxEventMap, type OutboxEventType } from '../outbox/index.js';
import { describeError } from '../common/log-safe.js';

export type Handlers = { [T in OutboxEventType]: (payload: OutboxEventMap[T]) => Promise<void> };

/** The event cannot succeed (bad address, expired, unknown type): stop without retrying. */
export class GiveUp extends Error {
  override name = 'GiveUp';
}

interface Claimed {
  id: string;
  type: string;
  payload: unknown;
  attempts: number;
}

export interface WorkerOptions {
  batchSize?: number;
  /** How long a claimed event stays hidden from other workers; a crashed worker's events reappear after it. */
  leaseSeconds?: number;
  maxAttempts?: number;
  /** Delete finished events older than this. */
  retentionDays?: number;
}

/** Retry delay after the n-th failed attempt: 10 s, 20 s, 40 s ... capped at 15 minutes. */
export const backoffSeconds = (attempts: number) => Math.min(10 * 2 ** (attempts - 1), 15 * 60);

/**
 * Delivers outbox events at least once. Several workers can run at the same time:
 * claiming uses FOR UPDATE SKIP LOCKED plus a lease, so each event goes to one worker.
 */
export class OutboxWorker {
  private readonly logger = new Logger('Outbox');
  private readonly opts: Required<WorkerOptions>;

  constructor(
    private readonly handle: DbHandle,
    private readonly handlers: Handlers,
    opts: WorkerOptions = {},
  ) {
    this.opts = { batchSize: 20, leaseSeconds: 60, maxAttempts: 8, retentionDays: 7, ...opts };
  }

  /** Processes one batch. Returns how many events it handled. */
  async runOnce(): Promise<number> {
    const { rows } = await this.handle.pool.query<Claimed>(
      `UPDATE outbox_events
          SET attempts = attempts + 1,
              available_at = now() + make_interval(secs => $2)
        WHERE id IN (
          SELECT id FROM outbox_events
           WHERE processed_at IS NULL AND failed_at IS NULL AND available_at <= now()
           ORDER BY available_at
           LIMIT $1
           FOR UPDATE SKIP LOCKED)
      RETURNING id, type, payload, attempts`,
      [this.opts.batchSize, this.opts.leaseSeconds],
    );
    for (const event of rows) await this.process(event);
    return rows.length;
  }

  private async process(event: Claimed) {
    const handler = this.handlers[event.type as OutboxEventType] as ((p: unknown) => Promise<void>) | undefined;
    try {
      if (!handler) throw new GiveUp(`No handler for event type "${event.type}"`);
      await handler(event.payload);
      await this.finish(event, 'processed_at', null);
    } catch (err) {
      const message = describeError(err);
      const permanent = err instanceof GiveUp || (err instanceof Error && err.name === 'PermanentMailError');
      if (permanent || event.attempts >= this.opts.maxAttempts) {
        this.logger.error(`Gave up on ${event.type} ${event.id} after ${event.attempts} attempt(s): ${message}`);
        await this.finish(event, 'failed_at', message);
      } else {
        this.logger.warn(`Retrying ${event.type} ${event.id} (attempt ${event.attempts}): ${message}`);
        await this.handle.pool.query(
          `UPDATE outbox_events SET last_error = $2, available_at = now() + make_interval(secs => $3) WHERE id = $1`,
          [event.id, message, backoffSeconds(event.attempts)],
        );
      }
    }
  }

  private async finish(event: Claimed, column: 'processed_at' | 'failed_at', error: string | null) {
    const redact = SENSITIVE_TYPES.has(event.type as OutboxEventType);
    await this.handle.db.execute(sql`
      UPDATE outbox_events
         SET ${sql.raw(column)} = now(),
             last_error = ${error},
             payload = CASE WHEN ${redact} THEN '{"redacted":true}'::jsonb ELSE payload END
       WHERE id = ${event.id}`);
  }

  /** Removes finished events past the retention period. */
  async purge(): Promise<number> {
    const res = await this.handle.pool.query(
      `DELETE FROM outbox_events
        WHERE coalesce(processed_at, failed_at) < now() - make_interval(days => $1)`,
      [this.opts.retentionDays],
    );
    return res.rowCount ?? 0;
  }
}
