import { type CanActivate, type ExecutionContext, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { memberships, roleAssignments, withTenant, type DbHandle } from '@foroz/db';
import { DB } from '../common/db.module.js';
import type { AppRequest } from '../common/request.js';
import { findActiveOrg } from './org-lookup.js';

/**
 * Resolves the tenant from the :org route parameter and checks the signed-in user
 * belongs to it. Anything else answers 404, so outsiders cannot tell whether an
 * organization exists. Runs after SessionGuard. Platform admins get no implicit access.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const notFound = () => new NotFoundException({ detail: 'Not found.' });
    if (!req.auth) throw notFound();
    const org = await findActiveOrg(this.handle.db, req.params.org);
    if (!org) throw notFound();

    const userId = req.auth.userId;
    const roles = await withTenant(this.handle.db, { organizationId: org.id, userId }, async (tx) => {
      const [m] = await tx
        .select({ status: memberships.status })
        .from(memberships)
        .where(and(eq(memberships.organizationId, org.id), eq(memberships.userId, userId)));
      if (!m || m.status !== 'active') return null;
      return tx
        .select({ role: roleAssignments.role, scopeType: roleAssignments.scopeType, scopeId: roleAssignments.scopeId })
        .from(roleAssignments)
        .where(and(eq(roleAssignments.organizationId, org.id), eq(roleAssignments.userId, userId)));
    });
    if (!roles) throw notFound();

    req.tenant = { organizationId: org.id, slug: org.slug, userId, roles };
    return true;
  }
}
