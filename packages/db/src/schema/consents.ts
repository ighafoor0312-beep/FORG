import { sql } from 'drizzle-orm';
import { foreignKey, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id } from './common.js';
import { organizations, users } from './platform.js';
import { applications } from './applications.js';

// ---------- Consent (owned by the consents module) ----------

export const consentPurpose = pgEnum('consent_purpose', ['application_processing', 'program_participation', 'impact_followup']);

/**
 * Every version of an organization's consent text for each purpose, in all three
 * languages. Never changed: a consent record points at the exact version agreed to.
 */
export const consentTexts = pgTable('consent_texts', {
  id: id(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  purpose: consentPurpose('purpose').notNull(),
  version: integer('version').notNull(),
  body: jsonb('body').notNull(),
  /** Null for the platform's starting text. */
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  unique('consent_texts_org_id_unique').on(t.organizationId, t.id),
  unique('consent_texts_purpose_version_unique').on(t.organizationId, t.purpose, t.version),
]);

/** One person's agreement to one purpose, for one application. Only withdrawn_at ever changes. */
export const consents = pgTable('consents', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  applicationId: uuid('application_id').notNull(),
  purpose: consentPurpose('purpose').notNull(),
  textId: uuid('text_id').notNull(),
  /** The language the text was shown in. */
  locale: text('locale').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
}, (t) => [
  foreignKey({
    name: 'consents_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  foreignKey({
    name: 'consents_text_fk',
    columns: [t.organizationId, t.textId],
    foreignColumns: [consentTexts.organizationId, consentTexts.id],
  }),
  uniqueIndex('consents_one_active').on(t.applicationId, t.purpose).where(sql`${t.withdrawnAt} is null`),
  index('consents_user_idx').on(t.organizationId, t.userId),
]);
