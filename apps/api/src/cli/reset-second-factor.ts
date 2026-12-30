/**
 * Platform-operator command: removes a person's authenticator app and recovery codes
 * (they lost their phone and their codes) and signs them out everywhere. Next sign-in
 * they set up a new app. Audited in every organization they belong to.
 * Check who is asking first, through a channel other than the email account itself.
 * Runs with DATABASE_ADMIN_URL.
 *
 *   pnpm reset-second-factor -- --email person@example.org --reason "Lost phone; confirmed by call with program lead"
 */
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { auditLogs, createDb, memberships, sessions, userRecoveryCodes, users, userTotp, type Db } from '@foroz/db';
import { and, eq, isNull } from 'drizzle-orm';

export async function resetSecondFactor(adminDb: Db, input: { email: string; reason: string }) {
  const email = input.email.trim().toLowerCase();
  if (input.reason.trim().length < 5) throw new Error('Give a reason (who asked, and how it was confirmed)');
  return adminDb.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (!user) throw new Error(`No user with email ${email}`);
    const removed = await tx.delete(userTotp).where(eq(userTotp.userId, user.id)).returning({ id: userTotp.userId });
    await tx.delete(userRecoveryCodes).where(eq(userRecoveryCodes.userId, user.id));
    const ended = await tx.update(sessions).set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt))).returning({ id: sessions.id });
    const orgs = await tx.select({ id: memberships.organizationId }).from(memberships).where(eq(memberships.userId, user.id));
    for (const org of orgs) {
      await tx.insert(auditLogs).values({
        organizationId: org.id, actorUserId: null, action: 'security.second_factor_reset',
        targetType: 'user', targetId: user.id, after: { hadApp: removed.length > 0, sessionsEnded: ended.length },
        reason: `platform operator: ${input.reason.trim()}`,
      });
    }
    return { userId: user.id, hadApp: removed.length > 0, sessionsEnded: ended.length, organizations: orgs.length };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { email: { type: 'string' }, reason: { type: 'string' } } });
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url || !values.email || !values.reason) throw new Error('Usage: --email <address> --reason "<why>" (with DATABASE_ADMIN_URL set)');
  const handle = createDb(url, { max: 1 });
  const r = await resetSecondFactor(handle.db, { email: values.email, reason: values.reason });
  console.log(`Reset two-factor sign-in for ${values.email}: app ${r.hadApp ? 'removed' : 'was not set up'}, ${r.sessionsEnded} session(s) ended, audited in ${r.organizations} organization(s).`);
  await handle.close();
}
