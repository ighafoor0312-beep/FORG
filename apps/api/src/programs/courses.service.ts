import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, max } from 'drizzle-orm';
import { courses, withTenant, type DbHandle, type Tx } from '@foroz/db';
import type { CourseListView, CourseView, CreateCourseInput, UpdateCourseInput } from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findProgram, listCourses, type CourseSummary } from './lookup.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });
const forbidden = () => new ForbiddenException({ detail: 'Only this program\u2019s managers and administrators can change its courses.' });
const view = (c: CourseSummary): CourseView => ({ ...c });

/** A program's courses. Every staff member may read them; the program's managers change them. */
@Injectable()
export class CoursesService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  async list(t: TenantContext, programId: string): Promise<CourseListView> {
    return this.tx(t, async (tx) => {
      if (!(await findProgram(tx, t.organizationId, programId))) throw notFound();
      const canManage = abilityFor(t).can('update', programRef(programId));
      return { items: (await listCourses(tx, t.organizationId, programId, { archived: canManage })).map(view), canManage };
    });
  }

  async create(t: TenantContext, programId: string, input: CreateCourseInput): Promise<CourseView> {
    return this.tx(t, async (tx) => {
      const program = await findProgram(tx, t.organizationId, programId);
      if (!program) throw notFound();
      if (!abilityFor(t).can('update', programRef(programId))) throw forbidden();
      if (program.status === 'archived') throw new ConflictException({ detail: 'An archived program is read-only.' });
      const [{ top } = { top: null }] = await tx.select({ top: max(courses.position) }).from(courses).where(eq(courses.programId, programId));
      const [row] = await tx.insert(courses).values({
        organizationId: t.organizationId, programId, createdBy: t.userId, position: (top ?? -1) + 1, ...input,
      }).returning();
      await this.audit.record(tx, t, { action: 'course.created', targetType: 'course', targetId: row!.id, after: { programId, required: input.required } });
      return view((await listCourses(tx, t.organizationId, programId, { archived: true })).find((c) => c.id === row!.id)!);
    });
  }

  async update(t: TenantContext, id: string, input: UpdateCourseInput): Promise<CourseView> {
    return this.tx(t, async (tx) => {
      if (!UUID.test(id)) throw notFound();
      const [row] = await tx.select().from(courses).where(and(eq(courses.organizationId, t.organizationId), eq(courses.id, id))).for('update');
      if (!row) throw notFound();
      if (!abilityFor(t).can('update', programRef(row.programId))) throw forbidden();
      const { archived, ...fields } = input;
      const changes = { ...fields, ...(archived === undefined ? {} : { archivedAt: archived ? (row.archivedAt ?? new Date()) : null }) };
      await tx.update(courses).set({ ...changes, updatedAt: new Date() }).where(eq(courses.id, id));
      await this.audit.record(tx, t, {
        action: archived === true && !row.archivedAt ? 'course.archived' : 'course.updated', targetType: 'course', targetId: id,
        after: { fields: Object.keys(input) },
      });
      return view((await listCourses(tx, t.organizationId, row.programId, { archived: true })).find((c) => c.id === id)!);
    });
  }
}
