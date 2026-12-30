import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { certificates, enrollments, users, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type { ProgramReportView } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findProgram, listCohorts } from '../programs/index.js';
import { attendancePercent, standings } from '../enrollment/index.js';

const notFound = () => new NotFoundException({ detail: 'Not found.' });

/** Spreadsheets run cells starting with these as formulas; a leading apostrophe stops that. */
const cell = (v: string | number | null) => {
  const s = v === null ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Read-only reporting across a program's applications, enrollments and
 * certificates, for the program's managers. Reads other modules' tables but never
 * writes them; numbers come straight from SQL so they stay consistent with each other.
 */
@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private async managed<T>(t: TenantContext, programId: string, fn: (tx: Tx, program: { id: string; name: string }) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program || !abilityFor(t).can('update', programRef(programId))) throw notFound();
      return fn(tx, program);
    });
  }

  async report(t: TenantContext, programId: string): Promise<ProgramReportView> {
    return this.managed(t, programId, async (tx, program) => {
      const count = async (q: ReturnType<typeof sql>) => (await tx.execute<Record<string, number>>(q)).rows[0] as Record<string, number>;
      const apps = await count(sql`
        select count(*)::int as started,
               count(*) filter (where status = 'draft')::int as draft,
               count(*) filter (where status = 'submitted')::int as submitted_now,
               count(*) filter (where status = 'withdrawn')::int as withdrawn,
               count(*) filter (where submitted_at is not null)::int as submitted
        from applications where organization_id = ${t.organizationId} and program_id = ${programId}`);
      const dec = await count(sql`
        select count(*) filter (where d.outcome = 'selected')::int as selected,
               count(*) filter (where d.outcome = 'waitlisted')::int as waitlisted,
               count(*) filter (where d.outcome = 'rejected')::int as rejected,
               count(*) filter (where d.outcome is null)::int as undecided
        from applications a
        left join lateral (select outcome from decisions where application_id = a.id order by created_at desc limit 1) d on true
        where a.organization_id = ${t.organizationId} and a.program_id = ${programId} and a.status = 'submitted'`);
      const off = await count(sql`
        select count(*)::int as offered,
               count(*) filter (where o.status = 'pending')::int as pending,
               count(*) filter (where o.status = 'accepted')::int as accepted,
               count(*) filter (where o.status = 'declined')::int as declined,
               count(*) filter (where o.status = 'expired')::int as expired,
               count(*) filter (where o.status = 'withdrawn')::int as withdrawn
        from applications a
        join lateral (select status from offers where application_id = a.id order by created_at desc limit 1) o on true
        where a.organization_id = ${t.organizationId} and a.program_id = ${programId}`);
      const enr = await count(sql`
        select count(*)::int as enrolled,
               count(*) filter (where status = 'active')::int as active,
               count(*) filter (where status = 'completed')::int as completed,
               count(*) filter (where status = 'did_not_complete')::int as did_not_complete,
               count(*) filter (where status = 'withdrawn')::int as withdrawn
        from enrollments where organization_id = ${t.organizationId} and program_id = ${programId}`);
      const cert = await count(sql`
        select count(*) filter (where revoked_at is null)::int as valid,
               count(*) filter (where revoked_at is not null)::int as revoked,
               count(distinct enrollment_id) filter (where revoked_at is null)::int as certified
        from certificates where organization_id = ${t.organizationId} and program_id = ${programId}`);
      const byCohort = (await tx.execute<{ cohort_id: string | null; active: number; completed: number; did_not_complete: number }>(sql`
        select cohort_id,
               count(*) filter (where status = 'active')::int as active,
               count(*) filter (where status = 'completed')::int as completed,
               count(*) filter (where status = 'did_not_complete')::int as did_not_complete
        from enrollments where organization_id = ${t.organizationId} and program_id = ${programId} and status <> 'withdrawn'
        group by cohort_id`)).rows;
      const cohorts = await listCohorts(tx, t.organizationId, programId);
      return {
        program: { id: program.id, name: program.name },
        funnel: {
          started: apps.started!, submitted: apps.submitted!, selected: dec.selected!, offered: off.offered!, accepted: off.accepted!,
          enrolled: enr.enrolled!, completed: enr.completed!, certified: cert.certified!,
        },
        applications: { draft: apps.draft!, submitted: apps.submitted_now!, withdrawn: apps.withdrawn! },
        decisions: { selected: dec.selected!, waitlisted: dec.waitlisted!, rejected: dec.rejected!, undecided: dec.undecided! },
        offers: { pending: off.pending!, accepted: off.accepted!, declined: off.declined!, expired: off.expired!, withdrawn: off.withdrawn! },
        enrollments: { active: enr.active!, completed: enr.completed!, did_not_complete: enr.did_not_complete!, withdrawn: enr.withdrawn! },
        certificates: { valid: cert.valid!, revoked: cert.revoked! },
        cohorts: [...cohorts.map((c) => ({ id: c.id, name: c.name })), { id: null, name: null }]
          .map((c) => {
            const r = byCohort.find((b) => b.cohort_id === c.id);
            return { ...c, active: r?.active ?? 0, completed: r?.completed ?? 0, did_not_complete: r?.did_not_complete ?? 0 };
          })
          .filter((c) => c.id !== null || c.active + c.completed + c.did_not_complete > 0),
      };
    });
  }

  /** The program's participants as CSV (UTF-8 with a byte-order mark, so spreadsheets read Dari and Pashto). Audited. */
  async participantsCsv(t: TenantContext, programId: string): Promise<{ filename: string; body: string }> {
    return this.managed(t, programId, async (tx, program) => {
      const rows = await tx.select({ e: enrollments, email: users.email }).from(enrollments)
        .innerJoin(users, eq(users.id, enrollments.userId))
        .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.programId, programId), ne(enrollments.status, 'withdrawn')))
        .orderBy(asc(enrollments.fullName), asc(enrollments.createdAt));
      const cohorts = await listCohorts(tx, t.organizationId, programId);
      const stand = await standings(tx, t.organizationId, programId, rows.map((r) => r.e.id));
      const certs = rows.length ? await tx.select().from(certificates)
        .where(and(eq(certificates.organizationId, t.organizationId), eq(certificates.programId, programId)))
        .orderBy(asc(certificates.issuedAt)) : [];
      const header = ['Name', 'Email', 'Cohort', 'Status', 'Enrolled on', 'Attendance %', 'Sessions attended', 'Sessions missed',
        'Excused', 'Required courses completed', 'Required courses', 'Certificate code', 'Certificate status'];
      const lines = rows.map(({ e, email }) => {
        const s = stand.get(e.id)!;
        const cert = certs.filter((c) => c.enrollmentId === e.id).at(-1);
        return [
          e.fullName, email, cohorts.find((c) => c.id === e.cohortId)?.name ?? '', e.status, e.createdAt.toISOString().slice(0, 10),
          attendancePercent(s), s.attended, s.absent, s.excused, s.coursesDone, s.coursesRequired,
          cert?.code ?? '', cert ? (cert.revokedAt ? 'revoked' : 'valid') : '',
        ].map(cell).join(',');
      });
      await this.audit.record(tx, t, { action: 'report.participants_exported', targetType: 'program', targetId: programId, after: { rows: rows.length } });
      const slug = program.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'program';
      return { filename: `${slug}-participants.csv`, body: `\uFEFF${[header.join(','), ...lines].join('\r\n')}\r\n` };
    });
  }
}
