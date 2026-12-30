import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { attendance, classSessions, enrollments, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type {
  AttendanceInput, AttendanceStatus, ClassSessionView, CohortSessionsView, CreateSessionInput, SessionDetailView, UpdateSessionInput,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, cohortRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findCohort, findProgram, type CohortSummary } from '../programs/index.js';
import { queueChangeNotices, REMINDER_LEAD_MS } from './notices.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });
const forbidden = () => new ForbiddenException({ detail: 'Only this cohort\u2019s instructors and mentors and the program\u2019s managers can do this.' });
const EMPTY: Record<AttendanceStatus, number> = { present: 0, late: 0, absent: 0, excused: 0 };

type SessionRow = typeof classSessions.$inferSelect;

/**
 * Class sessions of a cohort and who attended them (architecture document,
 * "Program lifecycle", Delivery). The cohort's instructors and mentors, the
 * program's managers and admins schedule sessions and take attendance.
 */
@Injectable()
export class SessionsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /** The cohort, if the caller may see it; with whether they may record in it. */
  private async cohort(tx: Tx, t: TenantContext, cohortId: string) {
    const cohort = await findCohort(tx, t.organizationId, cohortId);
    const ability = abilityFor(t);
    if (!cohort || !ability.can('read', cohortRef(cohort.id, cohort.programId))) throw notFound();
    const program = (await findProgram(tx, t.organizationId, cohort.programId))!;
    return { cohort, program, canRecord: ability.can('record', cohortRef(cohort.id, cohort.programId)) && program.status !== 'archived' };
  }

  private async session(tx: Tx, t: TenantContext, id: string, lock = false) {
    if (!UUID.test(id)) throw notFound();
    const q = tx.select().from(classSessions).where(and(eq(classSessions.organizationId, t.organizationId), eq(classSessions.id, id)));
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw notFound();
    return { row, ...(await this.cohort(tx, t, row.cohortId)) };
  }

  private async views(tx: Tx, rows: SessionRow[]): Promise<ClassSessionView[]> {
    const counts = rows.length
      ? await tx.select({ sessionId: attendance.sessionId, status: attendance.status, n: sql<number>`count(*)::int` })
        .from(attendance).where(inArray(attendance.sessionId, rows.map((r) => r.id)))
        .groupBy(attendance.sessionId, attendance.status)
      : [];
    return rows.map((r) => ({
      id: r.id, cohortId: r.cohortId, title: r.title, startsAt: r.startsAt.toISOString(), durationMinutes: r.durationMinutes,
      location: r.location, notes: r.notes, status: r.status,
      attendance: { ...EMPTY, ...Object.fromEntries(counts.filter((c) => c.sessionId === r.id).map((c) => [c.status, c.n])) },
    }));
  }

  private frame(cohort: CohortSummary, program: { id: string; name: string; timezone: string }, canRecord: boolean) {
    return {
      cohort: { id: cohort.id, programId: cohort.programId, name: cohort.name },
      program: { id: program.id, name: program.name, timezone: program.timezone },
      canRecord,
    };
  }

  async list(t: TenantContext, cohortId: string): Promise<CohortSessionsView> {
    return this.tx(t, async (tx) => {
      const { cohort, program, canRecord } = await this.cohort(tx, t, cohortId);
      const rows = await tx.select().from(classSessions)
        .where(and(eq(classSessions.organizationId, t.organizationId), eq(classSessions.cohortId, cohort.id)))
        .orderBy(asc(classSessions.startsAt));
      return { ...this.frame(cohort, program, canRecord), items: await this.views(tx, rows) };
    });
  }

  async create(t: TenantContext, cohortId: string, input: CreateSessionInput): Promise<ClassSessionView> {
    return this.tx(t, async (tx) => {
      const { cohort, canRecord } = await this.cohort(tx, t, cohortId);
      if (!canRecord) throw forbidden();
      const [row] = await tx.insert(classSessions).values({
        organizationId: t.organizationId, programId: cohort.programId, cohortId: cohort.id, createdBy: t.userId,
        ...input, startsAt: new Date(input.startsAt),
      }).returning();
      await this.audit.record(tx, t, {
        action: 'class_session.created', targetType: 'class_session', targetId: row!.id,
        after: { cohortId: cohort.id, startsAt: input.startsAt, durationMinutes: input.durationMinutes },
      });
      return (await this.views(tx, [row!]))[0]!;
    });
  }

  async update(t: TenantContext, id: string, input: UpdateSessionInput): Promise<ClassSessionView> {
    return this.tx(t, async (tx) => {
      const { row, canRecord } = await this.session(tx, t, id, true);
      if (!canRecord) throw forbidden();
      const { startsAt, ...rest } = input;
      const changes: Partial<Omit<SessionRow, 'id'>> = { ...rest, ...(startsAt ? { startsAt: new Date(startsAt) } : {}) };
      const keys = (Object.keys(changes) as (keyof typeof changes)[]).filter((k) => {
        const a = row[k as keyof SessionRow];
        const b = changes[k];
        return (a instanceof Date ? a.getTime() : a) !== (b instanceof Date ? b.getTime() : b);
      });
      if (!keys.length) return (await this.views(tx, [row]))[0]!;
      // Participants hear about changes to sessions still ahead: cancelled, back on, or at a new time.
      // A moved or restored session is reminded again, unless the notice itself comes within a day of it.
      const now = Date.now();
      const next = { ...row, ...changes } as SessionRow;
      const ahead = next.startsAt.getTime() > now;
      const change = row.status === 'scheduled' && next.status === 'cancelled' ? (row.startsAt.getTime() > now ? 'cancelled' : null)
        : row.status === 'cancelled' && next.status === 'scheduled' ? (ahead ? 'restored' : null)
        : next.status === 'scheduled' && keys.includes('startsAt') && ahead ? 'moved'
        : null;
      if (change === 'moved' || change === 'restored') {
        changes.reminderSentAt = next.startsAt.getTime() - now <= REMINDER_LEAD_MS ? new Date() : null;
      }
      const [updated] = await tx.update(classSessions).set({ ...changes, updatedAt: new Date() }).where(eq(classSessions.id, row.id)).returning();
      if (change) await queueChangeNotices(tx, updated!, change, change === 'moved' ? row.startsAt : null);
      const json = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
      await this.audit.record(tx, t, {
        action: keys.includes('status') ? `class_session.${updated!.status}` : 'class_session.updated',
        targetType: 'class_session', targetId: row.id,
        before: Object.fromEntries(keys.map((k) => [k, json(row[k as keyof SessionRow])])),
        after: Object.fromEntries(keys.map((k) => [k, json(updated![k as keyof SessionRow])])),
      });
      return (await this.views(tx, [updated!]))[0]!;
    });
  }

  /** Who can be marked: active participants now in the cohort, and anyone already marked at this session. */
  private async roster(tx: Tx, row: SessionRow) {
    const rows = await tx
      .select({ e: enrollments, status: attendance.status })
      .from(enrollments)
      .leftJoin(attendance, and(eq(attendance.enrollmentId, enrollments.id), eq(attendance.sessionId, row.id)))
      .where(and(
        eq(enrollments.organizationId, row.organizationId),
        or(
          and(eq(enrollments.cohortId, row.cohortId), eq(enrollments.status, 'active')),
          sql`${attendance.sessionId} is not null`,
        ),
      ))
      .orderBy(asc(enrollments.fullName), asc(enrollments.createdAt));
    return rows.map(({ e, status }) => ({
      enrollmentId: e.id, fullName: e.fullName, inCohort: e.cohortId === row.cohortId && e.status === 'active', status: status ?? null,
    }));
  }

  async get(t: TenantContext, id: string): Promise<SessionDetailView> {
    return this.tx(t, async (tx) => {
      const { row, cohort, program, canRecord } = await this.session(tx, t, id);
      const items = await this.views(tx, [row]);
      return { ...this.frame(cohort, program, canRecord), items, session: items[0]!, roster: await this.roster(tx, row) };
    });
  }

  /**
   * Records or corrects attendance. Only once the session has started, never for a
   * cancelled one, and only for people on its roster. Audited without names.
   */
  async recordAttendance(t: TenantContext, id: string, input: AttendanceInput, now = new Date()) {
    return this.tx(t, async (tx) => {
      const { row, canRecord } = await this.session(tx, t, id, true);
      if (!canRecord) throw forbidden();
      if (row.status === 'cancelled') throw new ConflictException({ code: 'cancelled', detail: 'This session was cancelled.' });
      if (row.startsAt > now) throw new ConflictException({ code: 'not_started', detail: 'Attendance can be taken once the session has started.' });
      const roster = new Map((await this.roster(tx, row)).map((r) => [r.enrollmentId, r]));
      const records = [...new Map(input.records.map((r) => [r.enrollmentId, r])).values()];
      if (records.some((r) => !roster.has(r.enrollmentId))) {
        throw new ConflictException({ code: 'not_in_cohort', detail: 'Someone in the list is not a participant of this cohort.' });
      }
      const changed = records.filter((r) => roster.get(r.enrollmentId)!.status !== r.status);
      for (const r of changed) {
        await tx.insert(attendance)
          .values({ organizationId: t.organizationId, sessionId: row.id, enrollmentId: r.enrollmentId, status: r.status, recordedBy: t.userId })
          .onConflictDoUpdate({
            target: [attendance.sessionId, attendance.enrollmentId],
            set: { status: r.status, recordedBy: t.userId, updatedAt: new Date() },
          });
      }
      if (changed.length) {
        await this.audit.record(tx, t, {
          action: 'attendance.recorded', targetType: 'class_session', targetId: row.id,
          after: { changes: changed.map((r) => ({ enrollmentId: r.enrollmentId, from: roster.get(r.enrollmentId)!.status, to: r.status })) },
        });
      }
      return { changed: changed.length, roster: await this.roster(tx, row) };
    });
  }
}
