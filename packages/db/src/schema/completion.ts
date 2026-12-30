import { sql } from 'drizzle-orm';
import { boolean, date, foreignKey, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id } from './common.js';
import { enrollments } from './enrollment.js';

/**
 * A certificate of completion (owned by the completion module). Issued when a
 * program manager approves completion; never deleted, only revoked with a reason.
 * Anyone with the code can check it on the public verification page, which shows
 * the holder's name only if they chose to (architecture document, ADR-0009).
 */
export const certificates = pgTable('certificates', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  programId: uuid('program_id').notNull(),
  enrollmentId: uuid('enrollment_id').notNull(),
  /** Unguessable verification code, e.g. 7KQM-4WXR-PN2D. Unique across all organizations. */
  code: text('code').notNull().unique(),
  /** The name as it was when issued; erased if the participant later asks for their data to be deleted. */
  holderName: text('holder_name').notNull(),
  /** The program's signer when this certificate was issued; later changes don't alter it. */
  signerName: text('signer_name').notNull().default(''),
  signerTitle: text('signer_title').notNull().default(''),
  completedOn: date('completed_on').notNull(),
  /** The holder lets the public verification page show their name. Off by default. */
  showName: boolean('show_name').notNull().default(false),
  issuedBy: uuid('issued_by').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedBy: uuid('revoked_by'),
  revokeReason: text('revoke_reason').notNull().default(''),
}, (t) => [
  foreignKey({
    name: 'certificates_enrollment_fk',
    columns: [t.organizationId, t.enrollmentId],
    foreignColumns: [enrollments.organizationId, enrollments.id],
  }).onDelete('cascade'),
  unique('certificates_org_id_key').on(t.organizationId, t.id),
  // At most one valid certificate per enrollment; a revoked one can be replaced.
  uniqueIndex('certificates_one_valid_idx').on(t.enrollmentId).where(sql`${t.revokedAt} is null`),
  index('certificates_program_idx').on(t.programId),
]);
