import { and, asc, eq } from 'drizzle-orm';
import { cohorts, courses, programs, type Tx } from '@foroz/db';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProgramSummary {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
  timezone: string;
  capacity: number | null;
  applicationsOpenAt: Date | null;
  applicationsCloseAt: Date | null;
  minAttendancePercent: number | null;
  requireCourses: boolean;
  certificateSignerName: string;
  certificateSignerTitle: string;
}

/** Published, and now is inside the application window. */
export function acceptingApplications(p: ProgramSummary, now = new Date()): boolean {
  return p.status === 'published' && !!p.applicationsOpenAt && !!p.applicationsCloseAt
    && p.applicationsOpenAt <= now && now < p.applicationsCloseAt;
}

/** A program in the given tenant, for other modules. Null if absent or the id is malformed. */
export async function findProgram(tx: Tx, organizationId: string, id: string): Promise<ProgramSummary | null> {
  if (!UUID.test(id)) return null;
  const [row] = await tx
    .select({
      id: programs.id, name: programs.name, status: programs.status, timezone: programs.timezone, capacity: programs.capacity,
      applicationsOpenAt: programs.applicationsOpenAt, applicationsCloseAt: programs.applicationsCloseAt,
      minAttendancePercent: programs.minAttendancePercent, requireCourses: programs.requireCourses,
      certificateSignerName: programs.certificateSignerName, certificateSignerTitle: programs.certificateSignerTitle,
    })
    .from(programs)
    .where(and(eq(programs.organizationId, organizationId), eq(programs.id, id)));
  return row ?? null;
}

export interface CohortSummary {
  id: string;
  programId: string;
  name: string;
  capacity: number | null;
  startsOn: string | null;
  endsOn: string | null;
  createdAt: Date;
}

const cohortColumns = {
  id: cohorts.id, programId: cohorts.programId, name: cohorts.name, capacity: cohorts.capacity,
  startsOn: cohorts.startsOn, endsOn: cohorts.endsOn, createdAt: cohorts.createdAt,
};

/**
 * A program's cohorts, oldest first. With lock, the rows stay locked until the
 * transaction ends, so two people cannot fill the last place of a cohort at once.
 */
export async function listCohorts(tx: Tx, organizationId: string, programId: string, opts: { lock?: boolean } = {}): Promise<CohortSummary[]> {
  const q = tx.select(cohortColumns).from(cohorts)
    .where(and(eq(cohorts.organizationId, organizationId), eq(cohorts.programId, programId)))
    .orderBy(asc(cohorts.createdAt), asc(cohorts.id));
  return opts.lock ? q.for('update') : q;
}

/** One cohort in the tenant. Null if absent or the id is malformed. */
export async function findCohort(tx: Tx, organizationId: string, id: string): Promise<CohortSummary | null> {
  if (!UUID.test(id)) return null;
  const [row] = await tx.select(cohortColumns).from(cohorts).where(and(eq(cohorts.organizationId, organizationId), eq(cohorts.id, id)));
  return row ?? null;
}

export interface CourseSummary {
  id: string;
  programId: string;
  title: Record<string, string>;
  description: Record<string, string>;
  url: string;
  required: boolean;
  dueOn: string | null;
  archived: boolean;
}

/** A program's courses in order. Archived ones only when asked for. */
export async function listCourses(tx: Tx, organizationId: string, programId: string, opts: { archived?: boolean } = {}): Promise<CourseSummary[]> {
  const rows = await tx.select().from(courses)
    .where(and(eq(courses.organizationId, organizationId), eq(courses.programId, programId)))
    .orderBy(asc(courses.position), asc(courses.createdAt));
  return rows
    .filter((r) => opts.archived || !r.archivedAt)
    .map((r) => ({
      id: r.id, programId: r.programId, title: r.title as Record<string, string>, description: r.description as Record<string, string>,
      url: r.url, required: r.required, dueOn: r.dueOn, archived: Boolean(r.archivedAt),
    }));
}
