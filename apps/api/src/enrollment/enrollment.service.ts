import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { enrollmentHistory, enrollments, users, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type { EnrollmentStatus, MoveEnrollmentInput, MyEnrollmentView, RosterView } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, cohortRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { ProgressService } from './progress.service.js';
import { findCohort, findProgram, listCohorts, type CohortSummary } from '../programs/index.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });

type Row = typeof enrollments.$inferSelect;

export interface EnrollRequest {
  organizationId: string;
  programId: string;
  applicationId: string;
  userId: string;
  fullName: string;
  /** Language for emails to the participant. */
  locale: string;
}

/** Active participants per cohort in a program (key "none" for those without one). */
async function activeCounts(tx: Tx, organizationId: string, programId: string) {
  const rows = await tx
    .select({ cohortId: enrollments.cohortId, n: sql<number>`count(*)::int` })
    .from(enrollments)
    .where(and(eq(enrollments.organizationId, organizationId), eq(enrollments.programId, programId), eq(enrollments.status, 'active')))
    .groupBy(enrollments.cohortId);
  return Object.fromEntries(rows.map((r) => [r.cohortId ?? 'none', r.n])) as Record<string, number>;
}

const hasRoom = (c: CohortSummary, counts: Record<string, number>) => c.capacity === null || (counts[c.id] ?? 0) < c.capacity;

/**
 * Who takes part in a program and in which cohort (architecture document, "Program
 * lifecycle", Delivery). Enrollments are created by the applications module when an
 * offer is accepted, inside the same transaction.
 */
@Injectable()
export class EnrollmentService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  /**
   * Places the participant in the cohort with the most room left (the one with the
   * fewest participants among those with free places, oldest first on a tie). With no
   * such cohort they are enrolled without one, and staff place them later. Accepting
   * again after leaving makes the same enrollment active again.
   */
  static async enroll(tx: Tx, r: EnrollRequest): Promise<{ id: string; cohort: CohortSummary | null; rejoined: boolean }> {
    const cohorts = await listCohorts(tx, r.organizationId, r.programId, { lock: true });
    const counts = await activeCounts(tx, r.organizationId, r.programId);
    const cohort = cohorts.filter((c) => hasRoom(c, counts))
      .sort((a, b) => (counts[a.id] ?? 0) - (counts[b.id] ?? 0))[0] ?? null;

    const [existing] = await tx.select().from(enrollments).where(eq(enrollments.applicationId, r.applicationId)).for('update');
    if (existing?.status === 'active') {
      return { id: existing.id, cohort: cohorts.find((c) => c.id === existing.cohortId) ?? null, rejoined: false };
    }
    let row: Row;
    if (existing) {
      [row] = await tx.update(enrollments)
        .set({ status: 'active', cohortId: cohort?.id ?? null, fullName: r.fullName, locale: r.locale, updatedAt: new Date() })
        .where(eq(enrollments.id, existing.id))
        .returning() as [Row];
    } else {
      [row] = await tx.insert(enrollments).values({
        organizationId: r.organizationId, programId: r.programId, applicationId: r.applicationId,
        userId: r.userId, fullName: r.fullName, locale: r.locale, cohortId: cohort?.id ?? null,
      }).returning() as [Row];
    }
    await tx.insert(enrollmentHistory).values({
      organizationId: r.organizationId, enrollmentId: row.id, status: 'active', cohortId: row.cohortId,
      reason: existing ? 'rejoined' : 'accepted_offer', changedBy: r.userId,
    });
    return { id: row.id, cohort, rejoined: Boolean(existing) };
  }

  /**
   * Ends an active enrollment because the participant left. With erase, the copied
   * name is removed as well (the application was withdrawn and its data erased).
   * Returns false if there was no active enrollment.
   */
  static async withdraw(tx: Tx, applicationId: string, reason: 'consent_withdrawn' | 'application_withdrawn', by: string, opts: { erase?: boolean } = {}) {
    const [row] = await tx.select().from(enrollments).where(eq(enrollments.applicationId, applicationId)).for('update');
    if (!row) return false;
    const wasActive = row.status === 'active';
    if (wasActive || opts.erase) {
      await tx.update(enrollments)
        .set({ ...(wasActive ? { status: 'withdrawn' as const } : {}), ...(opts.erase ? { fullName: '' } : {}), updatedAt: new Date() })
        .where(eq(enrollments.id, row.id));
    }
    if (wasActive) {
      await tx.insert(enrollmentHistory).values({
        organizationId: row.organizationId, enrollmentId: row.id, status: 'withdrawn', cohortId: row.cohortId, reason, changedBy: by,
      });
    }
    return wasActive;
  }

  /** The participant's own view of their place, for the application page. */
  static async forApplication(tx: Tx, organizationId: string, applicationId: string): Promise<MyEnrollmentView | null> {
    const [row] = await tx.select().from(enrollments).where(eq(enrollments.applicationId, applicationId));
    if (!row) return null;
    const cohort = row.cohortId ? await findCohort(tx, organizationId, row.cohortId) : null;
    return {
      status: row.status,
      enrolledAt: row.createdAt.toISOString(),
      cohort: cohort && { name: cohort.name, startsOn: cohort.startsOn, endsOn: cohort.endsOn },
      courses: await ProgressService.forParticipant(tx, row),
    };
  }

  // ----- Staff -----

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /**
   * Program managers see every participant; instructors and mentors only those in
   * their cohorts. Anyone else gets 404, as if the roster did not exist.
   */
  async roster(t: TenantContext, programId: string): Promise<RosterView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      const ability = abilityFor(t);
      const canManage = ability.can('update', cohortRef('', programId));
      const visible = new Set((await listCohorts(tx, t.organizationId, programId))
        .filter((c) => ability.can('read', cohortRef(c.id, programId))).map((c) => c.id));
      if (!canManage && !visible.size) throw notFound();

      const rows = await tx
        .select({ e: enrollments, email: users.email })
        .from(enrollments)
        .innerJoin(users, eq(users.id, enrollments.userId))
        .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.programId, programId)))
        .orderBy(asc(enrollments.fullName), asc(enrollments.createdAt));
      const items = rows
        .filter(({ e }) => canManage || (e.cohortId !== null && visible.has(e.cohortId)))
        .map(({ e, email }) => ({
          id: e.id, fullName: e.fullName, email, cohortId: e.cohortId, status: e.status as EnrollmentStatus, enrolledAt: e.createdAt.toISOString(),
        }));
      const counts = await activeCounts(tx, t.organizationId, programId);
      const activeByCohort = canManage ? counts : Object.fromEntries(Object.entries(counts).filter(([k]) => visible.has(k)));
      return { activeByCohort, items, canManage };
    });
  }

  /** Moves an active participant to another cohort of the same program, if it has room. */
  async move(t: TenantContext, id: string, input: MoveEnrollmentInput) {
    return this.tx(t, async (tx) => {
      if (!UUID.test(id)) throw notFound();
      const [row] = await tx.select().from(enrollments)
        .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.id, id))).for('update');
      if (!row) throw notFound();
      const ability = abilityFor(t);
      if (!ability.can('update', cohortRef('', row.programId))) {
        // Staff of the participant's cohort may know the enrollment exists; others may not.
        if (row.cohortId && ability.can('read', cohortRef(row.cohortId, row.programId))) {
          throw new ForbiddenException({ detail: 'Only the program\u2019s managers can move participants.' });
        }
        throw notFound();
      }
      if (row.status !== 'active') throw new ConflictException({ code: 'not_active', detail: 'Only active participants can be moved.' });
      if (input.cohortId === row.cohortId) return { id: row.id, cohortId: row.cohortId };
      if (input.cohortId) {
        const cohorts = await listCohorts(tx, t.organizationId, row.programId, { lock: true });
        const target = cohorts.find((c) => c.id === input.cohortId);
        if (!target) throw new ConflictException({ code: 'wrong_program', detail: 'That cohort is not part of this program.' });
        if (!hasRoom(target, await activeCounts(tx, t.organizationId, row.programId))) {
          throw new ConflictException({ code: 'cohort_full', detail: 'That cohort is full.' });
        }
      }
      await tx.update(enrollments).set({ cohortId: input.cohortId, updatedAt: new Date() }).where(eq(enrollments.id, row.id));
      await tx.insert(enrollmentHistory).values({
        organizationId: t.organizationId, enrollmentId: row.id, status: row.status, cohortId: input.cohortId, reason: 'moved', changedBy: t.userId,
      });
      await this.audit.record(tx, t, {
        action: 'enrollment.moved', targetType: 'enrollment', targetId: row.id,
        before: { cohortId: row.cohortId }, after: { cohortId: input.cohortId },
      });
      return { id: row.id, cohortId: input.cohortId };
    });
  }
}
