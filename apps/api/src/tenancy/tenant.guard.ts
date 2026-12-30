import { type CanActivate, type ExecutionContext, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { memberships, roleAssignments, userTotp, withTenant, type DbHandle } from '@foroz/db';
import { CONFIG, type AppConfig } from '../config.js';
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
  constructor(@Inject(DB) private readonly handle: DbHandle, @Inject(CONFIG) private readonly config: AppConfig) {}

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

    // Two-factor sign-in (ADR-005): roles that see many people's personal data need a
    // session that passed it. Answered after membership, so outsiders still get 404.
    const needs = this.config.SECOND_FACTOR_ROLES as string[];
    if (!req.auth.secondFactorAt && roles.some((r) => needs.includes(r.role))) {
      const [totp] = await this.handle.db.select({ confirmedAt: userTotp.confirmedAt }).from(userTotp).where(eq(userTotp.userId, userId));
      throw totp?.confirmedAt
        ? new ForbiddenException({ code: 'second_factor_required', detail: 'Enter a code from your authenticator app.' })
        : new ForbiddenException({ code: 'second_factor_setup_required', detail: 'Set up two-factor sign-in to continue.' });
    }

    req.tenant = { organizationId: org.id, slug: org.slug, userId, roles };
    return true;
  }
}
