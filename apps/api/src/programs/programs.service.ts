import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { acceptingApplications } from './lookup.js';
import { and, asc, desc, eq } from 'drizzle-orm';
import { programs, withTenant, type DbHandle, type Tx } from '@foroz/db';
import {
  PROGRAM_TRANSITIONS, type CreateProgramInput, type ProgramView, type PublicProgramView, type UpdateProgramInput,
} from '@foroz/contracts';
import { DB } from '../common/db.module.js';
import type { TenantContext } from '../common/request.js';
import { abilityFor, grantRole, programRef } from '../access/index.js';
import { AuditService } from '../audit/index.js';
import { findActiveOrg } from '../tenancy/index.js';

type Row = typeof programs.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => new NotFoundException({ detail: 'Not found.' });

const isOpen = (row: Row) => acceptingApplications(row);

function publicView(row: Row): PublicProgramView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    capacity: row.capacity,
    timezone: row.timezone,
    applicationsOpenAt: row.applicationsOpenAt?.toISOString() ?? null,
    applicationsCloseAt: row.applicationsCloseAt?.toISOString() ?? null,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    applicationsOpen: isOpen(row),
  };
}

/** The fields an update may change, as stored. */
function toColumns(input: Omit<UpdateProgramInput, 'status'>) {
  const out: Partial<Row> = {};
  if (input.name !== undefined) out.name = input.name;
  if (input.description !== undefined) out.description = input.description;
  if (input.capacity !== undefined) out.capacity = input.capacity;
  if (input.timezone !== undefined) out.timezone = input.timezone;
  if (input.applicationsOpenAt !== undefined) out.applicationsOpenAt = input.applicationsOpenAt ? new Date(input.applicationsOpenAt) : null;
  if (input.applicationsCloseAt !== undefined) out.applicationsCloseAt = input.applicationsCloseAt ? new Date(input.applicationsCloseAt) : null;
  if (input.startsOn !== undefined) out.startsOn = input.startsOn;
  if (input.endsOn !== undefined) out.endsOn = input.endsOn;
  if (input.minAttendancePercent !== undefined) out.minAttendancePercent = input.minAttendancePercent;
  if (input.requireCourses !== undefined) out.requireCourses = input.requireCourses;
  if (input.certificateSignerName !== undefined) out.certificateSignerName = input.certificateSignerName;
  if (input.certificateSignerTitle !== undefined) out.certificateSignerTitle = input.certificateSignerTitle;
  return out;
}

/** JSON-friendly copy of the changed fields, for the audit log. */
const snapshot = (row: Partial<Row>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => {
    const v = row[k as keyof Row];
    return [k, v instanceof Date ? v.toISOString() : v];
  }));

@Injectable()
export class ProgramsService {
  constructor(@Inject(DB) private readonly handle: DbHandle, private readonly audit: AuditService) {}

  private tx<T>(t: TenantContext, fn: (tx: Tx) => Promise<T>) {
    return withTenant(this.handle.db, { organizationId: t.organizationId, userId: t.userId }, fn);
  }

  private view(t: TenantContext, row: Row): ProgramView {
    return {
      ...publicView(row),
      status: row.status,
      minAttendancePercent: row.minAttendancePercent,
      requireCourses: row.requireCourses,
      certificateSignerName: row.certificateSignerName,
      certificateSignerTitle: row.certificateSignerTitle,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      canEdit: abilityFor(t).can('update', programRef(row.id)),
    };
  }

  private async find(tx: Tx, t: TenantContext, id: string) {
    if (!UUID.test(id)) throw notFound();
    // Explicit tenant filter as well as RLS.
    const [row] = await tx.select().from(programs).where(and(eq(programs.organizationId, t.organizationId), eq(programs.id, id)));
    if (!row) throw notFound();
    return row;
  }

  async list(t: TenantContext) {
    const rows = await this.tx(t, (tx) =>
      tx.select().from(programs).where(eq(programs.organizationId, t.organizationId)).orderBy(desc(programs.createdAt)));
    return { items: rows.map((r) => this.view(t, r)), canCreate: abilityFor(t).can('create', 'Program') };
  }

  async get(t: TenantContext, id: string) {
    return this.view(t, await this.tx(t, (tx) => this.find(tx, t, id)));
  }

