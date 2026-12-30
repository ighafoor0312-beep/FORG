import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const window = {
  applicationsOpenAt: new Date(Date.now() - 86_400_000).toISOString(),
  applicationsCloseAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
};

describe('programs', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let pm: Awaited<ReturnType<typeof signIn>>;
  let otherPm: Awaited<ReturnType<typeof signIn>>;
  let reviewer: Awaited<ReturnType<typeof signIn>>;
  const base = () => `/api/v1/o/${t.slug}/programs`;

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'prog');
    owner = await signIn(ctx, t.ownerEmail);
    const emails = { pm: uniqueEmail('pm'), otherPm: uniqueEmail('pm2'), reviewer: uniqueEmail('rev') };
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: emails.pm, role: 'program_manager' }).expect(201);
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: emails.otherPm, role: 'program_manager' }).expect(201);
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: emails.reviewer, role: 'reviewer' }).expect(201);
    pm = await signIn(ctx, emails.pm);
    otherPm = await signIn(ctx, emails.otherPm);
    reviewer = await signIn(ctx, emails.reviewer);
  });
  afterAll(() => ctx.close());

  it('lets a Program Manager create a draft program, which they then manage', async () => {
    const res = await pm.post(base()).send({ name: 'English B1', capacity: 30, timezone: 'Asia/Kabul' }).expect(201);
    expect(res.body).toMatchObject({ name: 'English B1', status: 'draft', capacity: 30, canEdit: true, applicationsOpen: false });

    const list = await pm.get(base()).expect(200);
    expect(list.body.canCreate).toBe(true);
    expect(list.body.items.map((p: { name: string }) => p.name)).toContain('English B1');
  });

  it("lets other staff read a program but only its managers, admins and owners edit it", async () => {
    const { body: program } = await pm.post(base()).send({ name: 'Mathematics' }).expect(201);
    const url = `${base()}/${program.id}`;

    const asOther = await otherPm.get(url).expect(200);
    expect(asOther.body.canEdit).toBe(false);
    await otherPm.patch(url).send({ name: 'Taken over' }).expect(403);
    await reviewer.get(url).expect(200);
    await reviewer.patch(url).send({ name: 'Taken over' }).expect(403);
    await reviewer.post(base()).send({ name: 'Not allowed' }).expect(403);

    await owner.patch(url).send({ capacity: 25 }).expect(200);
    const after = await pm.patch(url).send({ description: 'Algebra and geometry' }).expect(200);
    expect(after.body).toMatchObject({ name: 'Mathematics', capacity: 25, description: 'Algebra and geometry' });
  });

  it('validates input and the order of dates', async () => {
    await pm.post(base()).send({ name: 'X' }).expect(400);
    await pm.post(base()).send({ name: 'Bad zone', timezone: 'Mars/Olympus' }).expect(400);
    await pm.post(base()).send({ name: 'Backwards', applicationsOpenAt: window.applicationsCloseAt, applicationsCloseAt: window.applicationsOpenAt }).expect(400);
    const { body } = await pm.post(base()).send({ name: 'Dates', startsOn: '2027-03-01' }).expect(201);
    await pm.patch(`${base()}/${body.id}`).send({ endsOn: '2027-02-01' }).expect(400);
    await pm.patch(`${base()}/${body.id}`).send({ organizationId: t.organizationId }).expect(400);
  });

  it('publishes only with an application window, and follows the allowed status changes', async () => {
    const { body } = await pm.post(base()).send({ name: 'Data science' }).expect(201);
    const url = `${base()}/${body.id}`;
    await pm.patch(url).send({ status: 'published' }).expect(400);

    const published = await pm.patch(url).send({ ...window, status: 'published' }).expect(200);
    expect(published.body).toMatchObject({ status: 'published', applicationsOpen: true });

    await pm.patch(url).send({ status: 'archived' }).expect(200);
    await pm.patch(url).send({ name: 'Edited while archived' }).expect(409);
    await pm.patch(url).send({ status: 'published' }).expect(409);
    await pm.patch(url).send({ status: 'draft' }).expect(200);
  });

  it('shows only published programs publicly, without staff fields', async () => {
    const { body: draft } = await pm.post(base()).send({ name: 'Secret draft' }).expect(201);
    const { body: open } = await pm.post(base()).send({ name: 'Open to all', ...window }).expect(201);
    await pm.patch(`${base()}/${open.id}`).send({ status: 'published' }).expect(200);

    const anon = request(ctx.app.getHttpServer());
    const list = await anon.get(`/api/v1/public/o/${t.slug}/programs`).expect(200);
    const names = list.body.items.map((p: { name: string }) => p.name);
    expect(names).toContain('Open to all');
    expect(names).not.toContain('Secret draft');
    expect(list.body.organization).toEqual({ slug: t.slug, name: `prog org` });

    const one = await anon.get(`/api/v1/public/o/${t.slug}/programs/${open.id}`).expect(200);
    expect(Object.keys(one.body.program).sort()).toEqual(
      ['applicationsCloseAt', 'applicationsOpen', 'applicationsOpenAt', 'capacity', 'description', 'endsOn', 'id', 'name', 'startsOn', 'timezone'],
    );
    await anon.get(`/api/v1/public/o/${t.slug}/programs/${draft.id}`).expect(404);
    await anon.get(`/api/v1/public/o/${t.slug}/programs/not-a-uuid`).expect(404);
    await anon.get('/api/v1/public/o/no-such-org/programs').expect(404);
  });

  it('audits creation, the creator grant and changes', async () => {
    const { body } = await pm.post(base()).send({ name: 'Audited' }).expect(201);
    await pm.patch(`${base()}/${body.id}`).send({ capacity: 12 }).expect(200);
    const log = await owner.get(`/api/v1/o/${t.slug}/audit-logs`).expect(200);
    const forProgram = log.body.items.filter((e: { targetId: string }) => e.targetId === body.id);
    expect(forProgram.map((e: { action: string }) => e.action).sort()).toEqual(['program.created', 'program.updated']);
    const update = forProgram.find((e: { action: string }) => e.action === 'program.updated');
    expect(update).toMatchObject({ before: { capacity: null }, after: { capacity: 12 } });
    const grant = log.body.items.find((e: { action: string; after: { scopeId?: string } }) =>
      e.action === 'member.role_granted' && e.after?.scopeId === body.id);
    expect(grant.after).toEqual({ role: 'program_manager', scopeType: 'program', scopeId: body.id });
  });
});
