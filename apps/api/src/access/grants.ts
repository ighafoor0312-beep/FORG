import { and, asc, eq, inArray } from 'drizzle-orm';
import { roleAssignments, users, type Tx } from '@foroz/db';
import type { TenantContext } from '../common/request.js';

export interface Grant {
  userId: string;
  role: 'org_owner' | 'org_admin' | 'program_manager' | 'reviewer' | 'instructor' | 'mentor';
  scopeType: 'organization' | 'program' | 'cohort';
  scopeId: string | null;
}

/**
 * Grants a role on a scope, inside the caller's transaction. The user must already be
 * a member of the tenant (enforced by a composite foreign key). Returns false if they
 * already held it. Auditing is the caller's job, alongside the change that caused it.
 */
export async function grantRole(tx: Tx, tenant: TenantContext, grant: Grant): Promise<boolean> {
  const rows = await tx
    .insert(roleAssignments)
    .values({ organizationId: tenant.organizationId, createdBy: tenant.userId, ...grant })
    .onConflictDoNothing()
    .returning({ id: roleAssignments.id });
  return rows.length > 0;
}

export interface ScopedHolder { scopeId: string; userId: string; email: string; role: Grant['role'] }

/** Who holds which roles on the given scopes (e.g. the staff of some cohorts), by email. */
export async function scopedRoleHolders(tx: Tx, tenant: TenantContext, scopeType: Grant['scopeType'], scopeIds: string[]): Promise<ScopedHolder[]> {
  if (!scopeIds.length) return [];
  const rows = await tx
    .select({ scopeId: roleAssignments.scopeId, userId: roleAssignments.userId, email: users.email, role: roleAssignments.role })
    .from(roleAssignments)
    .innerJoin(users, eq(users.id, roleAssignments.userId))
    .where(and(
      eq(roleAssignments.organizationId, tenant.organizationId),
      eq(roleAssignments.scopeType, scopeType),
      inArray(roleAssignments.scopeId, scopeIds),
    ))
    .orderBy(asc(users.email));
  return rows.map((r) => ({ ...r, scopeId: r.scopeId! }));
}

/**
 * Makes exactly these users hold the role on one scope: grants the missing ones and
 * revokes the rest. Returns who was added and removed, for the caller to audit.
 */
export async function setScopedRole(
  tx: Tx, tenant: TenantContext, scope: { scopeType: Grant['scopeType']; scopeId: string; role: Grant['role'] }, userIds: string[],
) {
  const where = and(
    eq(roleAssignments.organizationId, tenant.organizationId),
    eq(roleAssignments.scopeType, scope.scopeType),
    eq(roleAssignments.scopeId, scope.scopeId),
    eq(roleAssignments.role, scope.role),
  );
  const current = new Set((await tx.select({ userId: roleAssignments.userId }).from(roleAssignments).where(where)).map((r) => r.userId));
  const wanted = new Set(userIds);
  const added = [...wanted].filter((u) => !current.has(u));
  const removed = [...current].filter((u) => !wanted.has(u));
  for (const userId of added) await grantRole(tx, tenant, { userId, ...scope });
  if (removed.length) await tx.delete(roleAssignments).where(and(where, inArray(roleAssignments.userId, removed)));
  return { added, removed };
}
