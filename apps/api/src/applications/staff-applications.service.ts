import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { applications, decisions, offers, reviewAssignments, reviews, users, withTenant, type DbHandle } from '@foroz/db';
import { applicationLabel, type ApplicationSummary } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { findProgram } from '../programs/index.js';
import { DecisionsService } from './decisions.service.js';
import { FieldCipher } from '../common/field-cipher.js';

@Injectable()
export class StaffApplicationsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly cipher: FieldCipher) {}

  /**
   * Submitted and withdrawn applications for the program's managers. Drafts are the
   * applicant's own until submitted: staff see only how many are in progress.
   */
  async list(t: TenantContext, programId: string): Promise<{ items: ApplicationSummary[]; drafts: number }> {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw new NotFoundException({ detail: 'Not found.' });
      if (!abilityFor(t).can('update', programRef(programId))) {
        throw new ForbiddenException({ detail: "Only the program's managers can see its applications." });
      }
      await DecisionsService.expireOffers(tx, t.organizationId);
      const where = and(eq(applications.organizationId, t.organizationId), eq(applications.programId, programId));
      const rows = await tx
        .select({
          id: applications.id, fullName: applications.fullName, email: users.email, phone: applications.phone,
          status: applications.status, submittedAt: applications.submittedAt,
          reviewsAssigned: sql<number>`(select count(*)::int from ${reviewAssignments} where ${reviewAssignments.applicationId} = ${applications.id})`,
          reviewsDone: sql<number>`(select count(*)::int from ${reviews} where ${reviews.applicationId} = ${applications.id})`,
          decisionOutcome: sql<'selected' | 'waitlisted' | 'rejected' | null>`(select ${decisions.outcome} from ${decisions} where ${decisions.applicationId} = ${applications.id} order by ${decisions.createdAt} desc limit 1)`,
          decisionReleased: sql<boolean>`coalesce((select ${decisions.releasedAt} is not null from ${decisions} where ${decisions.applicationId} = ${applications.id} order by ${decisions.createdAt} desc limit 1), false)`,
          offerStatus: sql<'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn' | null>`(select ${offers.status} from ${offers} where ${offers.applicationId} = ${applications.id} order by ${offers.createdAt} desc limit 1)`,
          averageTotal: sql<number | null>`(select round(avg(${reviews.total}), 1)::float from ${reviews} where ${reviews.applicationId} = ${applications.id})`,
        })
        .from(applications)
        .innerJoin(users, eq(users.id, applications.applicantUserId))
        .where(and(where, sql`${applications.status} <> 'draft'`))
        .orderBy(desc(applications.submittedAt));
      const [drafts] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(applications)
        .where(and(where, eq(applications.status, 'draft')));
      return {
        items: rows.map(({ decisionOutcome, decisionReleased, ...r }) => ({
          ...r,
          phone: this.cipher.openText(t.organizationId, r.phone),
          label: applicationLabel(r.id),
          submittedAt: r.submittedAt?.toISOString() ?? null,
          decision: decisionOutcome ? { outcome: decisionOutcome, released: decisionReleased } : null,
        })),
        drafts: drafts?.n ?? 0,
      };
    });
  }
}
