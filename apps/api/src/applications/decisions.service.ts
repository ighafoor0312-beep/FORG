import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { applications, decisions, offers, users, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type {
  DecisionInput, DecisionOutcome, DecisionView, Locale, OfferStatus, ReleaseInput, SelectionSummary,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { enqueue } from '../outbox/index.js';
import { findProgram } from '../programs/index.js';
import { findActiveOrg } from '../tenancy/index.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });
const DAY = 24 * 3600 * 1000;

/** The newest decision per application in a program, as one row each. */
async function currentDecisions(tx: Tx, orgId: string, programId: string) {
  const rows = await tx.execute<{ id: string; application_id: string; outcome: DecisionOutcome; released_at: string | null }>(sql`
    select distinct on (d.application_id) d.id, d.application_id, d.outcome, d.released_at
    from ${decisions} d
    join ${applications} a on a.organization_id = d.organization_id and a.id = d.application_id
    where d.organization_id = ${orgId} and a.program_id = ${programId} and a.status = 'submitted'
    order by d.application_id, d.created_at desc`);
  return rows.rows.map((r) => ({ id: r.id, applicationId: r.application_id, outcome: r.outcome, released: r.released_at !== null }));
}

/**
 * Decisions and offers (architecture document, "Selection"). Decisions stay private until
 * released in bulk; releasing sends each applicant their outcome and opens offers.
 */
@Injectable()
export class DecisionsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /** Offers past their deadline stop holding a place. Run before anything counts places. */
  static async expireOffers(tx: Tx, orgId: string) {
    await tx.update(offers)
      .set({ status: 'expired', updatedAt: new Date() })
      .where(and(eq(offers.organizationId, orgId), eq(offers.status, 'pending'), lte(offers.expiresAt, new Date())));
  }

  static async latestOffer(tx: Tx, applicationId: string) {
    const [row] = await tx.select().from(offers).where(eq(offers.applicationId, applicationId)).orderBy(desc(offers.createdAt)).limit(1);
    return row ?? null;
  }

  static async latestDecision(tx: Tx, applicationId: string, releasedOnly = false) {
    const [row] = await tx.select().from(decisions)
      .where(releasedOnly ? and(eq(decisions.applicationId, applicationId), sql`${decisions.releasedAt} is not null`) : eq(decisions.applicationId, applicationId))
      .orderBy(desc(decisions.createdAt)).limit(1);
    return row ?? null;
  }

  static async history(tx: Tx, applicationId: string): Promise<DecisionView[]> {
    const rows = await tx.select({ d: decisions, email: users.email }).from(decisions)
      .innerJoin(users, eq(users.id, decisions.decidedBy))
      .where(eq(decisions.applicationId, applicationId))
      .orderBy(desc(decisions.createdAt));
    return rows.map(({ d, email }) => ({
      outcome: d.outcome, note: d.note, decidedByEmail: email,
      createdAt: d.createdAt.toISOString(), releasedAt: d.releasedAt?.toISOString() ?? null,
    }));
  }

  private async managedProgram(tx: Tx, t: TenantContext, programId: string) {
    const program = await findProgram(tx, t.organizationId, programId);
    if (!program) throw notFound();
    if (!abilityFor(t).can('update', programRef(programId))) {
      throw new ForbiddenException({ detail: "Only the program's managers can make decisions." });
    }
    return program;
  }

  async decide(t: TenantContext, applicationId: string, input: DecisionInput) {
    return this.tx(t, async (tx) => {
      if (!UUID.test(applicationId)) throw notFound();
      const [app] = await tx.select().from(applications)
        .where(and(eq(applications.organizationId, t.organizationId), eq(applications.id, applicationId)));
      if (!app || app.status === 'draft') throw notFound();
      // Reviewers reach the application but may not decide; others never see it.
      const canManage = abilityFor(t).can('update', programRef(app.programId));
      if (!canManage) throw new ForbiddenException({ detail: "Only the program's managers can make decisions." });
      if (app.status !== 'submitted') throw new ConflictException({ code: 'withdrawn', detail: 'This application was withdrawn.' });

      await DecisionsService.expireOffers(tx, t.organizationId);
      const offer = await DecisionsService.latestOffer(tx, applicationId);
      if (offer?.status === 'accepted' && input.outcome !== 'selected') {
        throw new ConflictException({ code: 'accepted', detail: 'This applicant has already accepted their place.' });
      }
      const [row] = await tx.insert(decisions)
        .values({ organizationId: t.organizationId, applicationId, outcome: input.outcome, note: input.note, decidedBy: t.userId })
        .returning();
      await this.audit.record(tx, t, {
        action: 'decision.recorded', targetType: 'application', targetId: applicationId, after: { outcome: input.outcome },
      });
      return { outcome: row!.outcome, createdAt: row!.createdAt.toISOString() };
    });
  }

  private static async summaryIn(tx: Tx, orgId: string, programId: string, capacity: number | null): Promise<SelectionSummary> {
    await DecisionsService.expireOffers(tx, orgId);
    const current = await currentDecisions(tx, orgId, programId);
    const offerCounts = await tx.execute<{ status: OfferStatus; n: number }>(sql`
      select o.status, count(*)::int as n from ${offers} o
      join ${applications} a on a.organization_id = o.organization_id and a.id = o.application_id
      where o.organization_id = ${orgId} and a.program_id = ${programId} and o.status in ('pending', 'accepted')
      group by o.status`);
    const count = (s: OfferStatus) => offerCounts.rows.find((r) => r.status === s)?.n ?? 0;
    const unreleased = { selected: 0, waitlisted: 0, rejected: 0 };
    for (const d of current) if (!d.released) unreleased[d.outcome]++;
    return {
      capacity,
      accepted: count('accepted'),
      pendingOffers: count('pending'),
      placesTaken: count('accepted') + count('pending'),
      unreleased,
      waitlisted: current.filter((d) => d.released && d.outcome === 'waitlisted').length,
    };
  }

  async summary(t: TenantContext, programId: string): Promise<SelectionSummary> {
    return this.tx(t, async (tx) => {
      const program = await this.managedProgram(tx, t, programId);
      return DecisionsService.summaryIn(tx, t.organizationId, programId, program.capacity);
    });
  }

  /** Tells every applicant with an unreleased decision, opening offers for those selected. */
  async release(t: TenantContext, programId: string, input: ReleaseInput): Promise<SelectionSummary> {
    return this.tx(t, async (tx) => {
      const program = await this.managedProgram(tx, t, programId);
      const before = await DecisionsService.summaryIn(tx, t.organizationId, programId, program.capacity);
      const pending = (await currentDecisions(tx, t.organizationId, programId)).filter((d) => !d.released);
      if (!pending.length) throw new ConflictException({ code: 'nothing', detail: 'There are no decisions to release.' });

      const live = await tx.select({ applicationId: offers.applicationId, id: offers.id, status: offers.status }).from(offers)
        .where(and(inArray(offers.applicationId, pending.map((d) => d.applicationId)), inArray(offers.status, ['pending', 'accepted'])));
      const hasLive = new Set(live.map((o) => o.applicationId));
      const newOffers = pending.filter((d) => d.outcome === 'selected' && !hasLive.has(d.applicationId));
      // Offers that are being withdrawn free their place before new ones are counted.
      const withdrawing = live.filter((o) => o.status === 'pending' && pending.some((d) => d.applicationId === o.applicationId && d.outcome !== 'selected'));
      const placesLeft = program.capacity === null ? Infinity : program.capacity - before.placesTaken + withdrawing.length;
      if (newOffers.length > placesLeft) {
        throw new ConflictException({
          code: 'over_capacity',
          detail: `Only ${placesLeft} places are free, but ${newOffers.length} applicants are selected.`,
          placesLeft, selected: newOffers.length,
        });
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + input.offerDays * DAY);
      if (withdrawing.length) {
        await tx.update(offers).set({ status: 'withdrawn', updatedAt: now }).where(inArray(offers.id, withdrawing.map((o) => o.id)));
      }
      if (newOffers.length) {
        await tx.insert(offers).values(newOffers.map((d) => ({
          organizationId: t.organizationId, applicationId: d.applicationId, decisionId: d.id, expiresAt,
        })));
      }
      await tx.update(decisions).set({ releasedAt: now })
        .where(and(inArray(decisions.id, pending.map((d) => d.id)), isNull(decisions.releasedAt)));

      const recipients = await tx
        .select({ id: applications.id, name: applications.fullName, locale: applications.locale, email: users.email })
        .from(applications).innerJoin(users, eq(users.id, applications.applicantUserId))
        .where(inArray(applications.id, pending.map((d) => d.applicationId)));
      const org = await findActiveOrg(this.handle.db, t.slug);
      for (const d of pending) {
        const r = recipients.find((x) => x.id === d.applicationId)!;
        await enqueue(tx, 'email.decision_released', {
          to: r.email, locale: r.locale as Locale, name: r.name, outcome: d.outcome,
          programName: program.name, organizationName: org?.name ?? '',
          orgSlug: t.slug, programId, timezone: program.timezone,
          expiresAt: d.outcome === 'selected' && !hasLive.has(d.applicationId) ? expiresAt.toISOString() : null,
        });
      }
      await this.audit.record(tx, t, {
        action: 'decisions.released', targetType: 'program', targetId: programId,
        after: { ...before.unreleased, offerDays: input.offerDays },
      });
      return DecisionsService.summaryIn(tx, t.organizationId, programId, program.capacity);
    });
  }
}
