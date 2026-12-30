import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('class sessions and attendance', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const cohort: Record<string, string> = {};
  const staff = {} as Record<'instructor' | 'mentor' | 'other', { agent: Agent; id: string }>;
  const people: Record<string, string> = {}; // name -> enrollment id
  const org = () => `/api/v1/o/${t.slug}`;
  const mine = () => `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
  const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
  const newSession = (agent: Agent, cohortId: string, startsAt: string, title = 'Lesson') =>
    agent.post(`${org()}/cohorts/${cohortId}/class-sessions`).send({ title, startsAt, durationMinutes: 90, location: 'https://meet.example/abc' });

  async function staffMember(role: string) {
    const email = uniqueEmail(role);
    await owner.post(`${org()}/members`).send({ email, role }).expect(201);
    const agent = await signIn(ctx, email);
    const me = (await agent.get('/api/v1/me').expect(200)).body;
    return { agent, id: (me.user?.id ?? me.id) as string };
  }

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
    t = await makeTenant(ctx, 'sessions');
    owner = await signIn(ctx, t.ownerEmail);
    programId = (await owner.post(`${org()}/programs`).send({
      name: 'English', capacity: 10, applicationsOpenAt: iso(-hour), applicationsCloseAt: iso(hour),
    }).expect(201)).body.id;
    await owner.patch(`${org()}/programs/${programId}`).send({ status: 'published' }).expect(200);
    ids = await consentIds(owner, mine());
    cohort.A = (await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'A', capacity: 2 }).expect(201)).body.id;
    cohort.B = (await owner.post(`${org()}/programs/${programId}/cohorts`).send({ name: 'B', capacity: 2 }).expect(201)).body.id;
    for (const name of ['Ali', 'Bahar', 'Zarina']) await enroll(name); // Ali → A, Bahar → B, Zarina → A
    staff.instructor = await staffMember('instructor');
    staff.mentor = await staffMember('mentor');
    staff.other = await staffMember('instructor');
    await owner.put(`${org()}/cohorts/${cohort.A}/staff`).send({ instructorIds: [staff.instructor.id], mentorIds: [staff.mentor.id] }).expect(200);
    await owner.put(`${org()}/cohorts/${cohort.B}/staff`).send({ instructorIds: [staff.other.id], mentorIds: [] }).expect(200);
  });
  afterAll(() => ctx.close());

  it('lets the cohort\u2019s instructors, mentors and managers schedule sessions', async () => {
    const s1 = (await newSession(staff.instructor.agent, cohort.A!, iso(-2 * hour), 'Past lesson').expect(201)).body;
    expect(s1).toMatchObject({ title: 'Past lesson', durationMinutes: 90, status: 'scheduled', attendance: { present: 0, absent: 0 } });
    await newSession(staff.mentor.agent, cohort.A!, iso(24 * hour), 'Mentoring call').expect(201);
    await newSession(owner, cohort.A!, iso(48 * hour)).expect(201);

    const list = (await staff.mentor.agent.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(200)).body;
    expect(list.items.map((s: { title: string }) => s.title)).toEqual(['Past lesson', 'Mentoring call', 'Lesson']);
    expect(list).toMatchObject({ canRecord: true, cohort: { name: 'A' }, program: { name: 'English', timezone: 'Asia/Kabul' } });

    // Staff of another cohort, and other staff, cannot see or add sessions here.
    await staff.other.agent.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(404);
    await newSession(staff.other.agent, cohort.A!, iso(hour)).expect(404);
    const reviewer = await staffMember('reviewer');
    await reviewer.agent.get(`${org()}/class-sessions/${s1.id}`).expect(404);
    await staff.instructor.agent.post(`${org()}/cohorts/${cohort.A}/class-sessions`)
      .send({ title: 'x', startsAt: iso(hour), durationMinutes: 2 }).expect(400);
  });

  it('takes attendance for the cohort\u2019s participants once the session has started', async () => {
    const list = (await owner.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(200)).body.items;
    const past = list.find((s: { title: string }) => s.title === 'Past lesson');
    const future = list.find((s: { title: string }) => s.title === 'Mentoring call');

    const detail = (await staff.instructor.agent.get(`${org()}/class-sessions/${past.id}`).expect(200)).body;
    expect(detail.roster).toEqual([
      { enrollmentId: people.Ali, fullName: 'Ali', inCohort: true, status: null },
      { enrollmentId: people.Zarina, fullName: 'Zarina', inCohort: true, status: null },
    ]);

    const url = `${org()}/class-sessions/${past.id}/attendance`;
    const res = (await staff.instructor.agent.put(url)
      .send({ records: [{ enrollmentId: people.Ali, status: 'present' }, { enrollmentId: people.Zarina, status: 'late' }] }).expect(200)).body;
    expect(res.changed).toBe(2);
    // Correcting one record changes only that one; repeating changes nothing.
    expect((await staff.mentor.agent.put(url).send({ records: [{ enrollmentId: people.Zarina, status: 'excused' }] }).expect(200)).body.changed).toBe(1);
    expect((await staff.mentor.agent.put(url).send({ records: [{ enrollmentId: people.Zarina, status: 'excused' }] }).expect(200)).body.changed).toBe(0);
    const after = (await owner.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(200)).body.items[0];
    expect(after.attendance).toEqual({ present: 1, late: 0, absent: 0, excused: 1 });

    // Someone from another cohort is refused, and so is a session that has not started.
    expect((await staff.instructor.agent.put(url).send({ records: [{ enrollmentId: people.Bahar, status: 'present' }] }).expect(409)).body.code)
      .toBe('not_in_cohort');
    expect((await staff.instructor.agent.put(`${org()}/class-sessions/${future.id}/attendance`)
      .send({ records: [{ enrollmentId: people.Ali, status: 'present' }] }).expect(409)).body.code).toBe('not_started');
    await staff.other.agent.put(url).send({ records: [{ enrollmentId: people.Ali, status: 'absent' }] }).expect(404);

    const audit = (await ctx.admin.pool.query(
      "select after from audit_logs where action = 'attendance.recorded' and target_id = $1 order by created_at", [past.id])).rows;
    expect(audit).toHaveLength(2);
    expect(audit[1].after).toEqual({ changes: [{ enrollmentId: people.Zarina, from: 'late', to: 'excused' }] });
    expect(JSON.stringify(audit)).not.toContain('Zarina');
  });

  it('keeps past attendance when a participant moves, and lists them as no longer in the cohort', async () => {
    const past = (await owner.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(200)).body.items[0];
    await owner.patch(`${org()}/enrollments/${people.Ali}`).send({ cohortId: cohort.B }).expect(200);
    const detail = (await owner.get(`${org()}/class-sessions/${past.id}`).expect(200)).body;
    expect(detail.roster.find((r: { fullName: string }) => r.fullName === 'Ali')).toMatchObject({ inCohort: false, status: 'present' });
    // Their record can still be corrected.
    await owner.put(`${org()}/class-sessions/${past.id}/attendance`).send({ records: [{ enrollmentId: people.Ali, status: 'late' }] }).expect(200);
  });

  it('cancels sessions instead of deleting them, and refuses attendance then', async () => {
    const list = (await owner.get(`${org()}/cohorts/${cohort.A}/class-sessions`).expect(200)).body.items;
    const past = list[0];
    const cancelled = (await staff.instructor.agent.patch(`${org()}/class-sessions/${past.id}`).send({ status: 'cancelled' }).expect(200)).body;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.attendance.present + cancelled.attendance.late + cancelled.attendance.excused).toBe(2);
    expect((await owner.put(`${org()}/class-sessions/${past.id}/attendance`)
      .send({ records: [{ enrollmentId: people.Zarina, status: 'present' }] }).expect(409)).body.code).toBe('cancelled');
    const moved = (await owner.patch(`${org()}/class-sessions/${list[1].id}`).send({ startsAt: iso(30 * hour), title: 'Moved call' }).expect(200)).body;
    expect(moved.title).toBe('Moved call');
    const actions = (await ctx.admin.pool.query(
      "select action from audit_logs where organization_id = $1 and action like 'class_session.%' order by created_at", [t.organizationId])).rows.map((r) => r.action);
    expect(actions).toEqual(['class_session.created', 'class_session.created', 'class_session.created', 'class_session.cancelled', 'class_session.updated']);

    const { rows } = await ctx.admin.pool.query(`select
      has_table_privilege('foroz_app', 'class_sessions', 'DELETE') as sessions_delete,
      has_table_privilege('foroz_app', 'attendance', 'DELETE') as attendance_delete,
      has_column_privilege('foroz_app', 'attendance', 'enrollment_id', 'UPDATE') as moved_record`);
    expect(rows[0]).toEqual({ sessions_delete: false, attendance_delete: false, moved_record: false });
  });
});
