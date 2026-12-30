import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { withTenant, withUser, type DbHandle } from '@foroz/db';
import type { MyProgramItem, MyProgramsView } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import { findProgram } from '../programs/index.js';
import { participantView } from '../enrollment/index.js';
import { CompletionService } from '../completion/index.js';

interface ParticipationRow extends Record<string, unknown> {
  organization_id: string; organization_slug: string; organization_name: string; program_id: string;
  application_id: string; application_status: 'draft' | 'submitted' | 'withdrawn'; enrollment_id: string | null; offer_expires_at: Date | string | null;
}

/**
 * Everything a person applied to or takes part in, across organizations. The list
 * comes from my_participation(), which returns only the caller's own rows; details
 * of each program are read in that organization's own tenant transaction.
 */
@Injectable()
export class PortalService {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}

  async programs(userId: string): Promise<MyProgramsView> {
    const result = await withUser(this.handle.db, userId, (tx) => tx.execute<ParticipationRow>(sql`select * from my_participation()`));
    const rows = (result as unknown as { rows?: ParticipationRow[] }).rows ?? (result as unknown as ParticipationRow[]);
    const items: MyProgramItem[] = [];
    for (const r of rows) {
      const item = await withTenant(this.handle.db, { organizationId: r.organization_id, userId }, async (tx) => {
        const program = await findProgram(tx, r.organization_id, r.program_id);
        if (!program) return null;
        return {
          organization: { slug: r.organization_slug, name: r.organization_name },
          program: { id: program.id, name: program.name, timezone: program.timezone },
          application: { status: r.application_status },
          offerExpiresAt: r.offer_expires_at ? new Date(r.offer_expires_at).toISOString() : null,
          participation: r.enrollment_id ? await participantView(tx, r.organization_id, r.enrollment_id) : null,
          certificate: r.enrollment_id ? await CompletionService.forParticipant(tx, r.organization_id, r.enrollment_id) : null,
        } satisfies MyProgramItem;
      });
      if (item) items.push(item);
    }
    // Taking part first, then offers waiting for an answer, then the rest (newest first, as returned).
    const rank = (i: MyProgramItem) => (i.participation?.status === 'active' ? 0 : i.offerExpiresAt ? 1 : 2);
    return { items: items.map((i, n) => ({ i, n })).sort((a, b) => rank(a.i) - rank(b.i) || a.n - b.n).map(({ i }) => i) };
  }
}
