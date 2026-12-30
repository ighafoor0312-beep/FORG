import { Controller, Get, Inject, Req, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { memberships, organizations, users, withUser, type DbHandle } from '@foroz/db';
import { DB } from '../common/db.module.js';
import type { AppRequest } from '../common/request.js';
import { SessionGuard } from '../identity/index.js';

@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}

  @Get()
  async me(@Req() req: AppRequest) {
    const [u] = await this.handle.db
      .select({ id: users.id, email: users.email, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, req.auth!.userId));
    return u;
  }

  /** The user's organizations. RLS lets a user read their own memberships across tenants, nothing else. */
  @Get('memberships')
  async memberships(@Req() req: AppRequest) {
    const userId = req.auth!.userId;
    const rows = await withUser(this.handle.db, userId, (tx) =>
      tx
        .select({ slug: organizations.slug, name: organizations.name, status: memberships.status })
        .from(memberships)
        .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
        .where(eq(memberships.userId, userId)),
    );
    return { items: rows };
  }
}