  async create(t: TenantContext, input: CreateProgramInput) {
    return this.tx(t, async (tx) => {
      const [row] = await tx
        .insert(programs)
        .values({ organizationId: t.organizationId, createdBy: t.userId, ...toColumns(input), name: input.name })
        .returning();
      if (!row) throw new Error('program insert failed');

      await this.audit.record(tx, t, {
        action: 'program.created', targetType: 'program', targetId: row.id,
        after: snapshot(row, ['name', 'capacity', 'timezone', 'applicationsOpenAt', 'applicationsCloseAt', 'startsOn', 'endsOn']),
      });
      // The creator manages the program they started, unless they already manage all programs.
      const managesAll = t.roles.some((r) => r.scopeType === 'organization' && (r.role === 'org_owner' || r.role === 'org_admin'));
      if (!managesAll) {
        const granted = await grantRole(tx, t, { userId: t.userId, role: 'program_manager', scopeType: 'program', scopeId: row.id });
        if (granted) {
          await this.audit.record(tx, t, {
            action: 'member.role_granted', targetType: 'user', targetId: t.userId,
            after: { role: 'program_manager', scopeType: 'program', scopeId: row.id },
          });
          t.roles.push({ role: 'program_manager', scopeType: 'program', scopeId: row.id });
        }
      }
      return this.view(t, row);
    });
  }

  async update(t: TenantContext, id: string, input: UpdateProgramInput) {
    return this.tx(t, async (tx) => {
      const current = await this.find(tx, t, id);
      if (!abilityFor(t).can('update', programRef(id))) {
        throw new ForbiddenException({ detail: 'You can only edit programs you manage.' });
      }
      const { status, ...fields } = input;
      const changes: Partial<Row> = toColumns(fields);

      if (status && status !== current.status) {
        if (!PROGRAM_TRANSITIONS[current.status].includes(status)) {
          throw new ConflictException({ detail: `A ${current.status} program cannot be moved to ${status}.` });
        }
        changes.status = status;
      }
      if (current.status === 'archived' && Object.keys(changes).some((k) => k !== 'status')) {
        throw new ConflictException({ detail: 'An archived program is read-only. Move it back to draft first.' });
      }

      const next = { ...current, ...changes };
      if (next.applicationsOpenAt && next.applicationsCloseAt && next.applicationsCloseAt <= next.applicationsOpenAt) {
        throw new BadRequestException({ detail: 'Applications must close after they open.' });
      }
      if (next.startsOn && next.endsOn && next.endsOn < next.startsOn) {
        throw new BadRequestException({ detail: 'The program must end on or after its start date.' });
      }
      if (next.status === 'published' && (!next.applicationsOpenAt || !next.applicationsCloseAt)) {
        throw new BadRequestException({ detail: 'Set when applications open and close before publishing.' });
      }

      const keys = Object.keys(changes).filter((k) => {
        const a = current[k as keyof Row];
        const b = changes[k as keyof Row];
        return (a instanceof Date ? a.getTime() : a) !== (b instanceof Date ? b.getTime() : b);
      });
      if (keys.length === 0) return this.view(t, current);

      const [row] = await tx
        .update(programs)
        .set({ ...changes, updatedAt: new Date() })
        .where(and(eq(programs.organizationId, t.organizationId), eq(programs.id, id)))
        .returning();
      if (!row) throw notFound();
      await this.audit.record(tx, t, {
        action: changes.status && keys.includes('status') ? `program.${row.status}` : 'program.updated',
        targetType: 'program', targetId: id,
        before: snapshot(current, keys), after: snapshot(row, keys),
      });
      return this.view(t, row);
    });
  }

  // ---------- Public (no session) ----------

  private async publicTx<T>(orgSlug: string, fn: (tx: Tx, orgId: string) => Promise<T>) {
    const org = await findActiveOrg(this.handle.db, orgSlug);
    if (!org) throw notFound();
    return { org, result: await withTenant(this.handle.db, { organizationId: org.id, userId: null }, (tx) => fn(tx, org.id)) };
  }

  async listPublic(orgSlug: string) {
    const { org, result } = await this.publicTx(orgSlug, (tx, orgId) =>
      tx.select().from(programs)
        .where(and(eq(programs.organizationId, orgId), eq(programs.status, 'published')))
        .orderBy(asc(programs.applicationsCloseAt)));
    return { organization: { slug: org.slug, name: org.name }, items: result.map(publicView) };
  }

  async getPublic(orgSlug: string, id: string) {
    if (!UUID.test(id)) throw notFound();
    const { org, result } = await this.publicTx(orgSlug, async (tx, orgId) => {
      const [row] = await tx.select().from(programs)
        .where(and(eq(programs.organizationId, orgId), eq(programs.id, id), eq(programs.status, 'published')));
      return row;
    });
    if (!result) throw notFound();
    return { organization: { slug: org.slug, name: org.name }, program: publicView(result) };
  }
}
