import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';
import { attendance, classSessions, enrollments, type Tx } from '@foroz/db';
import type { AttendanceStatus, MyParticipationView, MySessionView } from '@foroz/contracts';
import { findCohort } from '../programs/index.js';
import { ProgressService } from './progress.service.js';

const UPCOMING = 5;
const RECENT = 5;

/**
 * A participant's own view of one enrollment, for the portal. Runs inside that
 * organization's tenant transaction. Sessions are those of their current cohort.
 */
export async function participantView(tx: Tx, organizationId: string, enrollmentId: string, now = new Date()): Promise<MyParticipationView | null> {
  const [row] = await tx.select().from(enrollments).where(and(eq(enrollments.organizationId, organizationId), eq(enrollments.id, enrollmentId)));
  if (!row) return null;
  const cohort = row.cohortId ? await findCohort(tx, organizationId, row.cohortId) : null;

  const marks = await tx.select({ sessionId: attendance.sessionId, status: attendance.status }).from(attendance)
    .where(eq(attendance.enrollmentId, row.id));
  const markOf = new Map(marks.map((m) => [m.sessionId, m.status as AttendanceStatus]));
  const view = (s: typeof classSessions.$inferSelect): MySessionView => ({
    id: s.id, title: s.title, startsAt: s.startsAt.toISOString(), durationMinutes: s.durationMinutes,
    location: s.location, notes: s.notes, status: s.status, attendance: markOf.get(s.id) ?? null,
  });

  let upcoming: MySessionView[] = [];
  let recent: MySessionView[] = [];
  if (cohort && row.status === 'active') {
    // A session still running counts as upcoming, so its link stays at the top.
    const cutoff = new Date(now.getTime() - 12 * 3600_000);
    const later = await tx.select().from(classSessions)
      .where(and(eq(classSessions.organizationId, organizationId), eq(classSessions.cohortId, cohort.id), gte(classSessions.startsAt, cutoff)))
      .orderBy(asc(classSessions.startsAt));
    upcoming = later.filter((s) => s.startsAt.getTime() + s.durationMinutes * 60_000 > now.getTime()).slice(0, UPCOMING).map(view);
    const done = await tx.select().from(classSessions)
      .where(and(eq(classSessions.organizationId, organizationId), eq(classSessions.cohortId, cohort.id), lt(classSessions.startsAt, now), eq(classSessions.status, 'scheduled')))
      .orderBy(desc(classSessions.startsAt)).limit(RECENT + 5);
    recent = done.filter((s) => s.startsAt.getTime() + s.durationMinutes * 60_000 <= now.getTime()).slice(0, RECENT).map(view);
  }

  const courses = await ProgressService.forParticipant(tx, row);
  const required = courses.filter((c) => c.required);
  return {
    status: row.status,
    cohort: cohort && { name: cohort.name, startsOn: cohort.startsOn, endsOn: cohort.endsOn },
    upcoming,
    recent,
    attendance: { attended: marks.filter((m) => m.status === 'present' || m.status === 'late').length, taken: marks.length },
    courses: {
      requiredDone: required.filter((c) => c.current?.status === 'completed').length,
      requiredTotal: required.length,
      waiting: courses.filter((c) => c.pending).length,
    },
  };
}
