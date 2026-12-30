import { and, eq, inArray, sql } from 'drizzle-orm';
import { attendance, enrollmentHistory, enrollments, type Tx } from '@foroz/db';
import { listCourses } from '../programs/index.js';
import { ProgressService } from './progress.service.js';

export interface Standing {
  /** Present or late. */
  attended: number;
  absent: number;
  excused: number;
  /** Required courses (not archived) completed and verified, out of how many. */
  coursesDone: number;
  coursesRequired: number;
}

/**
 * Where each participant stands against a program's completion rules. Attendance
 * counts every session they were marked at; excused absences count neither way.
 */
export async function standings(tx: Tx, organizationId: string, programId: string, enrollmentIds: string[]): Promise<Map<string, Standing>> {
  const out = new Map<string, Standing>(enrollmentIds.map((id) => [id, { attended: 0, absent: 0, excused: 0, coursesDone: 0, coursesRequired: 0 }]));
  if (!enrollmentIds.length) return out;
  const marks = await tx.select({ enrollmentId: attendance.enrollmentId, status: attendance.status, n: sql<number>`count(*)::int` })
    .from(attendance)
    .where(and(eq(attendance.organizationId, organizationId), inArray(attendance.enrollmentId, enrollmentIds)))
    .groupBy(attendance.enrollmentId, attendance.status);
  for (const m of marks) {
    const s = out.get(m.enrollmentId)!;
    if (m.status === 'present' || m.status === 'late') s.attended += m.n;
    else if (m.status === 'absent') s.absent += m.n;
    else s.excused += m.n;
  }
  const required = (await listCourses(tx, organizationId, programId)).filter((c) => c.required).map((c) => c.id);
  const done = await ProgressService.completedCourses(tx, enrollmentIds);
  for (const id of enrollmentIds) {
    const s = out.get(id)!;
    s.coursesRequired = required.length;
    s.coursesDone = required.filter((c) => done.get(id)?.has(c)).length;
  }
  return out;
}

/** Share of sessions attended, or null when no attendance counts yet. */
export function attendancePercent(s: Standing): number | null {
  const counted = s.attended + s.absent;
  return counted ? Math.round((s.attended / counted) * 100) : null;
}

/** Ends an active enrollment as completed or not completed. Returns false if it was not active. */
export async function finishEnrollment(tx: Tx, enrollmentId: string, outcome: 'completed' | 'did_not_complete', by: string) {
  const [row] = await tx.select().from(enrollments).where(eq(enrollments.id, enrollmentId)).for('update');
  if (!row || row.status !== 'active') return false;
  await tx.update(enrollments).set({ status: outcome, updatedAt: new Date() }).where(eq(enrollments.id, row.id));
  await tx.insert(enrollmentHistory).values({
    organizationId: row.organizationId, enrollmentId: row.id, status: outcome, cohortId: row.cohortId, reason: outcome, changedBy: by,
  });
  return true;
}
