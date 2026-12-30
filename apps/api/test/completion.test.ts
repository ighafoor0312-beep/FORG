import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDb } from '@foroz/db';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('completion and certificates', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const cohort: Record<string, string> = {};
  const staff = {} as Record<'instructor' | 'mentor' | 'other', { agent: Agent; id: string }>;
  const people: Record<string, string> = {}; // name -> enrollment id
  const learner: Record<string, Agent> = {};
  const emails: Record<string, string> = {};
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
    emails[name] = email;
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
    t = await makeTenant(ctx, 'completion');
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

  const row = (view: { rows: { fullName: string }[] }, name: string) => view.rows.find((r) => r.fullName === name) as Record<string, any>;
  const audits = async (action: string) => (await ctx.admin.pool.query(
    'select target_id, after from audit_logs where organization_id = $1 and action = $2', [t.organizationId, action])).rows;
  let aliCode = '';
  let aliCert = '';

  beforeAll(async () => {
    await owner.patch(`${org()}/programs/${programId}`).send({
      minAttendancePercent: 75, requireCourses: true, certificateSignerName: 'Mariam Karimi', certificateSignerTitle: 'Program lead',
    }).expect(200);
    const course = (await owner.post(`${org()}/programs/${programId}/courses`).send({ title: { en: 'Basics' } }).expect(201)).body.id;
    await owner.post(`${org()}/programs/${programId}/courses`).send({ title: { en: 'Extra' }, required: false }).expect(201);
    // Four sessions held in cohort A: Ali attends three (75%), Zarina one (25%) and is excused once.
    const marks: Record<string, string>[] = [
      { Ali: 'present', Zarina: 'present' }, { Ali: 'late', Zarina: 'absent' },
      { Ali: 'present', Zarina: 'excused' }, { Ali: 'absent', Zarina: 'absent' },
    ];
    for (const [i, m] of marks.entries()) {
      const s = (await newSession(owner, cohort.A!, iso(-(i + 2) * 24 * hour), `Lesson ${i}`).expect(201)).body.id;
      await owner.put(`${org()}/class-sessions/${s}/attendance`)
        .send({ records: Object.entries(m).map(([n, status]) => ({ enrollmentId: people[n], status })) }).expect(200);
    }
    await owner.post(`${org()}/enrollments/${people.Ali}/progress`).send({ courseId: course, status: 'completed' }).expect(201);
  });

  it('checks each participant against the program\u2019s rules', async () => {
    const view = (await owner.get(`${org()}/programs/${programId}/completion`).expect(200)).body;
    expect(view.program).toMatchObject({ minAttendancePercent: 75, requireCourses: true });
    expect(view.canDecide).toBe(true);
    expect(row(view, 'Ali')).toMatchObject({
      status: 'active', cohortName: 'A', attendance: { attended: 3, absent: 1, excused: 0, percent: 75 },
      courses: { done: 1, required: 1 }, meets: { attendance: true, courses: true, all: true }, certificate: null,
    });
    expect(row(view, 'Zarina')).toMatchObject({
      attendance: { attended: 1, absent: 2, excused: 1, percent: 33 }, meets: { attendance: false, courses: false, all: false },
    });
    // A cohort's instructor sees their own participants, and cannot decide.
    const mineOnly = (await staff.instructor.agent.get(`${org()}/programs/${programId}/completion`).expect(200)).body;
    expect(mineOnly.canDecide).toBe(false);
    expect(mineOnly.rows.map((r: { fullName: string }) => r.fullName)).toEqual(['Ali', 'Zarina']);
  });

  it('lets only the program\u2019s managers approve completion, which issues a certificate', async () => {
    await staff.instructor.agent.post(`${org()}/enrollments/${people.Ali}/complete`).send({ outcome: 'completed' }).expect(403);
    await staff.other.agent.post(`${org()}/enrollments/${people.Ali}/complete`).send({ outcome: 'completed' }).expect(404);
    ctx.mailer.sent.length = 0;
    const res = (await owner.post(`${org()}/enrollments/${people.Ali}/complete`).send({ outcome: 'completed' }).expect(200)).body;
    expect(res.certificate.code).toMatch(/^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
    aliCode = res.certificate.code;
    aliCert = res.certificate.id;
    await owner.post(`${org()}/enrollments/${people.Ali}/complete`).send({ outcome: 'completed' }).expect(409);

    while ((await ctx.worker.runOnce()) > 0);
    const mail = ctx.mailer.sent.find((m) => m.tag === 'certificate-issued')!;
    expect(mail.to).toBe(emails.Ali);
    expect(mail.text).toContain(aliCode);
    expect(mail.text).toContain(`/en/verify/${aliCode}`);
    expect((await audits('certificate.issued')).map((a) => a.target_id)).toEqual([aliCert]);
    expect((await audits('enrollment.completed'))[0].after).toMatchObject({ rulesMet: true, attendancePercent: 75 });

    // Their portal shows it.
    const portal = (await learner.Ali!.get('/api/v1/me/programs').expect(200)).body;
    expect(portal.items[0]).toMatchObject({
      participation: { status: 'completed' },
      certificate: { code: aliCode, holderName: 'Ali', revoked: false, showName: false, signerName: 'Mariam Karimi', signerTitle: 'Program lead' },
    });
    // A later change of signer doesn't alter certificates already issued.
    await owner.patch(`${org()}/programs/${programId}`).send({ certificateSignerName: 'Someone Else' }).expect(200);
    expect((await learner.Ali!.get('/api/v1/me/programs').expect(200)).body.items[0].certificate.signerName).toBe('Mariam Karimi');
    await owner.patch(`${org()}/programs/${programId}`).send({ certificateSignerName: 'Mariam Karimi' }).expect(200);
  });

  it('needs a reason to complete someone outside the rules', async () => {
    const res = await owner.post(`${org()}/enrollments/${people.Zarina}/complete`).send({ outcome: 'completed' }).expect(400);
    expect(res.body.code).toBe('rules_not_met');
    expect((await owner.post(`${org()}/enrollments/${people.Zarina}/complete`).send({ outcome: 'did_not_complete' }).expect(200)).body)
      .toEqual({ certificate: null });
    // Bahar has no attendance at all: 0% is below the minimum.
    const bahar = row((await owner.get(`${org()}/programs/${programId}/completion`).expect(200)).body, 'Bahar');
    expect(bahar.meets.attendance).toBe(false);
    const forced = (await owner.post(`${org()}/enrollments/${people.Bahar}/complete`)
      .send({ outcome: 'completed', note: 'Attended in person; register lost' }).expect(200)).body;
    expect(forced.certificate).not.toBeNull();
    expect((await audits('enrollment.completed')).find((a) => a.target_id === people.Bahar).after)
      .toMatchObject({ rulesMet: false, note: 'Attended in person; register lost' });
  });

  it('lets anyone check a code, showing the name only if the holder chose to', async () => {
    const pub = () => request(ctx.app.getHttpServer());
    const check = (await pub().get(`/api/v1/public/certificates/${aliCode}`).expect(200)).body;
    expect(check).toMatchObject({ organizationName: expect.any(String), programName: 'English', holderName: null, revoked: false });
    expect(check.completedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Typed loosely: lower case, spaces, no dashes.
    await pub().get(`/api/v1/public/certificates/${encodeURIComponent(aliCode.replace(/-/g, ' ').toLowerCase())}`).expect(200);
    await pub().get('/api/v1/public/certificates/ABCD-EFGH-JKMN').expect(404);
    await pub().get('/api/v1/public/certificates/not-a-code').expect(404);

    await learner.Ali!.put(`/api/v1/public/o/${t.slug}/programs/${programId}/certificate`).send({ showName: true }).expect(200);
    expect((await pub().get(`/api/v1/public/certificates/${aliCode}`).expect(200)).body.holderName).toBe('Ali');
    // Nobody else can change it.
    await learner.Zarina!.put(`/api/v1/public/o/${t.slug}/programs/${programId}/certificate`).send({ showName: true }).expect(404);
  });

  it('revokes with a reason, audited, and can issue a new certificate', async () => {
    await staff.instructor.agent.post(`${org()}/certificates/${aliCert}/revoke`).send({ reason: 'Name misspelled' }).expect(403);
    await owner.post(`${org()}/certificates/${aliCert}/revoke`).send({ reason: '' }).expect(400);
    await owner.post(`${org()}/certificates/${aliCert}/revoke`).send({ reason: 'Name misspelled' }).expect(200);
    await owner.post(`${org()}/certificates/${aliCert}/revoke`).send({ reason: 'Again' }).expect(409);
    const check = (await request(ctx.app.getHttpServer()).get(`/api/v1/public/certificates/${aliCode}`).expect(200)).body;
    expect(check.revoked).toBe(true);
    expect(JSON.stringify(check)).not.toContain('misspelled');
    expect((await audits('certificate.revoked'))[0]).toMatchObject({ target_id: aliCert, after: { reason: 'Name misspelled' } });

    // The holder is told it no longer counts, but not the internal reason.
    while ((await ctx.worker.runOnce()) > 0);
    const notice = ctx.mailer.sent.find((m) => m.tag === 'certificate-revoked')!;
    expect(notice.to).toBe(emails.Ali);
    expect(notice.subject).toBe('Your English certificate was withdrawn');
    expect(notice.text).toContain(aliCode);
    expect(notice.text).not.toContain('misspelled');

    const fresh = (await owner.post(`${org()}/enrollments/${people.Ali}/certificate`).expect(201)).body;
    expect(fresh.code).not.toBe(aliCode);
    await owner.post(`${org()}/enrollments/${people.Ali}/certificate`).expect(409);
    await owner.post(`${org()}/enrollments/${people.Zarina}/certificate`).expect(409); // did not complete
  });

  it('reports the program funnel to its managers', async () => {
    const r = (await owner.get(`${org()}/programs/${programId}/report`).expect(200)).body;
    expect(r.funnel).toEqual({ started: 3, submitted: 3, selected: 3, offered: 3, accepted: 3, enrolled: 3, completed: 2, certified: 2 });
    expect(r.enrollments).toEqual({ active: 0, completed: 2, did_not_complete: 1, withdrawn: 0 });
    expect(r.certificates).toEqual({ valid: 2, revoked: 1 });
    expect(r.decisions).toMatchObject({ selected: 3, undecided: 0 });
    expect(r.cohorts.find((c: { name: string }) => c.name === 'A')).toMatchObject({ completed: 1, did_not_complete: 1 });
    await staff.instructor.agent.get(`${org()}/programs/${programId}/report`).expect(404);
    await staff.instructor.agent.get(`${org()}/programs/${programId}/participants.csv`).expect(404);
  });

  it('exports participants as CSV, audited, with formula-looking cells defused', async () => {
    await ctx.admin.pool.query('update enrollments set full_name = $1 where id = $2', ['=HYPERLINK("x")', people.Bahar]);
    const res = await owner.get(`${org()}/programs/${programId}/participants.csv`).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="english-participants.csv"');
    const text = res.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trim().split('\r\n');
    expect(lines[0]).toMatch(/^Name,Email,Cohort,Status,/);
    expect(lines).toHaveLength(4);
    const ali = lines.find((l) => l.startsWith('Ali,'))!;
    expect(ali).toContain(`${emails.Ali},A,completed,`);
    expect(ali).toContain(',75,3,1,0,1,1,');
    expect(ali).toMatch(/,valid$/);
    expect(lines.find((l) => l.includes(emails.Bahar!))).toMatch(/^"'=HYPERLINK\(""x""\)",/);
    expect((await audits('report.participants_exported'))[0]).toMatchObject({ target_id: programId, after: { rows: 3 } });
  });

  it('keeps certificates append-only for the app role', async () => {
    const appDb = createDb(inject('apiUrl'), { max: 1 });
    await expect(appDb.pool.query("update certificates set code = 'X'")).rejects.toThrow(/permission denied/);
    await expect(appDb.pool.query('delete from certificates')).rejects.toThrow(/permission denied/);
    await appDb.close();
  });
});

describe('certificate check rate limit', () => {
  let ctx: TestContext;
  beforeAll(async () => { ctx = await startTestApp({ VERIFY_RATE_LIMIT: '3' }); });
  afterAll(() => ctx.close());

  it('slows down anyone guessing codes', async () => {
    const pub = () => request(ctx.app.getHttpServer());
    for (let i = 0; i < 3; i++) await pub().get('/api/v1/public/certificates/ABCD-EFGH-JKMN').expect(404);
    await pub().get('/api/v1/public/certificates/ABCD-EFGH-JKMN').expect(429);
    // Other routes are not affected.
    for (let i = 0; i < 5; i++) expect((await pub().get('/api/v1/health').expect(200)).body).toEqual({ status: 'ok' });
  });
});
