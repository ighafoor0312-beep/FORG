import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTenant, signIn, startTestApp, uniqueEmail, type TestContext, consentIds } from './helpers.js';

const level = {
  id: 'level', type: 'single_choice', required: true, label: { en: 'Level' },
  options: [{ id: 'a', label: { en: 'A' } }, { id: 'b', label: { en: 'B' } }],
};
const criteria = [
  { id: 'motivation', name: 'Motivation', maxScore: 5 },
  { id: 'fit', name: 'Fit for the program', maxScore: 3 },
];
const hour = 3600_000;

type Agent = Awaited<ReturnType<typeof signIn>>;

describe('reviewing applications', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let r1: Agent;
  let r2: Agent;
  let r3: Agent;
  const ids: Record<string, string> = {};
  let programId: string;
  let appId: string;
  let draftAppId: string;
  const org = () => `/api/v1/o/${t.slug}`;
  const settingsUrl = () => `${org()}/programs/${programId}/review-settings`;
  const app = (id = appId) => `${org()}/applications/${id}`;

  async function addReviewer(label: string) {
    const email = uniqueEmail(label);
    await owner.post(`${org()}/members`).send({ email, role: 'reviewer' }).expect(201);
    const agent = await signIn(ctx, email);
    const me = await agent.get('/api/v1/me').expect(200);
    ids[label] = me.body.user?.id ?? me.body.id;
    return agent;
  }

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'review');
    owner = await signIn(ctx, t.ownerEmail);
    r1 = await addReviewer('r1');
    r2 = await addReviewer('r2');
    r3 = await addReviewer('r3');

    const now = Date.now();
    programId = (await owner.post(`${org()}/programs`).send({
      name: 'English',
      applicationsOpenAt: new Date(now - hour).toISOString(),
      applicationsCloseAt: new Date(now + hour).toISOString(),
    }).expect(201)).body.id;
    await owner.put(`${org()}/programs/${programId}/form`).send({ baseVersion: 0, questions: [level] }).expect(200);
    await owner.patch(`${org()}/programs/${programId}`).send({ status: 'published' }).expect(200);

    const mine = `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
    const applicant = await signIn(ctx, uniqueEmail('applicant'));
    const ids = await consentIds(applicant, mine);
    await applicant.post(`${mine}/submit`).send({
      formVersion: 1, fullName: 'Sara Ahmadi', phone: '+93 70 000 0000', answers: { level: 'a' },
      consents: { application_processing: ids.application_processing, impact_followup: null },
    }).expect(200);
    appId = (await owner.get(`${org()}/programs/${programId}/applications`).expect(200)).body.items[0].id;
    const drafter = await signIn(ctx, uniqueEmail('drafter'));
    await drafter.put(mine).send({ formVersion: 1, fullName: 'Draft', phone: '', answers: {} }).expect(200);
    const { rows } = await ctx.admin.pool.query("select id from applications where status = 'draft' and program_id = $1", [programId]);
    draftAppId = rows[0].id;
  });
  afterAll(() => ctx.close());

  it('starts blind with no criteria; only managers change settings', async () => {
    expect((await owner.get(settingsUrl()).expect(200)).body).toEqual({ criteria: [], blind: true, locked: false, canEdit: true });
    expect((await r1.get(settingsUrl()).expect(200)).body.canEdit).toBe(false);
    await r1.put(settingsUrl()).send({ criteria, blind: true }).expect(403);
    await owner.put(settingsUrl()).send({ criteria: [criteria[0], criteria[0]], blind: true }).expect(400);
    await owner.put(settingsUrl()).send({ criteria: [{ ...criteria[0], maxScore: 11 }], blind: true }).expect(400);
    await owner.put(settingsUrl()).send({ criteria, blind: true }).expect(200);
  });

  it('lets only managers assign, and only to active staff who are not the applicant', async () => {
    await r1.post(`${app()}/assign-reviewers`).send({ reviewerIds: [ids.r1] }).expect(404);
    await owner.post(`${app()}/assign-reviewers`).send({ reviewerIds: ['00000000-0000-4000-8000-000000000000'] }).expect(400);
    await owner.post(`${app()}/assign-reviewers`).send({ reviewerIds: [ids.r1, ids.r2] }).expect(200);

    const { rows } = await ctx.admin.pool.query(
      "select payload from outbox_events where type = 'email.review_assigned' and payload->>'applicationId' = $1", [appId]);
    expect(rows).toHaveLength(2);
    expect(rows[0].payload.label).toMatch(/^A-[0-9A-F]{8}$/);
  });

  it('shows assigned reviewers the answers but not who applied, and others nothing', async () => {
    const res = await r1.get(app()).expect(200);
    expect(res.body).toMatchObject({ applicant: null, answers: { level: 'a' }, criteria, me: { canManage: false, assigned: true, review: null } });
    expect(res.body.questions.map((q: { id: string }) => q.id)).toEqual(['level']);
    expect(res.body.assignable).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Sara');

    await r3.get(app()).expect(404);
    await owner.get(app(draftAppId)).expect(404);
    await owner.get(app('nope')).expect(404);

    const asOwner = await owner.get(app()).expect(200);
    expect(asOwner.body.applicant).toMatchObject({ fullName: 'Sara Ahmadi', phone: '+93 70 000 0000' });
    expect(asOwner.body.reviewers.map((r: { userId: string }) => r.userId).sort()).toEqual([ids.r1, ids.r2].sort());
  });

  it('checks scores against the rubric', async () => {
    const post = (body: object) => r1.post(`${app()}/reviews`).send(body);
    expect((await post({ scores: { motivation: 4 }, recommendation: 'yes' }).expect(400)).body.scores).toEqual({ fit: 'required' });
    expect((await post({ scores: { motivation: 6, fit: 1 }, recommendation: 'yes' }).expect(400)).body.scores).toEqual({ motivation: 'too_high' });
    expect((await post({ scores: { motivation: 1, fit: 1, extra: 1 }, recommendation: 'yes' }).expect(400)).body.scores).toEqual({ extra: 'unknown' });
    await post({ scores: { motivation: 1, fit: 1 }, recommendation: 'perhaps' }).expect(400);
    await r3.post(`${app()}/reviews`).send({ scores: { motivation: 1, fit: 1 }, recommendation: 'no' }).expect(404);
  });

  it("hides other reviewers' scores until you have submitted your own", async () => {
    const first = await r1.post(`${app()}/reviews`).send({ scores: { motivation: 4, fit: 2 }, recommendation: 'yes', comment: 'Strong' }).expect(200);
    expect(first.body).toMatchObject({ total: 6, maxTotal: 8 });

    expect((await r2.get(app()).expect(200)).body.reviews).toEqual([]);
    await r2.post(`${app()}/reviews`).send({ scores: { motivation: 2, fit: 2 }, recommendation: 'maybe' }).expect(200);
    const after = await r2.get(app()).expect(200);
    expect(after.body.me.review).toMatchObject({ total: 4 });
    expect(after.body.reviews).toHaveLength(1);
    expect(after.body.reviews[0]).toMatchObject({ total: 6, comment: 'Strong' });

    // Revising replaces the reviewer's own review.
    await r1.post(`${app()}/reviews`).send({ scores: { motivation: 5, fit: 3 }, recommendation: 'yes', comment: 'Very strong' }).expect(200);
    expect((await owner.get(app()).expect(200)).body.reviews.map((r: { total: number }) => r.total).sort()).toEqual([4, 8]);
  });

  it('locks the criteria once reviews exist, but blind review can still be switched', async () => {
    const res = await owner.put(settingsUrl()).send({ criteria: [criteria[0]], blind: true }).expect(409);
    expect(res.body.code).toBe('locked');
    await owner.put(settingsUrl()).send({ criteria, blind: false }).expect(200);
    expect((await r1.get(app()).expect(200)).body.applicant).toMatchObject({ fullName: 'Sara Ahmadi' });
    await owner.put(settingsUrl()).send({ criteria, blind: true }).expect(200);
  });

  it('gives managers review totals in the list, and reviewers their queue', async () => {
    const list = await owner.get(`${org()}/programs/${programId}/applications`).expect(200);
    expect(list.body.items[0]).toMatchObject({ id: appId, reviewsAssigned: 2, reviewsDone: 2, averageTotal: 6 });
    expect(list.body.items[0].label).toMatch(/^A-/);

    const queue = await r1.get(`${org()}/my-reviews`).expect(200);
    expect(queue.body.items).toEqual([expect.objectContaining({ applicationId: appId, applicantName: null, reviewed: true })]);
    expect((await r3.get(`${org()}/my-reviews`).expect(200)).body.items).toEqual([]);
  });

  it('removes access when a reviewer is unassigned, keeping their review', async () => {
    await owner.post(`${app()}/assign-reviewers`).send({ reviewerIds: [ids.r1] }).expect(200);
    await r2.get(app()).expect(404);
    expect((await owner.get(app()).expect(200)).body.reviews).toHaveLength(2);
  });

  it('logs who opened an application, and other tenants cannot reach it', async () => {
    const log = await owner.get(`${org()}/audit-logs`).expect(200);
    const views = log.body.items.filter((e: { action: string; targetId: string }) => e.action === 'application.viewed' && e.targetId === appId);
    expect(views.length).toBeGreaterThan(3);
    expect(views.some((e: { after: { identityShown: boolean } }) => e.after.identityShown === false)).toBe(true);

    const other = await makeTenant(ctx, 'review-b');
    const otherOwner = await signIn(ctx, other.ownerEmail);
    await otherOwner.get(`/api/v1/o/${other.slug}/applications/${appId}`).expect(404);
    await otherOwner.post(`/api/v1/o/${other.slug}/applications/${appId}/reviews`).send({ scores: {}, recommendation: 'no' }).expect(404);
    await otherOwner.get(`/api/v1/o/${other.slug}/programs/${programId}/review-settings`).expect(404);
  });
});
