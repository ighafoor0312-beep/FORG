import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { cohorts, memberships, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type { CohortListView, CohortRole, CohortStaffInput, CohortView, CreateCohortInput, UpdateCohortInput } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, cohortRef, scopedRoleHolders, setScopedRole } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findCohort, findProgram, listCohorts, type CohortSummary } from './lookup.js';

const notFound = () => new NotFoundException({ detail: 'Not found.' });
const forbidden = () => new ForbiddenException({ detail: 'You can only change cohorts of programs you manage.' });
const COHORT_ROLES: CohortRole[] = ['instructor', 'mentor'];

type PgError = { constraint?: string; cause?: { constraint?: string } };
/** Unique violation on (program_id, name); drizzle wraps the driver's error in `cause`. */
const isDuplicateName = (e: unknown) => {
  const err = e as PgError | null;
  return (err?.cause?.constraint ?? err?.constraint) === 'cohorts_program_name_key';
};

/**
 * Cohorts of a program and who teaches and mentors each (architecture document,
 * "Program lifecycle"). Program managers and admins manage them; instructors and
 * mentors see only the cohorts they are assigned to.
 */
@Injectable()
export class CohortsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  private async views(tx: Tx, t: TenantContext, rows: CohortSummary[]): Promise<CohortView[]> {
    const staff = await scopedRoleHolders(tx, t, 'cohort', rows.map((r) => r.id));
    return rows.map((r) => ({
      id: r.id, programId: r.programId, name: r.name, capacity: r.capacity, startsOn: r.startsOn, endsOn: r.endsOn,
      staff: staff
        .filter((s) => s.scopeId === r.id && (COHORT_ROLES as string[]).includes(s.role))
        .map((s) => ({ userId: s.userId, email: s.email, role: s.role as CohortRole })),
    }));
  }

  private async manageable(tx: Tx, t: TenantContext, id: string) {
    const cohort = await findCohort(tx, t.organizationId, id);
    const ability = abilityFor(t);
    if (!cohort || !ability.can('read', cohortRef(cohort.id, cohort.programId))) throw notFound();
    if (!ability.can('update', cohortRef(cohort.id, cohort.programId))) throw forbidden();
    return cohort;
  }

  async list(t: TenantContext, programId: string): Promise<CohortListView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      const ability = abilityFor(t);
      const rows = (await listCohorts(tx, t.organizationId, programId)).filter((c) => ability.can('read', cohortRef(c.id, c.programId)));
      return { items: await this.views(tx, t, rows), canManage: ability.can('create', cohortRef('', programId)) };
    });
  }

  async create(t: TenantContext, programId: string, input: CreateCohortInput): Promise<CohortView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      if (!abilityFor(t).can('create', cohortRef('', programId))) throw forbidden();
      if (program.status === 'archived') throw new ConflictException({ detail: 'An archived program is read-only.' });
      const [row] = await tx.insert(cohorts)
        .values({ organizationId: t.organizationId, programId, createdBy: t.userId, ...input })
        .returning()
        .catch((e: unknown) => {
          if (isDuplicateName(e)) throw new ConflictException({ code: 'duplicate_name', detail: 'This program already has a cohort with that name.' });
          throw e;
        });
      await this.audit.record(tx, t, {
        action: 'cohort.created', targetType: 'cohort', targetId: row!.id, after: { programId, ...input },
      });
      const [view] = await this.views(tx, t, [row!]);
      return view!;
    });
  }

  async update(t: TenantContext, id: string, input: UpdateCohortInput): Promise<CohortView> {
    return this.tx(t, async (tx) => {
      const current = await this.manageable(tx, t, id);
      const next = { ...current, ...input };
      if (next.startsOn && next.endsOn && next.endsOn < next.startsOn) {
        throw new ConflictException({ detail: 'The cohort must end on or after its start date.' });
      }
      const keys = (Object.keys(input) as (keyof UpdateCohortInput)[]).filter((k) => input[k] !== current[k]);
      if (!keys.length) return (await this.views(tx, t, [current]))[0]!;
      const [row] = await tx.update(cohorts).set({ ...input, updatedAt: new Date() })
        .where(and(eq(cohorts.organizationId, t.organizationId), eq(cohorts.id, id)))
        .returning()
        .catch((e: unknown) => {
          if (isDuplicateName(e)) throw new ConflictException({ code: 'duplicate_name', detail: 'This program already has a cohort with that name.' });
          throw e;
        });
      await this.audit.record(tx, t, {
        action: 'cohort.updated', targetType: 'cohort', targetId: id,
        before: Object.fromEntries(keys.map((k) => [k, current[k]])), after: Object.fromEntries(keys.map((k) => [k, input[k]])),
      });
      return (await this.views(tx, t, [row!]))[0]!;
    });
  }

  /** Replaces the cohort's instructors and mentors. Each must be an active staff member. */
  async setStaff(t: TenantContext, id: string, input: CohortStaffInput): Promise<CohortView> {
    return this.tx(t, async (tx) => {
      const cohort = await this.manageable(tx, t, id);
      const wanted = [...new Set([...input.instructorIds, ...input.mentorIds])];
      if (wanted.length) {
        const active = await tx.select({ userId: memberships.userId }).from(memberships)
          .where(and(eq(memberships.organizationId, t.organizationId), inArray(memberships.userId, wanted), eq(memberships.status, 'active')));
        if (active.length !== wanted.length) {
          throw new ConflictException({ code: 'not_staff', detail: 'Instructors and mentors must be active staff members of the organization.' });
        }
      }
      const byRole: Record<CohortRole, string[]> = { instructor: [...new Set(input.instructorIds)], mentor: [...new Set(input.mentorIds)] };
      for (const role of COHORT_ROLES) {
        const { added, removed } = await setScopedRole(tx, t, { scopeType: 'cohort', scopeId: id, role }, byRole[role]);
        for (const userId of added) {
          await this.audit.record(tx, t, {
            action: 'member.role_granted', targetType: 'user', targetId: userId, after: { role, scopeType: 'cohort', scopeId: id },
          });
        }
        for (const userId of removed) {
          await this.audit.record(tx, t, {
            action: 'member.role_revoked', targetType: 'user', targetId: userId, before: { role, scopeType: 'cohort', scopeId: id },
          });
        }
      }
      return (await this.views(tx, t, [cohort]))[0]!;
    });
  }
}
