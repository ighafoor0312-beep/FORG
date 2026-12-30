import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDb } from '@foroz/db';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('participant portal', () => {
  let ctx: TestContext;
  let learner: Agent;
  const email = uniqueEmail('learner');
  const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

  /** A published program in a new organization, with its owner signed in. */
  async function orgWithProgram(name: string) {
    const t = await makeTenant(ctx, name);
    const owner = await signIn(ctx, t.ownerEmail);
    const org = `/api/v1/o/${t.slug}`;
    const programId = (await owner.post(`${org}/programs`).send({
      name: `${name} program`, capacity: 10, applicationsOpenAt: iso(-hour), applicationsCloseAt: iso(hour),
    }).expect(201)).body.id as string;
    await owner.patch(`${org}/programs/${programId}`).send({ status: 'published' }).expect(200);
    const mine = `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
    return { t, owner, org, programId, mine, ids: await consentIds(owner, mine) };
  }

  async function apply(p: Awaited<ReturnType<typeof orgWithProgram>>, agent: Agent, fullName: string) {
    await agent.post(`${p.mine}/submit`).send({
      formVersion: 0, fullName, phone: '', answers: {}, locale: 'en',
      consents: { application_processing: p.ids.application_processing, impact_followup: null },
    }).expect(200);
  }

  let alpha: Awaited<ReturnType<typeof orgWithProgram>>;
  let beta: Awaited<ReturnType<typeof orgWithProgram>>;

  beforeAll(async () => {
    ctx = await startTestApp();
    learner = await signIn(ctx, email);
    alpha = await orgWithProgram('alpha');
    beta = await orgWithProgram('beta');

    // Alpha: accepted, placed in a cohort, with sessions and a course.
    const cohortId = (await alpha.owner.post(`${alpha.org}/programs/${alpha.programId}/cohorts`).send({ name: 'Morning' }).expect(201)).body.id;
    await apply(alpha, learner, 'Laila Ahmadi');
    const appId = (await ctx.admin.pool.query(
      'select a.id from applications a join users u on u.id = a.applicant_user_id where u.email = $1 and a.program_id = $2', [email, alpha.programId])).rows[0].id;
    await alpha.owner.post(`${alpha.org}/applications/${appId}/decision`).send({ outcome: 'selected' }).expect(200);
    await alpha.owner.post(`${alpha.org}/programs/${alpha.programId}/offers`).send({}).expect(200);
    await learner.post(`${alpha.mine}/offer/accept`).send({ consentTextId: alpha.ids.program_participation, locale: 'en' }).expect(200);
    const enrollmentId = (await ctx.admin.pool.query('select id from enrollments where application_id = $1', [appId])).rows[0].id;
    const session = (title: string, at: number) => alpha.owner.post(`${alpha.org}/cohorts/${cohortId}/class-sessions`)
      .send({ title, startsAt: iso(at), durationMinutes: 60, location: 'https://meet.example/x' }).expect(201);
    const past = (await session('Past lesson', -3 * hour)).body.id;
    await session('Next lesson', 24 * hour);
    const cancelled = (await session('Cancelled lesson', 48 * hour)).body.id;
    await alpha.owner.patch(`${alpha.org}/class-sessions/${cancelled}`).send({ status: 'cancelled' }).expect(200);
    await alpha.owner.put(`${alpha.org}/class-sessions/${past}/attendance`).send({ records: [{ enrollmentId, status: 'late' }] }).expect(200);
    const courseId = (await alpha.owner.post(`${alpha.org}/programs/${alpha.programId}/courses`).send({ title: { en: 'Basics' } }).expect(201)).body.id;
    await learner.post(`/api/v1/public/o/${alpha.t.slug}/programs/${alpha.programId}/progress`).send({ courseId, status: 'completed' }).expect(201);

    // Beta: only applied.
    await apply(beta, learner, 'Laila Ahmadi');
  });
  afterAll(() => ctx.close());

  it('lists a person\u2019s programs in every organization, taking part first', async () => {
    const { items } = (await learner.get('/api/v1/me/programs').expect(200)).body;
    expect(items.map((i: { organization: { slug: string } }) => i.organization.slug)).toEqual([alpha.t.slug, beta.t.slug]);
    const [a, b] = items;
    expect(a).toMatchObject({
      program: { name: 'alpha program', timezone: 'Asia/Kabul' }, application: { status: 'submitted' }, offerExpiresAt: null,
      participation: {
        status: 'active', cohort: { name: 'Morning' },
        attendance: { attended: 1, taken: 1 }, courses: { requiredDone: 0, requiredTotal: 1, waiting: 1 },
      },
    });
    expect(a.participation.upcoming.map((s: { title: string; status: string }) => [s.title, s.status]))
      .toEqual([['Next lesson', 'scheduled'], ['Cancelled lesson', 'cancelled']]);
    expect(a.participation.recent).toMatchObject([{ title: 'Past lesson', attendance: 'late' }]);
    expect(b).toMatchObject({ program: { name: 'beta program' }, application: { status: 'submitted' }, participation: null });
  });

  it('shows nothing of anyone else', async () => {
    const other = await signIn(ctx, uniqueEmail('other'));
    expect((await other.get('/api/v1/me/programs').expect(200)).body).toEqual({ items: [] });
    // An organization's owner sees only their own, not their participants'.
    expect((await alpha.owner.get('/api/v1/me/programs').expect(200)).body).toEqual({ items: [] });
  });

  it('answers nothing without a signed-in user, even to the app role directly', async () => {
    const appDb = createDb(inject('apiUrl'), { max: 1 });
    expect((await appDb.pool.query('select * from my_participation()')).rows).toEqual([]);
    await appDb.close();
  });
});
