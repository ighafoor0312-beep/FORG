import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, lt } from 'drizzle-orm';
import {
  auditLogs, memberships, organizations, roleAssignments, users, withTenant, type DbHandle,
} from '@foroz/db';
import type { AddMemberInput } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor } from '../access/index.js';
import { AuditService } from '../audit/index.js';

@Injectable()
export class OrgsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: Parameters<typeof withTenant<T>>[2]) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  async details(t: TenantContext) {
    const [org] = await this.handle.db
      .select({ id: organizations.id, slug: organizations.slug, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, t.organizationId));
    return { ...org, myRoles: t.roles };
  }

  async listMembers(t: TenantContext) {
    return this.tx(t, async (tx) => {
      // Explicit organization filter as well as RLS: RLS also shows the caller's own rows in other tenants.
      const people = await tx
        .select({ userId: users.id, email: users.email, displayName: users.displayName, status: memberships.status })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.organizationId, t.organizationId))
        .orderBy(users.email);
      const grants = await tx
        .select({ userId: roleAssignments.userId, role: roleAssignments.role, scopeType: roleAssignments.scopeType, scopeId: roleAssignments.scopeId })
        .from(roleAssignments)
        .where(eq(roleAssignments.organizationId, t.organizationId));
      return {
        items: people.map((p) => ({
          ...p,
          roles: grants.filter((g) => g.userId === p.userId).map(({ userId: _u, ...g }) => g),
        })),
      };
    });
  }

  async addMember(t: TenantContext, input: AddMemberInput) {
    if (input.role === 'org_owner' && !abilityFor(t).can('manage', 'OwnerRole')) {
      throw new ForbiddenException({ detail: 'Only an owner can grant the owner role.' });
    }
    return this.tx(t, async (tx) => {
      await tx.insert(users).values({ email: input.email }).onConflictDoNothing({ target: users.email });
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, input.email));
      if (!user) throw new Error('user upsert failed');

      await tx
        .insert(memberships)
        .values({ organizationId: t.organizationId, userId: user.id, createdBy: t.userId })
        .onConflictDoNothing({ target: [memberships.organizationId, memberships.userId] });
      const inserted = await tx
        .insert(roleAssignments)
        .values({ organizationId: t.organizationId, userId: user.id, role: input.role, scopeType: 'organization', createdBy: t.userId })
        .onConflictDoNothing()
        .returning({ id: roleAssignments.id });

      if (inserted.length > 0) {
        await this.audit.record(tx, t, {
          action: 'member.role_granted',
          targetType: 'user',
          targetId: user.id,
          after: { email: input.email, role: input.role, scopeType: 'organization' },
        });
      }
      return { userId: user.id, role: input.role, created: inserted.length > 0 };
    });
  }

  async removeMember(t: TenantContext, userId: string) {
    return this.tx(t, async (tx) => {
      const grants = await tx
        .select({ role: roleAssignments.role })
        .from(roleAssignments)
        .where(and(eq(roleAssignments.organizationId, t.organizationId), eq(roleAssignments.userId, userId)));
      const [m] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.userId, userId)));
      if (!m) throw new NotFoundException({ detail: 'Not found.' });

      const isOwner = grants.some((g) => g.role === 'org_owner');
      if (isOwner) {
        if (!abilityFor(t).can('manage', 'OwnerRole')) {
          throw new ForbiddenException({ detail: 'Only an owner can remove an owner.' });
        }
        const owners = await tx
          .select({ userId: roleAssignments.userId })
          .from(roleAssignments)
          .where(and(eq(roleAssignments.organizationId, t.organizationId), eq(roleAssignments.role, 'org_owner')));
        if (owners.length <= 1) throw new BadRequestException({ detail: 'An organization must keep at least one owner.' });
      }

      await tx.delete(memberships).where(eq(memberships.id, m.id)); // role_assignments cascade
      await this.audit.record(tx, t, {
        action: 'member.removed',
        targetType: 'user',
        targetId: userId,
        before: { roles: grants.map((g) => g.role) },
      });
    });
  }

  async auditLog(t: TenantContext, before?: Date) {
    return this.tx(t, async (tx) => {
      const rows = await tx
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.organizationId, t.organizationId), before ? lt(auditLogs.createdAt, before) : undefined))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50);
      return { items: rows, nextBefore: rows.length === 50 ? rows.at(-1)?.createdAt.toISOString() : null };
    });
  }
}
