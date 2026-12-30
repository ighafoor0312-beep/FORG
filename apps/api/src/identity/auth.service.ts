import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { loginCodes, sessions, users, type DbHandle } from '@foroz/db';
import { DB } from '../common/db.module.js';
import { randomToken, safeEqualHex, sha256, sixDigitCode } from '../common/crypto.js';
import { CONFIG, type AppConfig } from '../config.js';
import type { Locale } from '@foroz/contracts';
import { enqueue } from '../outbox/index.js';

const CODE_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 5;
const WINDOW_MS = 15 * 60 * 1000;
const TOUCH_AFTER_MS = 5 * 60 * 1000;

const INVALID = () => new BadRequestException({ detail: 'The code is invalid or has expired.' });

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.handle.db;
  }

  /**
   * Always succeeds from the caller's view, so it never reveals whether an email has an account.
   * The email is queued in the same transaction as the code; the worker delivers it.
   */
  async requestCode(email: string, locale: Locale = 'en'): Promise<void> {
    const since = new Date(Date.now() - WINDOW_MS);
    const [recent] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(loginCodes)
      .where(and(eq(loginCodes.email, email), gt(loginCodes.createdAt, since)));
    if ((recent?.n ?? 0) >= MAX_CODES_PER_WINDOW) return;

    const code = sixDigitCode();
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.db.transaction(async (tx) => {
      await tx.insert(loginCodes).values({ email, codeHash: sha256(code), expiresAt });
      await enqueue(tx, 'email.sign_in_code', { to: email, code, locale, expiresAt: expiresAt.toISOString() });
    });
  }

  async verifyCode(email: string, code: string): Promise<{ token: string; userId: string }> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(loginCodes)
        .where(and(eq(loginCodes.email, email), isNull(loginCodes.consumedAt), gt(loginCodes.expiresAt, new Date())))
        .orderBy(desc(loginCodes.createdAt))
        .limit(1)
        .for('update');
      if (!row || row.attempts >= MAX_ATTEMPTS) throw INVALID();
      if (!safeEqualHex(row.codeHash, sha256(code))) {
        await tx.update(loginCodes).set({ attempts: row.attempts + 1 }).where(eq(loginCodes.id, row.id));
        // Commit the attempt count even though we reject.
        return { token: '', userId: '' };
      }
      await tx.update(loginCodes).set({ consumedAt: new Date() }).where(eq(loginCodes.id, row.id));

      await tx.insert(users).values({ email }).onConflictDoNothing({ target: users.email });
      const [user] = await tx.select().from(users).where(eq(users.email, email));
      if (!user || user.status !== 'active') throw INVALID();
      await tx.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, user.id));

      const token = randomToken();
      await tx.insert(sessions).values({ userId: user.id, tokenHash: sha256(token), expiresAt: this.idleExpiry() });
      return { token, userId: user.id };
    }).then((r) => {
      if (!r.token) throw INVALID();
      return r;
    });
  }

  /** Returns the session's user, sliding the idle expiry forward. */
  /**
   * The session behind a cookie, if it is still valid. Sessions slide: use extends
   * them by SESSION_IDLE_HOURS (written at most every few minutes), but never past
   * SESSION_MAX_DAYS after sign-in. `extendedUntil` is set when the expiry moved, so
   * the caller can renew the cookie to match.
   */
  async resolveSession(token: string, now = new Date()) {
    const [row] = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)));
    if (!row || row.user.status !== 'active') return null;
    const hardLimit = this.hardLimit(row.session.createdAt);
    if (hardLimit <= now) return null;
    let extendedUntil: Date | null = null;
    if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
      const idle = new Date(now.getTime() + this.config.SESSION_IDLE_HOURS * 3600 * 1000);
      extendedUntil = idle < hardLimit ? idle : hardLimit;
      await this.db
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt: extendedUntil })
        .where(eq(sessions.id, row.session.id));
    }
    return { sessionId: row.session.id, userId: row.user.id, email: row.user.email, secondFactorAt: row.session.secondFactorAt, extendedUntil };
  }

  private hardLimit(createdAt: Date) {
    return new Date(createdAt.getTime() + this.config.SESSION_MAX_DAYS * 24 * 3600 * 1000);
  }

  async revokeSession(sessionId: string) {
    await this.db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId));
  }

  private idleExpiry() {
    return new Date(Date.now() + this.config.SESSION_IDLE_HOURS * 3600 * 1000);
  }
}
