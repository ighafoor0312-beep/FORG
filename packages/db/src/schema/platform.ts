import { sql } from 'drizzle-orm';
import {
  bigint, foreignKey, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, updatedAt } from './common.js';

// ---------- Global identity (not tenant-owned, no RLS) ----------

export const userStatus = pgEnum('user_status', ['active', 'disabled']);

export const users = pgTable('users', {
  id: id(),
  /** Always stored lower-cased and trimmed. */
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  status: userStatus('status').notNull().default('active'),
  lastSignInAt: timestamp('last_sign_in_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One-time sign-in codes. Only a hash of the code is stored. */
export const loginCodes = pgTable('login_codes', {
  id: id(),
  email: text('email').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('login_codes_email_idx').on(t.email, t.createdAt)]);

/** Server-side sessions. The cookie holds a random token; only its hash is stored. */
export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  /** When this session passed the second factor (authenticator code or recovery code). */
  secondFactorAt: timestamp('second_factor_at', { withTimezone: true }),
  /** Wrong second-factor codes on this session; too many ends it. */
  secondFactorFailures: integer('second_factor_failures').notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index('sessions_user_idx').on(t.userId)]);

/** A user's authenticator app (TOTP, RFC 6238). The secret is encrypted by the API. */
export const userTotp = pgTable('user_totp', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  secret: text('secret').notNull(),
  /** Null until the user proves the app works by entering a code. */
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  /** The last 30-second step accepted, so a code cannot be used twice. */
  lastStep: bigint('last_step', { mode: 'number' }).notNull().default(0),
  createdAt: createdAt(),
});

/** One-time codes for when the authenticator app is lost. Only hashes are kept. */
export const userRecoveryCodes = pgTable('user_recovery_codes', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [unique('user_recovery_codes_unique').on(t.userId, t.codeHash)]);

/** Platform operators. Separate from every tenant role. */
export const platformAdmins = pgTable('platform_admins', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
});

// ---------- Tenancy ----------

export const orgStatus = pgEnum('org_status', ['active', 'suspended']);

export const organizations = pgTable('organizations', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  status: orgStatus('status').notNull().default('active'),
  settings: jsonb('settings').notNull().default(sql`'{}'::jsonb`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const membershipStatus = pgEnum('membership_status', ['invited', 'active', 'suspended']);

/** A user's staff relationship with one organization. Participants are enrollments, not memberships. */
export const memberships = pgTable('memberships', {
  id: id(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: membershipStatus('status').notNull().default('active'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique('memberships_org_user_key').on(t.organizationId, t.userId),
  unique('memberships_org_id_key').on(t.organizationId, t.id),
  index('memberships_user_idx').on(t.userId),
]);

// ---------- Access ----------

export const tenantRole = pgEnum('tenant_role', [
  'org_owner', 'org_admin', 'program_manager', 'reviewer', 'instructor', 'mentor',
]);
export const scopeType = pgEnum('scope_type', ['organization', 'program', 'cohort']);

/** A role granted on a scope. Scope ids for program/cohort get foreign keys when those tables exist. */
export const roleAssignments = pgTable('role_assignments', {
  id: id(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  role: tenantRole('role').notNull(),
  scopeType: scopeType('scope_type').notNull().default('organization'),
  scopeId: uuid('scope_id'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
}, (t) => [
  // Composite FK: a role can only exist for a membership in the same organization.
  foreignKey({
    name: 'role_assignments_membership_fk',
    columns: [t.organizationId, t.userId],
    foreignColumns: [memberships.organizationId, memberships.userId],
  }).onDelete('cascade'),
  unique('role_assignments_unique').on(t.organizationId, t.userId, t.role, t.scopeType, t.scopeId).nullsNotDistinct(),
]);

// ---------- Governance ----------

/** Append-only. The app role has INSERT and SELECT only. */
export const auditLogs = pgTable('audit_logs', {
  id: id(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  before: jsonb('before'),
  after: jsonb('after'),
  reason: text('reason'),
  createdAt: createdAt(),
}, (t) => [index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt)]);

/** Side effects to run after commit (emails, PDFs). Written in the same transaction as the change. */
export const outboxEvents = pgTable('outbox_events', {
  id: id(),
  organizationId: uuid('organization_id'),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  /** Set when the worker gives up (permanent error, too many attempts, or expired). */
  failedAt: timestamp('failed_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAt: createdAt(),
}, (t) => [index('outbox_pending_idx').on(t.availableAt).where(sql`processed_at is null and failed_at is null`)]);
