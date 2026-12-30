import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('cohorts and enrollment', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  let otherProgramId: string;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const cohort: Record<string, string> = {};
  const org = () => `/api/v1/o/${t.slug}`;
  const mine = () => `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
  const roster = async (agent = owner) => (await agent.get(`${org()}/programs/${programId}/enrollments`).expect(200)).body;

  async function program(name: string, capacity: number) {
    const now = Date.now();
    const id = (await owner.post(`${org()}/programs`).send({
      name, capacity, applicationsOpenAt: new Date(now - hour).toISOString(), applicationsCloseAt: new Date(now + hour).toISOString(),
    }).expect(201)).body.id as string;
    await owner.patch(`${org()}/programs/${id}`).send({ status: 'published' }).expect(200);
    return id;
  }

  /** An applicant who has submitted, been offered a place and accepted it. */
  async function participant(name: string, { accept = true } = {}) {
    const email = uniqueEmail(name.toLowerCase());
    const agent = await signIn(ctx, email);
    await agent.post(`${mine()}/submit`).send({
      formVersion: 0, fullName: `Person ${name}`, phone: '', answers: {}, locale: 'fa-AF',
      consents: { application_processing: ids.application_processing, impact_followup: null },
    }).expect(200);
    const id = (await ctx.admin.pool.query(
      'select a.id from applications a join users u on u.id = a.applicant_user_id where u.email = $1 and a.program_id = $2', [email, programId])).rows[0].id;
    await owner.post(`${org()}/applications/${id}/decision`).send({ outcome: 'selected' }).expect(200);
    await owner.post(`${org()}/programs/${programId}/offers`).send({}).expect(200);
    const view = accept
      ? (await agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.program_participation, locale: 'fa-AF' }).expect(200)).body
      : null;
    return { agent, email, applicationId: id as string, view };
  }

  async function staffMember(role: string) {
    const email = uniqueEmail(role);
    await owner.post(`${org()}/members`).send({ email, role }).expect(201);
    const agent = await signIn(ctx, email);
    const me = (await agent.get('/api/v1/me').expect(200)).body;
    return { agent, email, id: (me.user?.id ?? me.id) as string };
  }

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'enroll');
    owner = await signIn(ctx, t.ownerEmail);
    programId = await program('English', 10);
    otherProgramId = await program('Mathematics', 10);
    ids = await consentIds(owner, mine());
  });
  afterAll(() => ctx.close());

  it('lets managers add cohorts, with unique names per program', async () => {
    const list = (await owner.get(`${org()}/programs/${programId}/cohorts`).expect(200)).body;
    expect(list).toEqual({ items: [], canManage: true });

    for (const [name, capacity] of [['Morning', 2], ['Evening', 1]] as const) {
      const c = (await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name, capacity, startsOn: '2027-02-01' }).expect(201)).body;
      expect(c).toMatchObject({ name, capacity, startsOn: '2027-02-01', endsOn: null, staff: [] });
      cohort[name] = c.id;
    }
    expect((await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'Morning' }).expect(409)).body.code).toBe('duplicate_name');
    await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'Bad', startsOn: '2027-02-01', endsOn: '2027-01-01' }).expect(400);
    cohort.Other = (await owner.post(`${org()}/programs/${otherProgramId}/cohorts`).send({ name: 'Morning' }).expect(201)).body.id;

    const renamed = (await owner.patch(`${org()}/cohorts/${cohort.Evening}`).send({ endsOn: '2027-06-30' }).expect(200)).body;
    expect(renamed.endsOn).toBe('2027-06-30');
    const log = (await ctx.admin.pool.query("select action from audit_logs where organization_id = $1 and action like 'cohort.%'", [t.organizationId])).rows;
    expect(log.map((r) => r.action).sort()).toEqual(['cohort.created', 'cohort.created', 'cohort.created', 'cohort.updated']);
  });

  it('refuses cohort changes from staff who do not manage the program', async () => {
    const reviewer = await staffMember('reviewer');
    expect((await reviewer.agent.get(`${org()}/programs/${programId}/cohorts`).expect(200)).body).toEqual({ items: [], canManage: false });
    await reviewer.agent.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'Mine' }).expect(403);
    await reviewer.agent.patch(`${org()}/cohorts/${cohort.Morning}`).send({ name: 'Mine' }).expect(404);
    await reviewer.agent.get(`${org()}/programs/${programId}/enrollments`).expect(404);

    // A Program Manager manages the programs they started, not the others.
    const pm = await staffMember('program_manager');
    const own = (await pm.agent.post(`${org()}/programs`).send({ name: 'Own program' }).expect(201)).body.id;
    await pm.agent.post(`${org()}/programs/${own}/cohorts`).send({ name: 'A' }).expect(201);
    await pm.agent.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'B' }).expect(403);
  });

  it('enrolls on acceptance, in the cohort with the most room, in one transaction', async () => {
    const a = await participant('A');
    expect(a.view.enrollment).toMatchObject({ status: 'active', cohort: { name: 'Morning', startsOn: '2027-02-01' } });
    const b = await participant('B');
    expect(b.view.enrollment.cohort.name).toBe('Evening'); // Morning has 1 of 2, Evening 0 of 1
    const c = await participant('C');
    expect(c.view.enrollment.cohort.name).toBe('Morning');
    const d = await participant('D');
    expect(d.view.enrollment).toMatchObject({ status: 'active', cohort: null }); // every cohort is full

    const r = await roster();
    expect(r.activeByCohort).toEqual({ [cohort.Morning!]: 2, [cohort.Evening!]: 1, none: 1 });
    expect(r.items.map((i: { fullName: string }) => i.fullName)).toEqual(['Person A', 'Person B', 'Person C', 'Person D']);
    expect(r.items[0].email).toBe(a.email);

    // The welcome email is queued with the enrollment, in the participant's language.
    const mail = (await ctx.admin.pool.query(
      "select payload from outbox_events where type = 'email.enrollment_welcome' and payload->>'to' = $1", [a.email])).rows;
    expect(mail).toHaveLength(1);
    expect(mail[0].payload).toMatchObject({ locale: 'fa-AF', cohortName: 'Morning', startsOn: '2027-02-01', name: 'Person A' });
    const history = (await ctx.admin.pool.query(
      `select h.reason, h.status from enrollment_history h join enrollments e on e.id = h.enrollment_id where e.application_id = $1`,
      [a.applicationId])).rows;
    expect(history).toEqual([{ reason: 'accepted_offer', status: 'active' }]);
  });

  it('creates nothing if accepting fails', async () => {
    const e = await participant('E', { accept: false });
    await e.agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.application_processing }).expect(409);
    const rows = (await ctx.admin.pool.query('select 1 from enrollments where application_id = $1', [e.applicationId])).rowCount;
    expect(rows).toBe(0);
    expect((await e.agent.get(mine()).expect(200)).body.enrollment).toBeNull();
  });

  it('shows instructors and mentors only the participants in their cohorts', async () => {
    const instructor = await staffMember('instructor');
    const mentor = await staffMember('mentor');
    const outsider = await staffMember('instructor');
    const set = (await owner.put(`${org()}/cohorts/${cohort.Morning}/staff`)
      .send({ instructorIds: [instructor.id], mentorIds: [mentor.id] }).expect(200)).body;
    expect(set.staff.map((s: { email: string; role: string }) => [s.role, s.email]).sort())
      .toEqual([['instructor', instructor.email], ['mentor', mentor.email]].sort());

    for (const who of [instructor, mentor]) {
      const view = await roster(who.agent);
      expect(view.canManage).toBe(false);
      expect(view.items.map((i: { fullName: string }) => i.fullName)).toEqual(['Person A', 'Person C']);
      expect(view.activeByCohort).toEqual({ [cohort.Morning!]: 2 });
      const cohorts = (await who.agent.get(`${org()}/programs/${programId}/cohorts`).expect(200)).body;
      expect(cohorts.items.map((c: { name: string }) => c.name)).toEqual(['Morning']);
    }
    // Instructors of another cohort, or of none, see nothing.
    await outsider.agent.get(`${org()}/programs/${programId}/enrollments`).expect(404);
    const a = (await roster()).items[0];
    await instructor.agent.patch(`${org()}/enrollments/${a.id}`).send({ cohortId: null }).expect(403);
    await outsider.agent.patch(`${org()}/enrollments/${a.id}`).send({ cohortId: null }).expect(404);
    await instructor.agent.put(`${org()}/cohorts/${cohort.Morning}/staff`).send({ instructorIds: [], mentorIds: [] }).expect(403);

    // Only staff members can be assigned; removing someone takes the role away.
    const stranger = (await ctx.admin.pool.query('select id from users where email = $1', [(await participant('F', { accept: false })).email])).rows[0].id;
    expect((await owner.put(`${org()}/cohorts/${cohort.Morning}/staff`).send({ instructorIds: [stranger], mentorIds: [] }).expect(409)).body.code)
      .toBe('not_staff');
    await owner.put(`${org()}/cohorts/${cohort.Morning}/staff`).send({ instructorIds: [instructor.id], mentorIds: [] }).expect(200);
    await mentor.agent.get(`${org()}/programs/${programId}/enrollments`).expect(404);
    const revoked = (await ctx.admin.pool.query(
      "select 1 from audit_logs where organization_id = $1 and action = 'member.role_revoked' and target_id = $2", [t.organizationId, mentor.id])).rowCount;
    expect(revoked).toBe(1);
  });

  it('moves participants only into a cohort of the same program with room', async () => {
    const r = await roster();
    const d = r.items.find((i: { fullName: string }) => i.fullName === 'Person D');
    expect((await owner.patch(`${org()}/enrollments/${d.id}`).send({ cohortId: cohort.Evening }).expect(409)).body.code).toBe('cohort_full');
    expect((await owner.patch(`${org()}/enrollments/${d.id}`).send({ cohortId: cohort.Other }).expect(409)).body.code).toBe('wrong_program');
    await owner.patch(`${org()}/cohorts/${cohort.Evening}`).send({ capacity: 3 }).expect(200);
    await owner.patch(`${org()}/enrollments/${d.id}`).send({ cohortId: cohort.Evening }).expect(200);
    expect((await roster()).activeByCohort).toEqual({ [cohort.Morning!]: 2, [cohort.Evening!]: 2 });
    const audit = (await ctx.admin.pool.query(
      "select before, after from audit_logs where action = 'enrollment.moved' and target_id = $1", [d.id])).rows;
    expect(audit).toEqual([{ before: { cohortId: null }, after: { cohortId: cohort.Evening } }]);
  });

  it('ends the enrollment when consent to take part is withdrawn, and erases the name with the application', async () => {
    const g = await participant('G');
    const left = (await g.agent.post(`${mine()}/consents/program_participation/withdraw`).expect(200)).body;
    expect(left.enrollment.status).toBe('withdrawn');

    const h = await participant('H');
    const erased = (await h.agent.post(`${mine()}/consents/application_processing/withdraw`).expect(200)).body;
    expect(erased.enrollment.status).toBe('withdrawn');
    const row = (await ctx.admin.pool.query('select full_name, status from enrollments where application_id = $1', [h.applicationId])).rows[0];
    expect(row).toEqual({ full_name: '', status: 'withdrawn' });

    const r = await roster();
    expect(r.items.filter((i: { status: string }) => i.status === 'withdrawn')).toHaveLength(2);
    // Withdrawn participants no longer count toward a cohort's places.
    expect(Object.values(r.activeByCohort).reduce((a: number, b) => a + (b as number), 0)).toBe(4);
  });

  it('keeps enrollment history the API cannot rewrite', async () => {
    const { rows } = await ctx.admin.pool.query(`select
      has_table_privilege('foroz_app', 'enrollment_history', 'UPDATE') as history_update,
      has_table_privilege('foroz_app', 'enrollment_history', 'DELETE') as history_delete,
      has_table_privilege('foroz_app', 'enrollments', 'DELETE') as enrollments_delete,
      has_column_privilege('foroz_app', 'enrollments', 'program_id', 'UPDATE') as program_id,
      has_column_privilege('foroz_app', 'enrollments', 'user_id', 'UPDATE') as user_id,
      has_column_privilege('foroz_app', 'enrollments', 'cohort_id', 'UPDATE') as cohort_id`);
    expect(rows[0]).toEqual({
      history_update: false, history_delete: false, enrollments_delete: false, program_id: false, user_id: false, cohort_id: true,
    });
  });
});
