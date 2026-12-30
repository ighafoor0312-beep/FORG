import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { certificates, enrollments, organizations, users, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type {
  CertificateCheckView, CertificateSummary, CompleteInput, CompletionRow, CompletionView, EnrollmentStatus, Locale, MyCertificateView,
  RevokeCertificateInput,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { AuthContext, TenantContext } from '../common/request.js';
import { abilityFor, cohortRef, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { enqueue } from '../outbox/index.js';
import { findProgram, listCohorts, type ProgramSummary } from '../programs/index.js';
import { findActiveOrg } from '../tenancy/index.js';
import { attendancePercent, finishEnrollment, standings, type Standing } from '../enrollment/index.js';
import { certificateCode, normalizeCode } from './code.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCALES: readonly string[] = ['en', 'fa-AF', 'ps'];
const notFound = () => new NotFoundException({ detail: 'Not found.' });
const forbidden = () => new ForbiddenException({ detail: 'Only the program\u2019s managers can approve completion and issue or revoke certificates.' });

type CertRow = typeof certificates.$inferSelect;
const summary = (c: CertRow): CertificateSummary => ({
  id: c.id, code: c.code, issuedAt: c.issuedAt.toISOString(), revokedAt: c.revokedAt?.toISOString() ?? null, revokeReason: c.revokeReason,
});

function meets(program: ProgramSummary, s: Standing) {
  const percent = attendancePercent(s);
  const attendance = program.minAttendancePercent === null ? null : (percent ?? 0) >= program.minAttendancePercent;
  const courses = program.requireCourses && s.coursesRequired > 0 ? s.coursesDone >= s.coursesRequired : null;
  return { attendance, courses, all: attendance !== false && courses !== false };
}

/** Today in the program's zone, as YYYY-MM-DD: the completion date printed on the certificate. */
const today = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

/**
 * Completion and certificates (architecture document, "Program lifecycle",
 * Completion). The system checks each participant against the program's rules;
 * a program manager approves completion, which issues a certificate. Certificates
 * are never deleted: they are revoked with a reason, and both are audited.
 */
@Injectable()
export class CompletionService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /** The participant's newest certificate, for the portal. */
  static async forParticipant(tx: Tx, organizationId: string, enrollmentId: string): Promise<MyCertificateView | null> {
    const [row] = await tx.select({ c: certificates, org: organizations.name })
      .from(certificates).innerJoin(organizations, eq(organizations.id, certificates.organizationId))
      .where(and(eq(certificates.organizationId, organizationId), eq(certificates.enrollmentId, enrollmentId)))
      .orderBy(desc(certificates.issuedAt)).limit(1);
    if (!row) return null;
    const program = await findProgram(tx, organizationId, row.c.programId);
    return {
      code: row.c.code, holderName: row.c.holderName, programName: program?.name ?? '', organizationName: row.org,
      completedOn: row.c.completedOn, issuedAt: row.c.issuedAt.toISOString(), revoked: row.c.revokedAt !== null, showName: row.c.showName,
      signerName: row.c.signerName, signerTitle: row.c.signerTitle,
    };
  }

  /** Clears the holder's name from their certificates (data erasure). */
  static async eraseHolderForApplication(tx: Tx, applicationId: string) {
    const [row] = await tx.select({ id: enrollments.id }).from(enrollments).where(eq(enrollments.applicationId, applicationId));
    if (row) await tx.update(certificates).set({ holderName: '', showName: false }).where(eq(certificates.enrollmentId, row.id));
  }

  async overview(t: TenantContext, programId: string): Promise<CompletionView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      const ability = abilityFor(t);
      const canDecide = ability.can('update', programRef(programId));
      const cohorts = await listCohorts(tx, t.organizationId, programId);
      const visible = new Set(cohorts.filter((c) => ability.can('read', cohortRef(c.id, programId))).map((c) => c.id));
      if (!canDecide && !visible.size) throw notFound();
      const people = (await tx.select().from(enrollments)
        .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.programId, programId), ne(enrollments.status, 'withdrawn')))
        .orderBy(asc(enrollments.fullName), asc(enrollments.createdAt)))
        .filter((e) => canDecide || (e.cohortId !== null && visible.has(e.cohortId)));
      const ids = people.map((p) => p.id);
      const stand = await standings(tx, t.organizationId, programId, ids);
      const certs = ids.length ? await tx.select().from(certificates)
        .where(and(eq(certificates.organizationId, t.organizationId), inArray(certificates.enrollmentId, ids)))
        .orderBy(desc(certificates.issuedAt)) : [];
      const rows: CompletionRow[] = people.map((e) => {
        const s = stand.get(e.id)!;
        const cert = certs.find((c) => c.enrollmentId === e.id);
        return {
          enrollmentId: e.id, fullName: e.fullName, cohortName: cohorts.find((c) => c.id === e.cohortId)?.name ?? null,
          status: e.status as EnrollmentStatus,
          attendance: { attended: s.attended, absent: s.absent, excused: s.excused, percent: attendancePercent(s) },
          courses: { done: s.coursesDone, required: s.coursesRequired },
          meets: meets(program, s),
          certificate: cert ? summary(cert) : null,
        };
      });
      return {
        program: { id: program.id, name: program.name, timezone: program.timezone, minAttendancePercent: program.minAttendancePercent, requireCourses: program.requireCourses,
          certificateSignerName: program.certificateSignerName, certificateSignerTitle: program.certificateSignerTitle },
        rows, canDecide,
      };
    });
  }

  private async decidable(tx: Tx, t: TenantContext, enrollmentId: string) {
    if (!UUID.test(enrollmentId)) throw notFound();
    const [row] = await tx.select().from(enrollments)
      .where(and(eq(enrollments.organizationId, t.organizationId), eq(enrollments.id, enrollmentId))).for('update');
    if (!row) throw notFound();
    const ability = abilityFor(t);
    if (!ability.can('update', programRef(row.programId))) {
      if (row.cohortId && ability.can('read', cohortRef(row.cohortId, row.programId))) throw forbidden();
      throw notFound();
    }
    const program = (await findProgram(tx, t.organizationId, row.programId))!;
    return { row, program };
  }

  /** Issues a certificate for a completed enrollment and emails the holder. */
  private async issue(tx: Tx, t: TenantContext, row: typeof enrollments.$inferSelect, program: ProgramSummary) {
    let cert: CertRow | undefined;
    for (let attempt = 0; !cert && attempt < 5; attempt++) {
      // A clash of random codes is astronomically unlikely; retry rather than fail.
      [cert] = await tx.insert(certificates).values({
        organizationId: t.organizationId, programId: row.programId, enrollmentId: row.id, code: certificateCode(),
        holderName: row.fullName, completedOn: today(program.timezone), issuedBy: t.userId,
        signerName: program.certificateSignerName, signerTitle: program.certificateSignerTitle,
      }).onConflictDoNothing({ target: certificates.code }).returning();
    }
    if (!cert) throw new Error('could not allocate a certificate code');
    await this.audit.record(tx, t, {
      action: 'certificate.issued', targetType: 'certificate', targetId: cert.id, after: { enrollmentId: row.id, programId: row.programId },
    });
    await this.notify(tx, t, row, program, 'email.certificate_issued', cert.code);
    return cert;
  }

  /** Emails the holder about their certificate, in the language they accepted their place in. */
  private async notify(
    tx: Tx, t: TenantContext, row: typeof enrollments.$inferSelect, program: ProgramSummary,
    type: 'email.certificate_issued' | 'email.certificate_revoked', code: string,
  ) {
    const [person] = await tx.select({ email: users.email, status: users.status }).from(users).where(eq(users.id, row.userId));
    if (person?.status !== 'active' || !row.fullName) return; // erased or deactivated: nobody to tell
    const [org] = await tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, t.organizationId));
    await enqueue(tx, type, {
      to: person.email, locale: (LOCALES.includes(row.locale) ? row.locale : 'en') as Locale, name: row.fullName,
      programName: program.name, organizationName: org!.name, code,
    }, t.organizationId);
  }

  /** A program manager ends an active enrollment. Completing someone outside the rules needs a reason. */
  async complete(t: TenantContext, enrollmentId: string, input: CompleteInput): Promise<CompletionRow['certificate']> {
    return this.tx(t, async (tx) => {
      const { row, program } = await this.decidable(tx, t, enrollmentId);
      if (row.status !== 'active') throw new ConflictException({ code: 'not_active', detail: 'Only active participants can be completed.' });
      const s = (await standings(tx, t.organizationId, row.programId, [row.id])).get(row.id)!;
      const check = meets(program, s);
      if (input.outcome === 'completed' && !check.all && !input.note) {
        throw new BadRequestException({ code: 'rules_not_met', detail: 'This participant does not meet the completion rules. Give a reason to complete them anyway.', fields: { note: 'required' } });
      }
      await finishEnrollment(tx, row.id, input.outcome, t.userId);
      await this.audit.record(tx, t, {
        action: input.outcome === 'completed' ? 'enrollment.completed' : 'enrollment.did_not_complete', targetType: 'enrollment', targetId: row.id,
        after: { rulesMet: check.all, attendancePercent: attendancePercent(s), coursesDone: s.coursesDone, coursesRequired: s.coursesRequired, note: input.note || undefined },
      });
      if (input.outcome !== 'completed') return null;
      return summary(await this.issue(tx, t, row, program));
    });
  }

  /** A new certificate for a completed participant whose last one was revoked, e.g. after a name correction. */
  async reissue(t: TenantContext, enrollmentId: string): Promise<CertificateSummary> {
    return this.tx(t, async (tx) => {
      const { row, program } = await this.decidable(tx, t, enrollmentId);
      if (row.status !== 'completed') throw new ConflictException({ code: 'not_completed', detail: 'Only completed participants get a certificate.' });
      const [valid] = await tx.select({ id: certificates.id }).from(certificates)
        .where(and(eq(certificates.enrollmentId, row.id), isNull(certificates.revokedAt)));
      if (valid) throw new ConflictException({ code: 'has_certificate', detail: 'This participant already has a valid certificate.' });
      return summary(await this.issue(tx, t, row, program));
    });
  }

  async revoke(t: TenantContext, certificateId: string, input: RevokeCertificateInput): Promise<CertificateSummary> {
    return this.tx(t, async (tx) => {
      if (!UUID.test(certificateId)) throw notFound();
      const [cert] = await tx.select().from(certificates)
        .where(and(eq(certificates.organizationId, t.organizationId), eq(certificates.id, certificateId))).for('update');
      if (!cert) throw notFound();
      const { row, program } = await this.decidable(tx, t, cert.enrollmentId);
      if (cert.revokedAt) throw new ConflictException({ code: 'already_revoked', detail: 'This certificate was already revoked.' });
      const [updated] = await tx.update(certificates)
        .set({ revokedAt: new Date(), revokedBy: t.userId, revokeReason: input.reason }).where(eq(certificates.id, cert.id)).returning();
      await this.audit.record(tx, t, {
        action: 'certificate.revoked', targetType: 'certificate', targetId: cert.id,
        after: { enrollmentId: cert.enrollmentId, reason: input.reason },
      });
      // The holder is told it no longer counts, but not the internal reason.
      await this.notify(tx, t, row, program, 'email.certificate_revoked', cert.code);
      return summary(updated!);
    });
  }

  /** The holder chooses whether the public verification page shows their name. */
  async setPrivacy(slug: string, auth: AuthContext, programId: string, showName: boolean): Promise<MyCertificateView> {
    const org = await findActiveOrg(this.handle.db, slug);
    if (!org || !UUID.test(programId)) throw notFound();
    return withTenant(this.handle.db, { organizationId: org.id, userId: auth.userId }, async (tx) => {
      const [row] = await tx.select().from(enrollments).where(and(
        eq(enrollments.organizationId, org.id), eq(enrollments.programId, programId), eq(enrollments.userId, auth.userId),
      ));
      if (!row) throw notFound();
      const [cert] = await tx.select().from(certificates)
        .where(and(eq(certificates.enrollmentId, row.id), isNull(certificates.revokedAt))).for('update');
      if (!cert) throw notFound();
      if (cert.showName !== showName) {
        await tx.update(certificates).set({ showName }).where(eq(certificates.id, cert.id));
        await this.audit.record(tx, { organizationId: org.id, slug: org.slug, userId: auth.userId, roles: [] }, {
          action: showName ? 'certificate.name_shown' : 'certificate.name_hidden', targetType: 'certificate', targetId: cert.id,
        });
      }
      return (await CompletionService.forParticipant(tx, org.id, row.id))!;
    });
  }

  /** The public check. Anyone may ask; the answer reveals only what the page shows. */
  async check(input: string): Promise<CertificateCheckView> {
    const code = normalizeCode(input);
    if (!code) throw notFound();
    const { rows } = await this.handle.pool.query<{
      organization_name: string; program_name: string; completed_on: string; issued_at: Date; holder_name: string | null; revoked: boolean;
    }>(`select organization_name, program_name, completed_on::text as completed_on, issued_at, holder_name, revoked
          from verify_certificate($1)`, [code]);
    const r = rows[0];
    if (!r) throw notFound();
    return {
      organizationName: r.organization_name, programName: r.program_name, completedOn: r.completed_on,
      issuedAt: new Date(r.issued_at).toISOString(), holderName: r.holder_name, revoked: r.revoked,
    };
  }
}
