import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { applicationForms, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type { FormQuestion, FormView, SaveFormInput } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findProgram } from '../programs/index.js';

const notFound = () => new NotFoundException({ detail: 'Not found.' });

/** JSON with object keys sorted: jsonb does not keep key order, so raw strings differ. */
const canonical = (value: unknown): string => JSON.stringify(value, (_k, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
    : v);

@Injectable()
export class FormsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  /** The newest version of a program's form, or null if none was saved. */
  static async latest(tx: Tx, organizationId: string, programId: string) {
    const [row] = await tx
      .select()
      .from(applicationForms)
      .where(and(eq(applicationForms.organizationId, organizationId), eq(applicationForms.programId, programId)))
      .orderBy(desc(applicationForms.version))
      .limit(1);
    return row ?? null;
  }

  async get(t: TenantContext, programId: string): Promise<FormView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      const form = await FormsService.latest(tx, t.organizationId, programId);
      return {
        version: form?.version ?? 0,
        questions: (form?.questions as FormQuestion[] | undefined) ?? [],
        savedAt: form?.createdAt.toISOString() ?? null,
        canEdit: program.status !== 'archived' && abilityFor(t).can('update', programRef(programId)),
      };
    });
  }

  /** Saves a new version. Unchanged questions create no version. */
  async save(t: TenantContext, programId: string, input: SaveFormInput): Promise<FormView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      if (!abilityFor(t).can('update', programRef(programId))) {
        throw new ForbiddenException({ detail: 'You can only edit forms of programs you manage.' });
      }
      if (program.status === 'archived') throw new ConflictException({ detail: 'An archived program is read-only.' });

      const current = await FormsService.latest(tx, t.organizationId, programId);
      const currentVersion = current?.version ?? 0;
      if (input.baseVersion !== currentVersion) {
        throw new ConflictException({
          detail: 'Someone else saved this form while you were editing. Reload to see their version.',
          currentVersion,
        });
      }
      if (current && canonical(current.questions) === canonical(input.questions)) {
        return { version: current.version, questions: input.questions, savedAt: current.createdAt.toISOString(), canEdit: true };
      }

      // The unique (program_id, version) constraint also stops two saves racing past the check above.
      const [row] = await tx
        .insert(applicationForms)
        .values({ organizationId: t.organizationId, programId, version: currentVersion + 1, questions: input.questions, createdBy: t.userId })
        .returning();
      if (!row) throw new Error('form insert failed');

      const before = new Set(((current?.questions as FormQuestion[] | undefined) ?? []).map((q) => q.id));
      const after = new Set(input.questions.map((q) => q.id));
      await this.audit.record(tx, t, {
        action: 'form.version_saved',
        targetType: 'program',
        targetId: programId,
        after: {
          version: row.version,
          questions: input.questions.length,
          added: [...after].filter((id) => !before.has(id)),
          removed: [...before].filter((id) => !after.has(id)),
        },
      });
      return { version: row.version, questions: input.questions, savedAt: row.createdAt.toISOString(), canEdit: true };
    });
  }
}
