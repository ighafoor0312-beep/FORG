import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

describe('roles inside a tenant', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Awaited<ReturnType<typeof signIn>>;
  const adminEmail = uniqueEmail('admin');
  const reviewerEmail = uniqueEmail('reviewer');

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'perm');
    owner = await signIn(ctx, t.ownerEmail);
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: adminEmail, role: 'org_admin' }).expect(201);
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: reviewerEmail, role: 'reviewer' }).expect(201);
  });
  afterAll(() => ctx.close());

  it('lets a reviewer read the staff list but not change it or read the audit log', async () => {
    const reviewer = await signIn(ctx, reviewerEmail);
    await reviewer.get(`/api/v1/o/${t.slug}/members`).expect(200);
    await reviewer.post(`/api/v1/o/${t.slug}/members`).send({ email: uniqueEmail('x'), role: 'mentor' }).expect(403);
    await reviewer.get(`/api/v1/o/${t.slug}/audit-logs`).expect(403);
  });

  it('lets an admin add staff but not grant or remove the owner role', async () => {
    const admin = await signIn(ctx, adminEmail);
    await admin.post(`/api/v1/o/${t.slug}/members`).send({ email: uniqueEmail('pm'), role: 'program_manager' }).expect(201);
    await admin.post(`/api/v1/o/${t.slug}/members`).send({ email: uniqueEmail('o'), role: 'org_owner' }).expect(403);
    await admin.delete(`/api/v1/o/${t.slug}/members/${t.ownerUserId}`).expect(403);
  });

  it('never removes the last owner', async () => {
    await owner.delete(`/api/v1/o/${t.slug}/members/${t.ownerUserId}`).expect(400);
  });

  it('audits grants and removals', async () => {
    const list = await owner.get(`/api/v1/o/${t.slug}/members`).expect(200);
    const reviewer = list.body.items.find((m: { email: string }) => m.email === reviewerEmail);
    await owner.delete(`/api/v1/o/${t.slug}/members/${reviewer.userId}`).expect(204);
    const log = await owner.get(`/api/v1/o/${t.slug}/audit-logs`).expect(200);
    const actions = log.body.items.map((e: { action: string }) => e.action);
    expect(actions).toContain('tenant.provisioned');
    expect(actions.filter((a: string) => a === 'member.role_granted').length).toBeGreaterThanOrEqual(3);
    expect(actions).toContain('member.removed');
    // A removed member loses access immediately.
    const gone = await signIn(ctx, reviewerEmail);
    await gone.get(`/api/v1/o/${t.slug}`).expect(404);
  });
});
