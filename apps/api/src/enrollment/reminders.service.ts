import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { classSessions, withTenant, type DbHandle } from '@foroz/db';
import { DB } from '../common/db.module.js';
import { CONFIG, type AppConfig } from '../config.js';
import { queueReminders, REMINDER_LEAD_MS } from './notices.js';
import { describeError } from '../common/log-safe.js';

/**
 * Emails participants a day before each session. Runs every minute in each API
 * process. It is safe to run in several at once: each session is locked and
 * marked as reminded in the same transaction that queues the emails, so a
 * session is only ever reminded once (unless it moves; see SessionsService).
 */
@Injectable()
export class RemindersService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Reminders');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(@Inject(DB) private readonly handle: DbHandle, @Inject(CONFIG) private readonly config: AppConfig) {}

  onApplicationBootstrap() {
    const seconds = this.config.SESSION_REMINDER_POLL_SECONDS;
    if (seconds > 0) this.timer = setInterval(() => void this.tick(), seconds * 1000);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const sent = await this.runOnce();
      if (sent) this.logger.log(`Queued reminders for ${sent} session(s)`);
    } catch (err) {
      this.logger.error(`Reminder run failed: ${describeError(err)}`);
    } finally {
      this.running = false;
    }
  }

  /** Queues reminders for every session due one. Returns how many sessions were reminded. */
  async runOnce(): Promise<number> {
    const { rows } = await this.handle.pool.query<{ organization_id: string; session_id: string }>(
      'select organization_id, session_id from due_session_reminders(make_interval(secs => $1))', [REMINDER_LEAD_MS / 1000]);
    let reminded = 0;
    for (const due of rows) {
      const done = await withTenant(this.handle.db, { organizationId: due.organization_id, userId: null }, async (tx) => {
        // Check again under a lock: another process may have just done it, or it was cancelled.
        const [s] = await tx.select().from(classSessions).where(and(
          eq(classSessions.id, due.session_id), eq(classSessions.status, 'scheduled'), isNull(classSessions.reminderSentAt),
          sql`${classSessions.startsAt} > now()`,
        )).for('update', { skipLocked: true });
        if (!s) return false;
        await queueReminders(tx, s);
        await tx.update(classSessions).set({ reminderSentAt: new Date() }).where(eq(classSessions.id, s.id));
        return true;
      });
      if (done) reminded++;
    }
    return reminded;
  }
}
