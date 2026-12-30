import { ConflictException, BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { sessions, userRecoveryCodes, userTotp, withUser, type DbHandle, type Tx } from '@foroz/db';
import { DB } from '../common/db.module.js';
import { FieldCipher } from '../common/field-cipher.js';
import { sha256 } from '../common/crypto.js';
import type { AuthContext } from '../common/request.js';
import { CONFIG, type AppConfig } from '../config.js';
import { matchTotp, newTotpSecret, normalizeRecoveryCode, otpauthUri, recoveryCode } from './totp.js';

export const MAX_SECOND_FACTOR_FAILURES = 5;
const RECOVERY_CODES = 10;
/** Associated data for the encrypted secret: it belongs to this user only. */
const owner = (userId: string) => `user:${userId}`;

/**
 * Two-factor sign-in with an authenticator app (ADR-005), required for the roles in
 * SECOND_FACTOR_ROLES. A session passes it once; TenantGuard refuses those roles'
 * requests until it has.
 */
@Injectable()
export class SecondFactorService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly cipher: FieldCipher,
  ) {}

  private get db() { return this.handle.db; }

  async status(auth: AuthContext) {
    const roles = this.config.SECOND_FACTOR_ROLES;
    const required = roles.length > 0 && await withUser(this.db, auth.userId, async (tx) =>
      (await tx.execute<{ yes: boolean }>(sql`select my_roles_include(${`{${roles.join(',')}}`}::tenant_role[]) as yes`)).rows[0]!.yes);
    const [totp] = await this.db.select({ confirmedAt: userTotp.confirmedAt }).from(userTotp).where(eq(userTotp.userId, auth.userId));
    const [left] = await this.db.select({ n: sql<number>`count(*)::int` }).from(userRecoveryCodes)
      .where(and(eq(userRecoveryCodes.userId, auth.userId), isNull(userRecoveryCodes.usedAt)));
    return { required, enrolled: Boolean(totp?.confirmedAt), verified: Boolean(auth.secondFactorAt), recoveryCodesLeft: left?.n ?? 0 };
  }

  /** Starts (or restarts) setting up an app. Not active until confirmed with a code. */
  async setup(auth: AuthContext) {
    const [existing] = await this.db.select().from(userTotp).where(eq(userTotp.userId, auth.userId));
    if (existing?.confirmedAt) throw new ConflictException({ code: 'already_enrolled', detail: 'Two-factor sign-in is already set up.' });
    const secret = newTotpSecret();
    const sealed = this.cipher.sealText(owner(auth.userId), secret);
    await this.db.insert(userTotp).values({ userId: auth.userId, secret: sealed })
      .onConflictDoUpdate({ target: userTotp.userId, set: { secret: sealed, lastStep: 0, createdAt: new Date() } });
    return { secret, uri: otpauthUri(secret, auth.email) };
  }

  /** The first code proves the app works: switches it on, passes this session and returns recovery codes (shown once). */
  async confirm(auth: AuthContext, code: string) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(userTotp).where(eq(userTotp.userId, auth.userId)).for('update');
      if (!row) throw new ConflictException({ code: 'not_started', detail: 'Start the setup first.' });
      if (row.confirmedAt) throw new ConflictException({ code: 'already_enrolled', detail: 'Two-factor sign-in is already set up.' });
      const step = matchTotp(this.cipher.openText(owner(auth.userId), row.secret), code.trim(), Date.now(), row.lastStep);
      if (step === null) throw new BadRequestException({ code: 'invalid_code', detail: 'That code is not right.' });
      const now = new Date();
      await tx.update(userTotp).set({ confirmedAt: now, lastStep: step }).where(eq(userTotp.userId, auth.userId));
      await tx.update(sessions).set({ secondFactorAt: now, secondFactorFailures: 0 }).where(eq(sessions.id, auth.sessionId));
      return { recoveryCodes: await this.newRecoveryCodes(tx, auth.userId) };
    });
  }

  /** Passes this session with an authenticator code or a recovery code. Too many wrong codes end the session. */
  async verify(auth: AuthContext, input: string) {
    return this.db.transaction(async (tx) => {
      const [session] = await tx.select().from(sessions).where(eq(sessions.id, auth.sessionId)).for('update');
      if (!session || session.revokedAt) throw new UnauthorizedException({ detail: 'Sign in required.' });
      const [totp] = await tx.select().from(userTotp)
        .where(and(eq(userTotp.userId, auth.userId), isNotNull(userTotp.confirmedAt))).for('update');
      if (!totp) throw new ConflictException({ code: 'not_enrolled', detail: 'Set up two-factor sign-in first.' });
      const now = new Date();
      const code = input.trim();

      const step = matchTotp(this.cipher.openText(owner(auth.userId), totp.secret), code, now.getTime(), totp.lastStep);
      if (step !== null) {
        await tx.update(userTotp).set({ lastStep: step }).where(eq(userTotp.userId, auth.userId));
      } else {
        const [used] = await tx.update(userRecoveryCodes).set({ usedAt: now })
          .where(and(eq(userRecoveryCodes.userId, auth.userId), eq(userRecoveryCodes.codeHash, sha256(normalizeRecoveryCode(code))), isNull(userRecoveryCodes.usedAt)))
          .returning({ id: userRecoveryCodes.id });
        if (!used) {
          const failures = session.secondFactorFailures + 1;
          if (failures >= MAX_SECOND_FACTOR_FAILURES) {
            await tx.update(sessions).set({ secondFactorFailures: failures, revokedAt: now }).where(eq(sessions.id, session.id));
            return { ok: false as const, ended: true };
          }
          await tx.update(sessions).set({ secondFactorFailures: failures }).where(eq(sessions.id, session.id));
          return { ok: false as const, ended: false, triesLeft: MAX_SECOND_FACTOR_FAILURES - failures };
        }
      }
      await tx.update(sessions).set({ secondFactorAt: now, secondFactorFailures: 0 }).where(eq(sessions.id, session.id));
      return { ok: true as const };
    });
  }

  /** New recovery codes replace the old ones. Only on a session that passed the second factor. */
  async regenerate(auth: AuthContext) {
    if (!auth.secondFactorAt) throw new ConflictException({ code: 'not_verified', detail: 'Enter a code from your app first.' });
    return this.db.transaction(async (tx) => ({ recoveryCodes: await this.newRecoveryCodes(tx, auth.userId) }));
  }

  private async newRecoveryCodes(tx: Tx, userId: string) {
    await tx.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, userId));
    const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
    await tx.insert(userRecoveryCodes).values(codes.map((c) => ({ userId, codeHash: sha256(normalizeRecoveryCode(c)) })));
    return codes;
  }
}
