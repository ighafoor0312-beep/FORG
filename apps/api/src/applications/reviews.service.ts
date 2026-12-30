import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  applicationForms, applications, decisions, memberships, reviewAssignments, reviewSettings, reviews, users,
  withTenant, type DbHandle, type Tx,
} from '@foroz/db';
import {
  applicationLabel,
  type Answers, type ApplicationDetailView, type AssignReviewersInput, type FormQuestion, type MyReviewItem,
  type ReviewCriterion, type ReviewInput, type ReviewSettingsInput, type ReviewSettingsView, type ReviewView,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { enqueue } from '../outbox/index.js';
import { findProgram } from '../programs/index.js';
import { DecisionsService } from './decisions.service.js';
import { ConsentsService } from '../consents/index.js';
import { FieldCipher } from '../common/field-cipher.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });

type Settings = { criteria: ReviewCriterion[]; blind: boolean };

/**
 * Review and scoring (architecture document, "Selection"). Program managers set the
 * rubric and assign reviewers; a reviewer sees only the applications assigned to them,
 * without the applicant's identity while the program reviews blind.
 */
@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly audit: AuditService,
    private readonly cipher: FieldCipher,
  ) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  private static async settings(tx: Tx, orgId: string, programId: string): Promise<Settings> {
    const [row] = await tx.select().from(reviewSettings)
      .where(and(eq(reviewSettings.organizationId, orgId), eq(reviewSettings.programId, programId)));
    return { criteria: (row?.criteria as ReviewCriterion[] | undefined) ?? [], blind: row?.blind ?? true };
  }

  private static async reviewCount(tx: Tx, orgId: string, programId: string) {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(reviews)
      .innerJoin(applications, and(eq(applications.organizationId, reviews.organizationId), eq(applications.id, reviews.applicationId)))
      .where(and(eq(reviews.organizationId, orgId), eq(applications.programId, programId)));
    return row?.n ?? 0;
  }

  private canManage = (t: TenantContext, programId: string) => abilityFor(t).can('update', programRef(programId));

  // ---------- Settings ----------

  async getSettings(t: TenantContext, programId: string): Promise<ReviewSettingsView> {
    return this.tx(t, async (tx) => {
      if (!(await findProgram(tx, t.organizationId, programId))) throw notFound();
      const s = await ReviewsService.settings(tx, t.organizationId, programId);
      return { ...s, locked: (await ReviewsService.reviewCount(tx, t.organizationId, programId)) > 0, canEdit: this.canManage(t, programId) };
    });
  }

  async saveSettings(t: TenantContext, programId: string, input: ReviewSettingsInput): Promise<ReviewSettingsView> {
    return this.tx(t, async (tx) => {
      if (!(await findProgram(tx, t.organizationId, programId))) throw notFound();
      if (!this.canManage(t, programId)) throw new ForbiddenException({ detail: "Only the program's managers can change review settings." });
      const before = await ReviewsService.settings(tx, t.organizationId, programId);
      const locked = (await ReviewsService.reviewCount(tx, t.organizationId, programId)) > 0;
      if (locked && JSON.stringify(before.criteria) !== JSON.stringify(input.criteria)) {
        throw new ConflictException({ code: 'locked', detail: 'Criteria cannot change after reviews have started.' });
      }
      await tx.insert(reviewSettings)
        .values({ organizationId: t.organizationId, programId, criteria: input.criteria, blind: input.blind, updatedBy: t.userId })
        .onConflictDoUpdate({
          target: [reviewSettings.organizationId, reviewSettings.programId],
          set: { criteria: input.criteria, blind: input.blind, updatedBy: t.userId, updatedAt: new Date() },
        });
      await this.audit.record(tx, t, {
        action: 'review_settings.updated', targetType: 'program', targetId: programId, before, after: input,
      });
      return { ...input, locked, canEdit: true };
    });
  }

  // ---------- One application ----------

  /** A submitted (or withdrawn) application the caller may see, with their relationship to it. */
  private async access(tx: Tx, t: TenantContext, id: string) {
    if (!UUID.test(id)) throw notFound();
    const [app] = await tx.select().from(applications)
      .where(and(eq(applications.organizationId, t.organizationId), eq(applications.id, id)));
    // Drafts belong to the applicant until submitted.
    if (!app || app.status === 'draft') throw notFound();
    const canManage = this.canManage(t, app.programId);
    const [assignment] = await tx.select({ id: reviewAssignments.id }).from(reviewAssignments)
      .where(and(eq(reviewAssignments.applicationId, id), eq(reviewAssignments.reviewerUserId, t.userId)));
    // Outside the caller's scope the application does not exist for them.
    if (!canManage && !assignment) throw notFound();
    return { app, canManage, assigned: !!assignment };
  }

  private static async reviewsOf(tx: Tx, applicationId: string): Promise<ReviewView[]> {
    const rows = await tx
      .select({ review: reviews, email: users.email })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.reviewerUserId))
      .where(eq(reviews.applicationId, applicationId))
      .orderBy(asc(reviews.createdAt));
    return rows.map(({ review: r, email }) => ({
      reviewerUserId: r.reviewerUserId,
      reviewerEmail: email,
      scores: r.scores as Record<string, number>,
      total: r.total,
      maxTotal: r.maxTotal,
      recommendation: r.recommendation,
      comment: r.comment,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async detail(t: TenantContext, id: string): Promise<ApplicationDetailView> {
    return this.tx(t, async (tx) => {
      const { app, canManage, assigned } = await this.access(tx, t, id);
      const program = (await findProgram(tx, t.organizationId, app.programId))!;
      const settings = await ReviewsService.settings(tx, t.organizationId, app.programId);
      const [form] = app.formId
        ? await tx.select({ questions: applicationForms.questions }).from(applicationForms)
            .where(and(eq(applicationForms.organizationId, t.organizationId), eq(applicationForms.id, app.formId)))
        : [];
      const all = await ReviewsService.reviewsOf(tx, id);
      const mine = all.find((r) => r.reviewerUserId === t.userId) ?? null;
      const decided = await DecisionsService.latestDecision(tx, id);
      // Blind review lasts until a decision is made (architecture document, "Privacy").
      const showIdentity = canManage || !settings.blind || decided !== null;
      const [applicant] = showIdentity
        ? await tx.select({ email: users.email }).from(users).where(eq(users.id, app.applicantUserId))
        : [];

      const view: ApplicationDetailView = {
        id: app.id,
        label: applicationLabel(app.id),
        program: { id: program.id, name: program.name, timezone: program.timezone },
        status: app.status,
        submittedAt: app.submittedAt?.toISOString() ?? null,
        applicant: showIdentity ? { fullName: app.fullName, email: applicant?.email ?? '', phone: this.cipher.openText(app.organizationId, app.phone) } : null,
        questions: (form?.questions as FormQuestion[] | undefined) ?? [],
        answers: this.cipher.openJson<Answers>(app.organizationId, app.answers),
        criteria: settings.criteria,
        me: { canManage, assigned, review: mine },
        // A reviewer forms their own view before seeing anyone else's.
        reviews: canManage || mine ? all.filter((r) => r.reviewerUserId !== t.userId) : [],
      };
      if (canManage) {
        await DecisionsService.expireOffers(tx, t.organizationId);
        view.decisions = await DecisionsService.history(tx, id);
        view.consents = await ConsentsService.forApplication(tx, id);
        const offer = await DecisionsService.latestOffer(tx, id);
        view.offer = offer && {
          status: offer.status, expiresAt: offer.expiresAt.toISOString(), respondedAt: offer.respondedAt?.toISOString() ?? null,
        };
        view.reviewers = await tx
          .select({ userId: reviewAssignments.reviewerUserId, email: users.email })
          .from(reviewAssignments)
          .innerJoin(users, eq(users.id, reviewAssignments.reviewerUserId))
          .where(eq(reviewAssignments.applicationId, id))
          .orderBy(asc(users.email));
        view.assignable = (await tx
          .select({ userId: memberships.userId, email: users.email })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.status, 'active')))
          .orderBy(asc(users.email)))
          // Nobody reviews their own application.
          .filter((m) => m.userId !== app.applicantUserId);
      }
      // Opening an application's answers is a sensitive read (architecture document, "Privacy").
      await this.audit.record(tx, t, {
        action: 'application.viewed', targetType: 'application', targetId: id, after: { identityShown: showIdentity },
      });
      return view;
    });
  }

  async assign(t: TenantContext, id: string, input: AssignReviewersInput) {
    return this.tx(t, async (tx) => {
      const { app, canManage } = await this.access(tx, t, id);
      if (!canManage) throw new ForbiddenException({ detail: "Only the program's managers can assign reviewers." });
      const wanted = [...new Set(input.reviewerIds)];
      if (wanted.includes(app.applicantUserId)) {
        throw new BadRequestException({ detail: 'An applicant cannot review their own application.' });
      }
      if (wanted.length) {
        const members = await tx.select({ userId: memberships.userId }).from(memberships)
          .where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.status, 'active'), inArray(memberships.userId, wanted)));
        if (members.length !== wanted.length) {
          throw new BadRequestException({ detail: 'Reviewers must be active staff of this organization.' });
        }
      }
      const current = (await tx.select({ userId: reviewAssignments.reviewerUserId }).from(reviewAssignments)
        .where(eq(reviewAssignments.applicationId, id))).map((r) => r.userId);
      const added = wanted.filter((u) => !current.includes(u));
      const removed = current.filter((u) => !wanted.includes(u));
      if (removed.length) {
        await tx.delete(reviewAssignments)
          .where(and(eq(reviewAssignments.applicationId, id), inArray(reviewAssignments.reviewerUserId, removed)));
      }
      if (added.length) {
        await tx.insert(reviewAssignments).values(added.map((reviewerUserId) => ({
          organizationId: t.organizationId, applicationId: id, reviewerUserId, assignedBy: t.userId,
        })));
        const program = (await findProgram(tx, t.organizationId, app.programId))!;
        const emails = await tx.select({ email: users.email }).from(users).where(inArray(users.id, added));
        for (const { email } of emails) {
          await enqueue(tx, 'email.review_assigned', {
            to: email, locale: 'en', programName: program.name, label: applicationLabel(id), orgSlug: t.slug, applicationId: id,
          });
        }
      }
      if (added.length || removed.length) {
        await this.audit.record(tx, t, {
          action: 'reviewers.assigned', targetType: 'application', targetId: id, after: { added, removed },
        });
      }
      return { reviewerIds: wanted };
    });
  }

  async review(t: TenantContext, id: string, input: ReviewInput): Promise<ReviewView> {
    return this.tx(t, async (tx) => {
      const { app, assigned } = await this.access(tx, t, id);
      if (!assigned) throw new ForbiddenException({ detail: 'Only reviewers assigned to this application can review it.' });
      if (app.status !== 'submitted') throw new ConflictException({ code: 'withdrawn', detail: 'This application was withdrawn.' });

      const { criteria } = await ReviewsService.settings(tx, t.organizationId, app.programId);
      const errors: Record<string, string> = {};
      for (const c of criteria) {
        const score = input.scores[c.id];
        if (score === undefined) errors[c.id] = 'required';
        else if (score > c.maxScore) errors[c.id] = 'too_high';
      }
      for (const key of Object.keys(input.scores)) if (!criteria.some((c) => c.id === key)) errors[key] = 'unknown';
      if (Object.keys(errors).length) throw new BadRequestException({ detail: 'Check the scores.', scores: errors });

      const total = criteria.length ? criteria.reduce((sum, c) => sum + input.scores[c.id]!, 0) : null;
      const maxTotal = criteria.length ? criteria.reduce((sum, c) => sum + c.maxScore, 0) : null;
      const values = { scores: input.scores, total, maxTotal, recommendation: input.recommendation, comment: input.comment };
      const [row] = await tx.insert(reviews)
        .values({ ...values, organizationId: t.organizationId, applicationId: id, reviewerUserId: t.userId })
        .onConflictDoUpdate({ target: [reviews.applicationId, reviews.reviewerUserId], set: { ...values, updatedAt: new Date() } })
        .returning();
      await this.audit.record(tx, t, {
        action: 'review.submitted', targetType: 'application', targetId: id, after: { total, maxTotal, recommendation: input.recommendation },
      });
      const [me] = await tx.select({ email: users.email }).from(users).where(eq(users.id, t.userId));
      return {
        reviewerUserId: t.userId, reviewerEmail: me?.email ?? '', ...values, updatedAt: row!.updatedAt.toISOString(),
      };
    });
  }

  // ---------- Reviewer queue ----------

  async mine(t: TenantContext): Promise<{ items: MyReviewItem[] }> {
    return this.tx(t, async (tx) => {
      const rows = await tx
        .select({
          applicationId: applications.id, programId: applications.programId,
          fullName: applications.fullName, submittedAt: applications.submittedAt,
          blind: sql<boolean>`coalesce(${reviewSettings.blind}, true) and not exists (select 1 from ${decisions} where ${decisions.applicationId} = ${applications.id})`,
          reviewed: sql<boolean>`exists (select 1 from ${reviews} where ${reviews.applicationId} = ${applications.id} and ${reviews.reviewerUserId} = ${t.userId})`,
        })
        .from(reviewAssignments)
        .innerJoin(applications, and(eq(applications.organizationId, reviewAssignments.organizationId), eq(applications.id, reviewAssignments.applicationId)))
        .leftJoin(reviewSettings, and(eq(reviewSettings.organizationId, applications.organizationId), eq(reviewSettings.programId, applications.programId)))
        .where(and(eq(reviewAssignments.organizationId, t.organizationId), eq(reviewAssignments.reviewerUserId, t.userId), eq(applications.status, 'submitted')))
        .orderBy(asc(applications.submittedAt));
      // Program names come from the programs module, which owns that table.
      const names = new Map<string, string>();
      for (const programId of new Set(rows.map((r) => r.programId))) {
        names.set(programId, (await findProgram(tx, t.organizationId, programId))?.name ?? '');
      }
      return {
        items: rows.map((r) => ({
          applicationId: r.applicationId,
          label: applicationLabel(r.applicationId),
          program: { id: r.programId, name: names.get(r.programId) ?? '' },
          applicantName: r.blind && !this.canManage(t, r.programId) ? null : r.fullName,
          submittedAt: r.submittedAt?.toISOString() ?? null,
          reviewed: r.reviewed,
        })),
      };
    });
  }
}
