import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from './common.js';
import { users } from './platform.js';
import { programs } from './programs.js';

// ---------- Applications (owned by the applications module) ----------

/**
 * One row per saved version of a program's application form. Rows are never
 * updated: an application stores the id of the exact version the applicant saw.
 */
export const applicationForms = pgTable('application_forms', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  version: integer('version').notNull(),
  /** FormQuestion[] from @foroz/contracts. */
  questions: jsonb('questions').notNull(),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
}, (t) => [
  // Composite FK: a form can only belong to a program in the same organization.
  foreignKey({
    name: 'application_forms_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
  unique('application_forms_program_version_key').on(t.programId, t.version),
  unique('application_forms_org_id_key').on(t.organizationId, t.id),
]);

export const applicationStatus = pgEnum('application_status', ['draft', 'submitted', 'withdrawn']);

/** One per applicant per program. Drafts are visible only to the applicant. */
export const applications = pgTable('applications', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  /** The form version answered. Null when the program has no questions. */
  formId: uuid('form_id'),
  applicantUserId: uuid('applicant_user_id').notNull().references(() => users.id),
  status: applicationStatus('status').notNull().default('draft'),
  fullName: text('full_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  /** Answers from @foroz/contracts: question id to text or option ids. */
  answers: jsonb('answers').notNull().default({}),
  /** The language the applicant used, for emails about this application. */
  locale: text('locale').notNull().default('en'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  /** When the applicant withdrew; their answers and contact details are erased then. */
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'applications_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
  foreignKey({
    name: 'applications_form_fk',
    columns: [t.organizationId, t.formId],
    foreignColumns: [applicationForms.organizationId, applicationForms.id],
  }),
  unique('applications_program_applicant_key').on(t.programId, t.applicantUserId),
  unique('applications_org_id_key').on(t.organizationId, t.id),
  index('applications_org_program_status_idx').on(t.organizationId, t.programId, t.status),
  check('applications_submitted_at', sql`(${t.status} = 'draft') = (${t.submittedAt} IS NULL)`),
]);

// ---------- Reviews (owned by the applications module) ----------

/** A program's scoring rubric and blind-review switch. No row means no criteria, blind on. */
export const reviewSettings = pgTable('review_settings', {
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  /** ReviewCriterion[] from @foroz/contracts. */
  criteria: jsonb('criteria').notNull().default([]),
  blind: boolean('blind').notNull().default(true),
  updatedBy: uuid('updated_by'),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.programId] }),
  foreignKey({
    name: 'review_settings_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
]);

/** Who reviews which application. Being assigned is what lets a reviewer see it. */
export const reviewAssignments = pgTable('review_assignments', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  applicationId: uuid('application_id').notNull(),
  reviewerUserId: uuid('reviewer_user_id').notNull().references(() => users.id),
  assignedBy: uuid('assigned_by'),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({
    name: 'review_assignments_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  unique('review_assignments_application_reviewer_key').on(t.applicationId, t.reviewerUserId),
  index('review_assignments_org_reviewer_idx').on(t.organizationId, t.reviewerUserId),
]);

export const recommendation = pgEnum('review_recommendation', ['yes', 'maybe', 'no']);

/** One per reviewer per application; the reviewer may revise it. */
export const reviews = pgTable('reviews', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  applicationId: uuid('application_id').notNull(),
  reviewerUserId: uuid('reviewer_user_id').notNull().references(() => users.id),
  /** Criterion id to score. */
  scores: jsonb('scores').notNull().default({}),
  /** Sum of scores; null when the program has no criteria. */
  total: integer('total'),
  maxTotal: integer('max_total'),
  recommendation: recommendation('recommendation').notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'reviews_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  unique('reviews_application_reviewer_key').on(t.applicationId, t.reviewerUserId),
]);

// ---------- Decisions and offers (owned by the applications module) ----------

export const decisionOutcome = pgEnum('decision_outcome', ['selected', 'waitlisted', 'rejected']);

/**
 * Every decision ever recorded; the newest per application is the current one. Rows are
 * never changed except to stamp released_at, so the history is complete.
 */
export const decisions = pgTable('decisions', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  applicationId: uuid('application_id').notNull(),
  outcome: decisionOutcome('outcome').notNull(),
  note: text('note').notNull().default(''),
  decidedBy: uuid('decided_by').notNull(),
  /** When the applicant was told. Null while the decision is private. */
  releasedAt: timestamp('released_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({
    name: 'decisions_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  index('decisions_application_created_idx').on(t.applicationId, t.createdAt),
]);

export const offerStatus = pgEnum('offer_status', ['pending', 'accepted', 'declined', 'expired', 'withdrawn']);

/** A place offered to a selected applicant, open until it is answered or expires. */
export const offers = pgTable('offers', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  applicationId: uuid('application_id').notNull(),
  decisionId: uuid('decision_id').notNull().references(() => decisions.id),
  status: offerStatus('status').notNull().default('pending'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  respondedAt: timestamp('responded_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'offers_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  // At most one open (pending) or accepted offer per application.
  uniqueIndex('offers_one_live_per_application').on(t.applicationId).where(sql`${t.status} in ('pending', 'accepted')`),
]);
