import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDb } from '@foroz/db';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('courses and progress', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  const course: Record<string, string> = {};
  const progress = () => `/api/v1/public/o/${t.slug}/programs/${programId}/progress`;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const cohort: Record<string, string> = {};
  const staff = {} as Record<'instructor' | 'mentor' | 'other', { agent: Agent; id: string }>;
  const people: Record<string, string> = {}; // name -> enrollment id
  const org = () => `/api/v1/o/${t.slug}`;
  const mine = () => `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
  const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

  async function staffMember(role: string) {
    const email = uniqueEmail(role);
    await owner.post(`${org()}/members`).send({ email, role }).expect(201);
    const agent = await signIn(ctx, email);
    const me = (await agent.get('/api/v1/me').expect(200)).body;
    return { agent, id: (me.user?.id ?? me.id) as string };
  }

  const learner: Record<string, Agent> = {};
  async function enroll(name: string) {
    const email = uniqueEmail(name.toLowerCase());
    const agent = await signIn(ctx, email);
    await agent.post(`${mine()}/submit`).send({
      formVersion: 0, fullName: name, phone: '', answers: {}, locale: 'en',
      consents: { application_processing: ids.application_processing, impact_followup: null },
    }).expect(200);
    const appId = (await ctx.admin.pool.query(
      'select a.id from applications a join users u on u.id = a.applicant_user_id where u.email = $1', [email])).rows[0].id;
    await owner.post(`${org()}/applications/${appId}/decision`).send({ outcome: 'selected' }).expect(200);
    await owner.post(`${org()}/programs/${programId}/offers`).send({}).expect(200);
    await agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.program_participation, locale: 'en' }).expect(200);
    people[name] = (await ctx.admin.pool.query('select id from enrollments where application_id = $1', [appId])).rows[0].id;
    return agent;
  }

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'progress');
    owner = await signIn(ctx, t.ownerEmail);
    programId = (await owner.post(`${org()}/programs`).send({
      name: 'English', capacity: 10, applicationsOpenAt: iso(-hour), applicationsCloseAt: iso(hour),
    }).expect(201)).body.id;
    await owner.patch(`${org()}/programs/${programId}`).send({ status: 'published' }).expect(200);
    ids = await consentIds(owner, mine());
    cohort.A = (await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'A', capacity: 2 }).expect(201)).body.id;
    cohort.B = (await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'B', capacity: 2 }).expect(201)).body.id;
    for (const name of ['Ali', 'Bahar', 'Zarina']) learner[name] = await enroll(name); // Ali → A, Bahar → B, Zarina → A
    staff.instructor = await staffMember('instructor');
    staff.mentor = await staffMember('mentor');
    staff.other = await staffMember('instructor');
    await owner.put(`${org()}/cohorts/${cohort.A}/staff`).send({ instructorIds: [staff.instructor.id], mentorIds: [staff.mentor.id] }).expect(200);
    await owner.put(`${org()}/cohorts/${cohort.B}/staff`).send({ instructorIds: [staff.other.id], mentorIds: [] }).expect(200);
  });
  afterAll(() => ctx.close());

  it('lets the program\u2019s managers add courses and every staff member read them', async () => {
    course.grammar = (await owner.post(`${org()}/programs/${programId}/courses`).send({
      title: { en: 'Grammar basics', 'fa-AF': 'دستور زبان' }, url: 'https://learn.example/grammar', dueOn: '2027-03-01',
    }).expect(201)).body.id;
    course.extra = (await owner.post(`${org()}/programs/${programId}/courses`).send({ title: { en: 'Extra reading' }, required: false }).expect(201)).body.id;
    await owner.post(`${org()}/programs/${programId}/courses`).send({ title: {} }).expect(400);
    await owner.post(`${org()}/programs/${programId}/courses`).send({ title: { en: 'x' }, url: 'javascript:alert(1)' }).expect(400);
    await staff.instructor.agent.post(`${org()}/programs/${programId}/courses`).send({ title: { en: 'Mine' } }).expect(403);

    const list = (await staff.instructor.agent.get(`${org()}/programs/${programId}/courses`).expect(200)).body;
    expect(list.canManage).toBe(false);
    expect(list.items.map((c: { title: { en: string } }) => c.title.en)).toEqual(['Grammar basics', 'Extra reading']);
    expect(list.items[0]).toMatchObject({ required: true, dueOn: '2027-03-01', archived: false });
  });

  it('counts staff entries at once, for the cohort\u2019s staff and the program\u2019s managers', async () => {
    const view = (await staff.mentor.agent.post(`${org()}/enrollments/${people.Ali}/progress`)
      .send({ courseId: course.grammar, status: 'in_progress', percent: 40 }).expect(201)).body;
    expect(view.progress.find((p: { courseId: string }) => p.courseId === course.grammar))
      .toMatchObject({ current: { status: 'in_progress', percent: 40 }, pending: null });
    // Bahar is in cohort B: cohort A's staff cannot see her, B's instructor cannot write to A.
    await staff.instructor.agent.get(`${org()}/enrollments/${people.Bahar}/progress`).expect(404);
    await staff.other.agent.post(`${org()}/enrollments/${people.Ali}/progress`).send({ courseId: course.grammar, status: 'completed' }).expect(404);
    await owner.post(`${org()}/enrollments/${people.Bahar}/progress`).send({ courseId: course.extra, status: 'completed' }).expect(201);
    // A course of another program, or nothing of the sort.
    await owner.post(`${org()}/enrollments/${people.Ali}/progress`).send({ courseId: people.Ali, status: 'completed' }).expect(409);

    const grid = (await staff.instructor.agent.get(`${org()}/cohorts/${cohort.A}/progress`).expect(200)).body;
    expect(grid.rows.map((r: { fullName: string }) => r.fullName)).toEqual(['Ali', 'Zarina']);
    expect(grid.canRecord).toBe(true);
    await staff.other.agent.get(`${org()}/cohorts/${cohort.A}/progress`).expect(404);
  });

  it('counts a participant\u2019s own update only once staff verify it', async () => {
    await learner.Zarina!.post(progress()).send({ courseId: course.grammar, status: 'not_started' }).expect(400);
    const mineNow = (await learner.Zarina!.post(progress()).send({
      courseId: course.grammar, status: 'completed', percent: 100, evidenceUrl: 'https://learn.example/cert/123', note: 'Finished it',
    }).expect(201)).body;
    const g = mineNow.find((c: { courseId: string }) => c.courseId === course.grammar);
    expect(g).toMatchObject({ current: null, pending: { status: 'completed', verification: 'pending' }, title: { en: 'Grammar basics' } });
    await learner.Zarina!.post(progress()).send({ courseId: course.grammar, status: 'completed' }).expect(409);

    const grid = (await staff.mentor.agent.get(`${org()}/cohorts/${cohort.A}/progress`).expect(200)).body;
    expect(grid.pendingCount).toBe(1);
    const recordId = grid.rows.find((r: { fullName: string }) => r.fullName === 'Zarina').progress
      .find((p: { courseId: string }) => p.courseId === course.grammar).pending.id;
    await staff.other.agent.post(`${org()}/progress/${recordId}/review`).send({ decision: 'verified' }).expect(404);
    await staff.mentor.agent.post(`${org()}/progress/${recordId}/review`).send({ decision: 'rejected' }).expect(400);
    const after = (await staff.mentor.agent.post(`${org()}/progress/${recordId}/review`).send({ decision: 'verified' }).expect(200)).body;
    expect(after.progress.find((p: { courseId: string }) => p.courseId === course.grammar))
      .toMatchObject({ current: { status: 'completed', percent: 100 }, pending: null });
    await staff.mentor.agent.post(`${org()}/progress/${recordId}/review`).send({ decision: 'rejected', note: 'x' }).expect(409);

    // The participant sees it on their application page, and a rejection with its reason.
    await learner.Zarina!.post(progress()).send({ courseId: course.extra, status: 'in_progress' }).expect(201);
    const pendingId = (await ctx.admin.pool.query(
      "select id from progress_records where enrollment_id = $1 and verification = 'pending'", [people.Zarina])).rows[0].id;
    await owner.post(`${org()}/progress/${pendingId}/review`).send({ decision: 'rejected', note: 'Please add the link to your page' }).expect(200);
    const app = (await learner.Zarina!.get(mine()).expect(200)).body;
    const courses = app.enrollment.courses as { courseId: string; current: unknown; lastSubmission: { verification: string; reviewNote: string } }[];
    expect(courses.find((c) => c.courseId === course.grammar)!.current).toMatchObject({ status: 'completed' });
    expect(courses.find((c) => c.courseId === course.extra)!.lastSubmission)
      .toMatchObject({ verification: 'rejected', reviewNote: 'Please add the link to your page' });
  });

  it('keeps progress history append-only and lets nobody else submit', async () => {
    const appDb = createDb(inject('apiUrl'), { max: 1 });
    await expect(appDb.pool.query('update progress_records set status = $1', ['completed'])).rejects.toThrow(/permission denied/);
    await expect(appDb.pool.query('delete from progress_records')).rejects.toThrow(/permission denied/);
    await appDb.close();
    const stranger = await signIn(ctx, uniqueEmail('stranger'));
    await stranger.post(progress()).send({ courseId: course.grammar, status: 'completed' }).expect(404);
  });

  it('hides archived courses from participants but keeps their history for staff', async () => {
    await owner.patch(`${org()}/courses/${course.extra}`).send({ archived: true }).expect(200);
    const app = (await learner.Zarina!.get(mine()).expect(200)).body;
    expect(app.enrollment.courses.map((c: { courseId: string }) => c.courseId)).toEqual([course.grammar]);
    await learner.Zarina!.post(progress()).send({ courseId: course.extra, status: 'completed' }).expect(409);
    const staffView = (await owner.get(`${org()}/enrollments/${people.Zarina}/progress`).expect(200)).body;
    expect(staffView.courses.find((c: { id: string }) => c.id === course.extra)).toMatchObject({ archived: true });
    expect(staffView.history.map((h: { verification: string }) => h.verification).sort()).toEqual(["rejected", "verified"]);
  });
});
