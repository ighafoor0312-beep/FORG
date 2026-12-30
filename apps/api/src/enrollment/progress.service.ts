import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { enrollments, progressRecords, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type {
  CohortProgressView, CourseProgress, CourseView, MyCourseProgress, ParticipantProgressView, ProgressInput, ProgressRecordView,
  ProgressStatus, ReviewProgressInput,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { AuthContext, TenantContext } from '../common/request.js';
import { abilityFor, cohortRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findCohort, findProgram, listCourses, type CourseSummary } from '../programs/index.js';
import { findActiveOrg } from '../tenancy/index.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });
const forbidden = () => new ForbiddenException({ detail: 'Only this participant\u2019s instructors and mentors and the program\u2019s managers can do this.' });

type RecordRow = typeof progressRecords.$inferSelect;
type EnrollmentRow = typeof enrollments.$inferSelect;

const recordView = (r: RecordRow): ProgressRecordView => ({
  id: r.id, courseId: r.courseId, status: r.status as ProgressStatus, percent: r.percent, note: r.note, evidenceUrl: r.evidenceUrl,
  source: r.source, verification: r.verification, reviewNote: r.reviewNote,
  createdAt: r.createdAt.toISOString(), reviewedAt: r.reviewedAt?.toISOString() ?? null,
});

/**
 * Where one participant stands on each course. What counts is the newest verified
 * record (the time it was entered or verified decides), never a pending one.
 */
function standing(courseIds: string[], records: RecordRow[]): CourseProgress[] {
  return courseIds.map((courseId) => {
    const mine = records.filter((r) => r.courseId === courseId);
    const verified = mine.filter((r) => r.verification === 'verified')
      .sort((a, b) => (b.reviewedAt ?? b.createdAt).getTime() - (a.reviewedAt ?? a.createdAt).getTime())[0];
    const pending = mine.filter((r) => r.verification === 'pending').sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return {
      courseId,
      current: verified ? { status: verified.status as ProgressStatus, percent: verified.percent, at: (verified.reviewedAt ?? verified.createdAt).toISOString() } : null,
      pending: pending ? recordView(pending) : null,
    };
  });
}

const courseView = (c: CourseSummary): CourseView => ({ ...c });

async function recordsFor(tx: Tx, enrollmentIds: string[]) {
  if (!enrollmentIds.length) return [];
  return tx.select().from(progressRecords).where(inArray(progressRecords.enrollmentId, enrollmentIds)).orderBy(desc(progressRecords.createdAt));
}

/**
 * Participants' progress on a program's courses (architecture document, ADR-0013).
 * Staff entries count at once. A participant may submit their own, which counts
 * once a member of staff verifies it; a rejected one says why. Records are never
 * rewritten: newer ones supersede older ones.
 */
@Injectable()
export class ProgressService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  /** The participant's own courses and progress, for their application page. */
  static async forParticipant(tx: Tx, enrollment: EnrollmentRow): Promise<MyCourseProgress[]> {
    const courses = await listCourses(tx, enrollment.organizationId, enrollment.programId);
    const records = await recordsFor(tx, [enrollment.id]);
    const by = standing(courses.map((c) => c.id), records);
    return courses.map((c, i) => {
      const own = records.find((r) => r.courseId === c.id && r.source === 'participant');
      return {
        ...by[i]!, title: c.title, description: c.description, url: c.url, required: c.required, dueOn: c.dueOn,
        lastSubmission: own ? recordView(own) : null,
      };
    });
  }

  /** Per enrollment, the courses whose newest verified record says completed. */
  static async completedCourses(tx: Tx, enrollmentIds: string[]): Promise<Map<string, Set<string>>> {
    const records = await recordsFor(tx, enrollmentIds);
    const out = new Map<string, Set<string>>();
    for (const id of enrollmentIds) {
      const mine = records.filter((r) => r.enrollmentId === id);
      const courseIds = [...new Set(mine.map((r) => r.courseId))];
      out.set(id, new Set(standing(courseIds, mine).filter((p) => p.current?.status === 'completed').map((p) => p.courseId)));
    }
    return out;
  }

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /**
   * The enrollment, if the caller may see it: the program's managers see every
   * participant, instructors and mentors those now in their cohorts.
   */
  private async enrollment(tx: Tx, t: TenantContext, id: string, lock = false) {
    if (!UUID.test(id)) throw notFound();
    const q = tx.select().from(enrollments).where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.id, id)));
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw notFound();
    const ability = abilityFor(t);
    const ref = cohortRef(row.cohortId ?? '', row.programId);
    const manager = ability.can('update', cohortRef('', row.programId));
    if (!manager && !(row.cohortId && ability.can('read', ref))) throw notFound();
    const program = (await findProgram(tx, t.organizationId, row.programId))!;
    return { row, program, canRecord: (manager || ability.can('record', ref)) && program.status !== 'archived' };
  }

  async cohort(t: TenantContext, cohortId: string): Promise<CohortProgressView> {
    return this.tx(t, async (tx) => {
      const cohort = await findCohort(tx, t.organizationId, cohortId);
      const ability = abilityFor(t);
      if (!cohort || !ability.can('read', cohortRef(cohort.id, cohort.programId))) throw notFound();
      const program = (await findProgram(tx, t.organizationId, cohort.programId))!;
      const courses = await listCourses(tx, t.organizationId, cohort.programId);
      const people = await tx.select().from(enrollments)
        .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.cohortId, cohort.id), eq(enrollments.status, 'active')))
        .orderBy(asc(enrollments.fullName), asc(enrollments.createdAt));
      const records = await recordsFor(tx, people.map((p) => p.id));
      const rows = people.map((p) => ({
        enrollmentId: p.id, fullName: p.fullName,
        progress: standing(courses.map((c) => c.id), records.filter((r) => r.enrollmentId === p.id)),
      }));
      return {
        cohort: { id: cohort.id, programId: cohort.programId, name: cohort.name },
        program: { id: program.id, name: program.name, timezone: program.timezone },
        courses: courses.map(courseView),
        rows,
        pendingCount: rows.reduce((n, r) => n + r.progress.filter((p) => p.pending).length, 0),
        canRecord: ability.can('record', cohortRef(cohort.id, cohort.programId)) && program.status !== 'archived',
      };
    });
  }

  async participant(t: TenantContext, enrollmentId: string): Promise<ParticipantProgressView> {
    return this.tx(t, async (tx) => {
      const { row, program, canRecord } = await this.enrollment(tx, t, enrollmentId);
      return this.participantView(tx, row, program, canRecord);
    });
  }

  private async participantView(tx: Tx, row: EnrollmentRow, program: { id: string; name: string; timezone: string }, canRecord: boolean) {
    // Archived courses stay visible here, so history on them still makes sense.
    const courses = await listCourses(tx, row.organizationId, row.programId, { archived: true });
    const records = await recordsFor(tx, [row.id]);
    return {
      enrollment: { id: row.id, fullName: row.fullName, cohortId: row.cohortId, status: row.status },
      program: { id: program.id, name: program.name, timezone: program.timezone },
      courses: courses.map(courseView),
      progress: standing(courses.map((c) => c.id), records),
      history: records.map(recordView),
      canRecord,
    };
  }

  private static async course(tx: Tx, organizationId: string, programId: string, courseId: string) {
    const course = (await listCourses(tx, organizationId, programId)).find((c) => c.id === courseId);
    if (!course) throw new ConflictException({ code: 'unknown_course', detail: 'That course is not part of this program.' });
    return course;
  }

  /** Staff enter progress; it counts at once. */
  async record(t: TenantContext, enrollmentId: string, input: ProgressInput): Promise<ParticipantProgressView> {
    return this.tx(t, async (tx) => {
      const { row, program, canRecord } = await this.enrollment(tx, t, enrollmentId, true);
      if (!canRecord) throw forbidden();
      if (row.status !== 'active') throw new ConflictException({ code: 'not_active', detail: 'Progress is recorded only for active participants.' });
      await ProgressService.course(tx, t.organizationId, row.programId, input.courseId);
      const [rec] = await tx.insert(progressRecords).values({
        organizationId: t.organizationId, programId: row.programId, enrollmentId: row.id, ...input,
        source: 'staff', verification: 'verified', submittedBy: t.userId,
      }).returning();
      await this.audit.record(tx, t, {
        action: 'progress.recorded', targetType: 'enrollment', targetId: row.id,
        after: { recordId: rec!.id, courseId: input.courseId, status: input.status, percent: input.percent },
      });
      return this.participantView(tx, row, program, canRecord);
    });
  }

  /** Staff accept or turn down a participant's submission. Rejecting says why. */
  async review(t: TenantContext, recordId: string, input: ReviewProgressInput): Promise<ParticipantProgressView> {
    return this.tx(t, async (tx) => {
      if (!UUID.test(recordId)) throw notFound();
      const [rec] = await tx.select().from(progressRecords)
        .where(and(eq(progressRecords.organizationId, t.organizationId), eq(progressRecords.id, recordId))).for('update');
      if (!rec) throw notFound();
      const { row, program, canRecord } = await this.enrollment(tx, t, rec.enrollmentId);
      if (!canRecord) throw forbidden();
      if (rec.verification !== 'pending') throw new ConflictException({ code: 'already_reviewed', detail: 'This submission was already reviewed.' });
      await tx.update(progressRecords)
        .set({ verification: input.decision, reviewedBy: t.userId, reviewedAt: new Date(), reviewNote: input.note })
        .where(eq(progressRecords.id, rec.id));
      await this.audit.record(tx, t, {
        action: input.decision === 'verified' ? 'progress.verified' : 'progress.rejected', targetType: 'enrollment', targetId: row.id,
        after: { recordId: rec.id, courseId: rec.courseId },
      });
      return this.participantView(tx, row, program, canRecord);
    });
  }

  /**
   * A participant submits their own progress. One submission per course waits at a
   * time; it counts once staff verify it. Saying "not started" is not a submission.
   */
  async submit(slug: string, auth: AuthContext, programId: string, input: ProgressInput): Promise<MyCourseProgress[]> {
    const org = await findActiveOrg(this.handle.db, slug);
    if (!org || !UUID.test(programId)) throw notFound();
    return withTenant(this.handle.db, { organizationId: org.id, userId: auth.userId }, async (tx) => {
      const [row] = await tx.select().from(enrollments).where(and(
        eq(enrollments.organizationId, org.id), eq(enrollments.programId, programId), eq(enrollments.userId, auth.userId),
      )).for('update');
      if (!row) throw notFound();
      if (row.status !== 'active') throw new ConflictException({ code: 'not_active', detail: 'You are no longer taking part in this program.' });
      if (input.status === 'not_started') throw new BadRequestException({ detail: 'Tell us what you have done so far.', fields: { status: 'invalid' } });
      await ProgressService.course(tx, org.id, programId, input.courseId);
      const [waiting] = await tx.select({ id: progressRecords.id }).from(progressRecords).where(and(
        eq(progressRecords.enrollmentId, row.id), eq(progressRecords.courseId, input.courseId), eq(progressRecords.verification, 'pending'),
      ));
      if (waiting) throw new ConflictException({ code: 'pending', detail: 'Your last update on this course is still waiting for review.' });
      const [rec] = await tx.insert(progressRecords).values({
        organizationId: org.id, programId, enrollmentId: row.id, ...input,
        source: 'participant', verification: 'pending', submittedBy: auth.userId,
      }).returning();
      await this.audit.record(tx, { organizationId: org.id, slug: org.slug, userId: auth.userId, roles: [] }, {
        action: 'progress.submitted', targetType: 'enrollment', targetId: row.id, after: { recordId: rec!.id, courseId: input.courseId, status: input.status },
      });
      return ProgressService.forParticipant(tx, row);
    });
  }
}
