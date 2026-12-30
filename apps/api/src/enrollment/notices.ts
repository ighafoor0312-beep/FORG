import { and, eq } from 'drizzle-orm';
import { classSessions, enrollments, organizations, users, type Tx } from '@foroz/db';
import type { Locale } from '@foroz/contracts';
import { enqueue } from '../outbox/index.js';
import { findProgram } from '../programs/index.js';

type SessionRow = typeof classSessions.$inferSelect;
const LOCALES: readonly string[] = ['en', 'fa-AF', 'ps'];
const asLocale = (l: string): Locale => (LOCALES.includes(l) ? (l as Locale) : 'en');

/** How long before a session participants are reminded. */
export const REMINDER_LEAD_MS = 24 * 3600_000;

/** Active participants now in the session's cohort, with where and how to write to them. */
async function recipients(tx: Tx, s: SessionRow) {
  return tx.select({ email: users.email, name: enrollments.fullName, locale: enrollments.locale })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(and(eq(enrollments.organizationId, s.organizationId), eq(enrollments.cohortId, s.cohortId),
      eq(enrollments.status, 'active'), eq(users.status, 'active')));
}

async function context(tx: Tx, s: SessionRow) {
  const program = (await findProgram(tx, s.organizationId, s.programId))!;
  const [org] = await tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, s.organizationId));
  return { programName: program.name, organizationName: org!.name, timezone: program.timezone };
}

/** One reminder email per participant. Returns how many were queued. */
export async function queueReminders(tx: Tx, s: SessionRow): Promise<number> {
  const people = await recipients(tx, s);
  const c = await context(tx, s);
  for (const p of people) {
    await enqueue(tx, 'email.session_reminder', {
      to: p.email, locale: asLocale(p.locale), name: p.name, title: s.title, ...c,
      startsAt: s.startsAt.toISOString(), durationMinutes: s.durationMinutes, location: s.location,
    }, s.organizationId);
  }
  return people.length;
}

/** Tells participants a session was cancelled, moved or is back on. */
export async function queueChangeNotices(tx: Tx, s: SessionRow, change: 'cancelled' | 'moved' | 'restored', previousStartsAt: Date | null) {
  const people = await recipients(tx, s);
  const c = await context(tx, s);
  for (const p of people) {
    await enqueue(tx, 'email.session_changed', {
      to: p.email, locale: asLocale(p.locale), name: p.name, change, title: s.title, ...c,
      startsAt: s.startsAt.toISOString(), previousStartsAt: previousStartsAt?.toISOString() ?? null,
      durationMinutes: s.durationMinutes, location: s.location,
    }, s.organizationId);
  }
  return people.length;
}
