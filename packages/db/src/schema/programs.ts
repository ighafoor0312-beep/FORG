import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from './common.js';
import { organizations } from './platform.js';

// ---------- Programs (owned by the programs module) ----------

/** draft: staff only · published: listed publicly · archived: read-only history. Programs are never deleted. */
export const programStatus = pgEnum('program_status', ['draft', 'published', 'archived']);

export const programs = pgTable('programs', {
  id: id(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  status: programStatus('status').notNull().default('draft'),
  /** Places available. Null = not limited. */
  capacity: integer('capacity'),
  /** IANA zone the program's dates are shown and entered in, e.g. Asia/Kabul. */
  timezone: text('timezone').notNull().default('Asia/Kabul'),
  applicationsOpenAt: timestamp('applications_open_at', { withTimezone: true }),
  applicationsCloseAt: timestamp('applications_close_at', { withTimezone: true }),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  /** Completion rule: share of sessions attended (present or late; excused ones not counted). Null = no minimum. */
  minAttendancePercent: integer('min_attendance_percent'),
  /** Completion rule: every required course completed and verified. */
  requireCourses: boolean('require_courses').notNull().default(true),
  /** Printed on certificates under a signature line, e.g. the program lead. Empty: no signature line. */
  certificateSignerName: text('certificate_signer_name').notNull().default(''),
  certificateSignerTitle: text('certificate_signer_title').notNull().default(''),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  // Target for composite foreign keys from cohorts, forms and applications.
  unique('programs_org_id_key').on(t.organizationId, t.id),
  index('programs_org_status_idx').on(t.organizationId, t.status),
  check('programs_min_attendance', sql`${t.minAttendancePercent} is null or ${t.minAttendancePercent} between 0 and 100`),
  check('programs_capacity_positive', sql`${t.capacity} is null or ${t.capacity} > 0`),
  check('programs_window_order', sql`${t.applicationsCloseAt} is null or ${t.applicationsOpenAt} is null or ${t.applicationsCloseAt} > ${t.applicationsOpenAt}`),
  check('programs_dates_order', sql`${t.endsOn} is null or ${t.startsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
  // Only a program with an application window can be public.
  check('programs_published_has_window', sql`${t.status} <> 'published' or (${t.applicationsOpenAt} is not null and ${t.applicationsCloseAt} is not null)`),
]);

/**
 * A group of participants in one program who study together, with its own staff
 * (instructors and mentors hold roles scoped to the cohort). Never deleted once
 * someone is enrolled in it.
 */
export const cohorts = pgTable('cohorts', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  name: text('name').notNull(),
  /** Places in this cohort. Null = not limited (the program's capacity still applies). */
  capacity: integer('capacity'),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'cohorts_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
  unique('cohorts_org_id_key').on(t.organizationId, t.id),
  // Target for enrollments, so an enrollment's cohort is always in the enrollment's program.
  unique('cohorts_org_program_id_key').on(t.organizationId, t.programId, t.id),
  unique('cohorts_program_name_key').on(t.programId, t.name),
  check('cohorts_capacity_positive', sql`${t.capacity} is null or ${t.capacity} > 0`),
  check('cohorts_dates_order', sql`${t.endsOn} is null or ${t.startsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
]);

/**
 * A course participants of a program take, usually on another platform linked by
 * URL (architecture document, ADR-0013). Title and description are written in up to
 * three languages. Archived instead of deleted, so progress on it stays meaningful.
 */
export const courses = pgTable('courses', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  /** LocalizedText from @foroz/contracts. */
  title: jsonb('title').notNull(),
  description: jsonb('description').notNull().default({}),
  url: text('url').notNull().default(''),
  /** Counts toward completing the program. */
  required: boolean('required').notNull().default(true),
  dueOn: date('due_on'),
  position: integer('position').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'courses_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
  unique('courses_org_id_key').on(t.organizationId, t.id),
  // Target for progress records, so progress is always on a course of the enrollment's program.
  unique('courses_org_program_id_key').on(t.organizationId, t.programId, t.id),
  index('courses_program_idx').on(t.programId, t.position),
]);
