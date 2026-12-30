import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { makeTenant, startTestApp, type TestContext } from './helpers.js';

/** The second layer: even a query that forgets its tenant filter cannot cross tenants. */
describe('row-level security (API database role)', () => {
  let ctx: TestContext;
  let client: pg.Client;
  let a: Awaited<ReturnType<typeof makeTenant>>;
  let b: Awaited<ReturnType<typeof makeTenant>>;

  beforeAll(async () => {
    ctx = await startTestApp();
    a = await makeTenant(ctx, 'rls-a');
    b = await makeTenant(ctx, 'rls-b');
    client = new pg.Client({ connectionString: inject('apiUrl') });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await ctx.close();
  });

  const inTenant = async <T>(orgId: string, userId: string, fn: () => Promise<T>) => {
    await client.query('begin');
    await client.query("select set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)", [orgId, userId]);
    try {
      return await fn();
    } finally {
      await client.query('rollback');
    }
  };

  it('protects every table that has an organization_id with RLS and a policy', async () => {
    // outbox_events is the exception: the API role may only insert, and only the worker reads it.
    const { rows } = await client.query(`
      select c.relname as table, c.relrowsecurity as rls,
             exists (select 1 from pg_policy p where p.polrelid = c.oid) as has_policy
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
      where c.relkind = 'r' and c.relname <> 'outbox_events'
      order by 1`);
    expect(rows.map((r) => r.table)).toContain('programs');
    const unprotected = rows.filter((r) => !r.rls || !r.has_policy).map((r) => r.table);
    expect(unprotected).toEqual([]);
  });

  it('shows nothing when no tenant is set', async () => {
    expect((await client.query('select * from memberships')).rowCount).toBe(0);
    expect((await client.query('select * from audit_logs')).rowCount).toBe(0);
  });

  it("hides another tenant's rows even without a WHERE clause", async () => {
    await inTenant(a.organizationId, a.ownerUserId, async () => {
      const orgs = (await client.query('select distinct organization_id from audit_logs')).rows.map((r) => r.organization_id);
      expect(orgs).toEqual([a.organizationId]);
      const m = (await client.query('select organization_id from memberships where organization_id = $1', [b.organizationId])).rowCount;
      expect(m).toBe(0);
    });
  });

  it("rejects writes into another tenant", async () => {
    await inTenant(a.organizationId, a.ownerUserId, async () => {
      await expect(
        client.query("insert into audit_logs (organization_id, action) values ($1, 'forged')", [b.organizationId]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('keeps the audit log append-only', async () => {
    await inTenant(a.organizationId, a.ownerUserId, async () => {
      await expect(client.query("update audit_logs set action = 'x'")).rejects.toThrow(/permission denied/);
    });
    await inTenant(a.organizationId, a.ownerUserId, async () => {
      await expect(client.query('delete from audit_logs')).rejects.toThrow(/permission denied/);
    });
  });

  it('cannot create organizations or bypass RLS', async () => {
    await expect(client.query("insert into organizations (slug, name) values ('x', 'x')")).rejects.toThrow(/permission denied/);
    const r = await client.query('select rolbypassrls from pg_roles where rolname = current_user');
    expect(r.rows[0].rolbypassrls).toBe(false);
  });
});
