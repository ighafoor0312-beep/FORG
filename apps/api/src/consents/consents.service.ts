import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, max } from 'drizzle-orm';
import { consentTexts, consents, withTenant, type DbHandle, type Tx } from '@foroz/db';
import {
  ConsentPurpose, DEFAULT_CONSENT_TEXTS,
  type ConsentRecordView, type ConsentTextInput, type ConsentTextView, type Locale,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor } from '../access/index.js';
import { AuditService } from '../audit/index.js';

type TextRow = typeof consentTexts.$inferSelect;
const PURPOSES = ConsentPurpose.options;

const toView = (r: TextRow): ConsentTextView => ({
  id: r.id, purpose: r.purpose, version: r.version, body: r.body as Record<Locale, string>, createdAt: r.createdAt.toISOString(),
});

export interface GrantRequest {
  organizationId: string;
  userId: string;
  applicationId: string;
  purpose: ConsentPurpose;
  textId: string;
  locale: Locale;
}

/**
 * Consent per purpose, against the exact text version agreed to (architecture document,
 * "Privacy"). This module records consent; the module that owns the data a purpose
 * covers decides what withdrawing deletes.
 */
@Injectable()
export class ConsentsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  /** The newest text per purpose. An organization starts with the platform's texts as version 1. */
  static async current(tx: Tx, organizationId: string): Promise<Record<ConsentPurpose, ConsentTextView>> {
    const newest = async () => {
      const rows = await tx.selectDistinctOn([consentTexts.purpose]).from(consentTexts)
        .where(eq(consentTexts.organizationId, organizationId))
        .orderBy(consentTexts.purpose, desc(consentTexts.version));
      return new Map(rows.map((r) => [r.purpose, r]));
    };
    let found = await newest();
    const missing = PURPOSES.filter((p) => !found.has(p));
    if (missing.length) {
      // Two first visits at once both try; the unique (purpose, version) keeps one.
      await tx.insert(consentTexts)
        .values(missing.map((purpose) => ({ organizationId, purpose, version: 1, body: DEFAULT_CONSENT_TEXTS[purpose] })))
        .onConflictDoNothing();
      found = await newest();
    }
    return Object.fromEntries(PURPOSES.map((p) => [p, toView(found.get(p)!)])) as Record<ConsentPurpose, ConsentTextView>;
  }

  /**
   * Records agreement to the current text. Agreeing to an older version is refused, so
   * nobody is recorded as agreeing to words they were not shown. Already agreed: no change.
   */
  static async grant(tx: Tx, g: GrantRequest) {
    const texts = await ConsentsService.current(tx, g.organizationId);
    if (texts[g.purpose].id !== g.textId) {
      throw new ConflictException({ code: 'consent_changed', detail: 'The consent text changed. Please read it again.' });
    }
    const [active] = await tx.select().from(consents)
      .where(and(eq(consents.applicationId, g.applicationId), eq(consents.purpose, g.purpose), isNull(consents.withdrawnAt)));
    if (active) return { created: false };
    await tx.insert(consents).values({
      organizationId: g.organizationId, userId: g.userId, applicationId: g.applicationId,
      purpose: g.purpose, textId: g.textId, locale: g.locale,
    });
    return { created: true };
  }

  /** Marks the purposes withdrawn and returns the ones that were active. */
  static async withdraw(tx: Tx, applicationId: string, purposes: ConsentPurpose[]): Promise<ConsentPurpose[]> {
    const rows = await tx.update(consents).set({ withdrawnAt: new Date() })
      .where(and(eq(consents.applicationId, applicationId), inArray(consents.purpose, purposes), isNull(consents.withdrawnAt)))
      .returning({ purpose: consents.purpose });
    return rows.map((r) => r.purpose);
  }

  static async isActive(tx: Tx, applicationId: string, purpose: ConsentPurpose) {
    const [row] = await tx.select({ id: consents.id }).from(consents)
      .where(and(eq(consents.applicationId, applicationId), eq(consents.purpose, purpose), isNull(consents.withdrawnAt)));
    return Boolean(row);
  }

  static async forApplication(tx: Tx, applicationId: string): Promise<ConsentRecordView[]> {
    const rows = await tx.select({ c: consents, version: consentTexts.version }).from(consents)
      .innerJoin(consentTexts, eq(consentTexts.id, consents.textId))
      .where(eq(consents.applicationId, applicationId))
      .orderBy(desc(consents.grantedAt));
    return rows.map(({ c, version }) => ({
      purpose: c.purpose, version, locale: c.locale as Locale,
      grantedAt: c.grantedAt.toISOString(), withdrawnAt: c.withdrawnAt?.toISOString() ?? null,
    }));
  }

  // ----- Staff: reading and publishing texts -----

  async texts(t: TenantContext) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, async (tx) => {
      const current = await ConsentsService.current(tx, t.organizationId);
      return { current, canEdit: abilityFor(t).can('update', 'Organization') };
    });
  }

  /** A new version for one purpose. Earlier agreements keep pointing at the version they saw. */
  async publish(t: TenantContext, input: ConsentTextInput) {
    if (!abilityFor(t).can('update', 'Organization')) {
      throw new ForbiddenException({ detail: 'Only owners and admins can change consent texts.' });
    }
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, async (tx) => {
      const current = await ConsentsService.current(tx, t.organizationId);
      const before = current[input.purpose];
      const same = (Object.keys(input.body) as Locale[]).every((l) => input.body[l] === before.body[l]);
      if (same) return { changed: false, text: before };
      const [{ top } = { top: 0 }] = await tx.select({ top: max(consentTexts.version) }).from(consentTexts)
        .where(and(eq(consentTexts.organizationId, t.organizationId), eq(consentTexts.purpose, input.purpose)));
      const [row] = await tx.insert(consentTexts).values({
        organizationId: t.organizationId, purpose: input.purpose, version: (top ?? 0) + 1, body: input.body, createdBy: t.userId,
      }).returning();
      await this.audit.record(tx, t, {
        action: 'consent_text.published', targetType: 'consent_text', targetId: row!.id,
        after: { purpose: input.purpose, version: row!.version },
      });
      return { changed: true, text: toView(row!) };
    });
  }
}
