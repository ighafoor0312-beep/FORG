import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from './common.js';
import { users } from './platform.js';
import { cohorts, programs } from './programs.js';
import { applications } from './applications.js';

// ---------- Enrollment (owned by the enrollment module) ----------

/** active: taking part · completed / did_not_complete: finished · withdrawn: left before the end. */
export const enrollmentStatus = pgEnum('enrollment_status', ['active', 'completed', 'withdrawn', 'did_not_complete']);

/**
 * A participant's place in a program, created when they accept an offer. One per
 * application. The cohort can be empty until staff place them.
 */
export const enrollments = pgTable('enrollments', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  applicationId: uuid('application_id').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  cohortId: uuid('cohort_id'),
  /**
   * The name given in the application, copied when the offer is accepted, so the
   * enrollment module never reads application tables. Erased with the application.
   */
  fullName: text('full_name').notNull().default(''),
  status: enrollmentStatus('status').notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'enrollments_program_fk',
    columns: [t.organizationId, t.programId],
    foreignColumns: [programs.organizationId, programs.id],
  }).onDelete('cascade'),
  foreignKey({
    name: 'enrollments_application_fk',
    columns: [t.organizationId, t.applicationId],
    foreignColumns: [applications.organizationId, applications.id],
  }).onDelete('cascade'),
  // The cohort must belong to the same program (matched on all three columns; a null cohort skips the check).
  foreignKey({
    name: 'enrollments_cohort_fk',
    columns: [t.organizationId, t.programId, t.cohortId],
    foreignColumns: [cohorts.organizationId, cohorts.programId, cohorts.id],
  }),
  unique('enrollments_application_key').on(t.applicationId),
  unique('enrollments_org_id_key').on(t.organizationId, t.id),
  index('enrollments_org_program_idx').on(t.organizationId, t.programId, t.status),
  index('enrollments_cohort_idx').on(t.cohortId),
  index('enrollments_user_idx').on(t.userId),
]);

/** Every status and cohort change of an enrollment, never rewritten. */
export const enrollmentHistory = pgTable('enrollment_history', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  enrollmentId: uuid('enrollment_id').notNull(),
  status: enrollmentStatus('status').notNull(),
  cohortId: uuid('cohort_id'),
  /** Why, in a few words: accepted_offer, moved, consent_withdrawn, application_withdrawn. */
  reason: text('reason').notNull(),
  changedBy: uuid('changed_by'),
  createdAt: createdAt(),
}, (t) => [
  foreignKey({
    name: 'enrollment_history_enrollment_fk',
    columns: [t.organizationId, t.enrollmentId],
    foreignColumns: [enrollments.organizationId, enrollments.id],
  }).onDelete('cascade'),
  index('enrollment_history_enrollment_idx').on(t.enrollmentId, t.createdAt),
]);

// ---------- Class sessions and attendance (owned by the enrollment module) ----------

/** A cancelled session stays listed (participants were told about it) but takes no attendance. */
export const classSessionStatus = pgEnum('class_session_status', ['scheduled', 'cancelled']);

/** One meeting of a cohort: a class, workshop or mentoring call. */
export const classSessions = pgTable('class_sessions', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  cohortId: uuid('cohort_id').notNull(),
  title: text('title').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  /** A room, or a link to the online meeting. */
  location: text('location').notNull().default(''),
  notes: text('notes').notNull().default(''),
  status: classSessionStatus('status').notNull().default('scheduled'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({
    name: 'class_sessions_cohort_fk',
    columns: [t.organizationId, t.programId, t.cohortId],
    foreignColumns: [cohorts.organizationId, cohorts.programId, cohorts.id],
  }).onDelete('cascade'),
  unique('class_sessions_org_id_key').on(t.organizationId, t.id),
  index('class_sessions_cohort_starts_idx').on(t.cohortId, t.startsAt),
  check('class_sessions_duration', sql`${t.durationMinutes} between 5 and 720`),
]);

export const attendanceStatus = pgEnum('attendance_status', ['present', 'late', 'absent', 'excused']);

/** Whether one participant came to one session. Corrected in place; every change is in the audit log. */
export const attendance = pgTable('attendance', {
  organizationId: uuid('organization_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  enrollmentId: uuid('enrollment_id').notNull(),
  status: attendanceStatus('status').notNull(),
  recordedBy: uuid('recorded_by').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ name: 'attendance_pk', columns: [t.sessionId, t.enrollmentId] }),
  foreignKey({
    name: 'attendance_session_fk',
    columns: [t.organizationId, t.sessionId],
    foreignColumns: [classSessions.organizationId, classSessions.id],
  }).onDelete('cascade'),
  foreignKey({
    name: 'attendance_enrollment_fk',
    columns: [t.organizationId, t.enrollmentId],
    foreignColumns: [enrollments.organizationId, enrollments.id],
  }).onDelete('cascade'),
  index('attendance_enrollment_idx').on(t.enrollmentId),
]);
