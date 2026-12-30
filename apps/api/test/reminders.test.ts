import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RemindersService } from '../src/enrollment/index.js';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('session reminders and change notices', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const cohort: Record<string, string> = {};
  const staff = {} as Record<'instructor' | 'mentor' | 'other', { agent: Agent; id: string }>;
  const people: Record<string, string> = {}; // name -> enrollment id
  const emails: Record<string, string> = {}; // name -> email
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
    t = await makeTenant(ctx, 'reminders');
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

  const reminders = () => ctx.app.get(RemindersService);
  /** Runs the worker and returns, then forgets, the emails sent since the last call. */
  async function mail() {
    while ((await ctx.worker.runOnce()) > 0);
    return ctx.mailer.sent.splice(0).filter((m) => m.tag?.startsWith('session-'));
  }

  it('reminds the cohort\u2019s active participants a day ahead, once, in their language', async () => {
    await ctx.admin.pool.query("update enrollments set locale = 'ps' where id = $1", [people.Zarina]);
    // Test files share one database: sessions other files left behind are not this test's business.
    await ctx.admin.pool.query('update class_sessions set reminder_sent_at = now() where reminder_sent_at is null');
    await mail();
    const soon = (await newSession(owner, cohort.A!, iso(20 * hour), 'Speaking club').expect(201)).body.id;
    await newSession(owner, cohort.A!, iso(72 * hour), 'Later lesson').expect(201); // not due yet
    await newSession(owner, cohort.B!, iso(3 * hour), 'B lesson').expect(201);

    expect(await reminders().runOnce()).toBe(2);
    expect(await reminders().runOnce()).toBe(0); // never twice
    const sent = await mail();
    expect(sent.map((m) => m.to).sort()).toEqual([emails.Ali, emails.Bahar, emails.Zarina].sort());
    const ali = sent.find((m) => m.to === emails.Ali)!;
    expect(ali).toMatchObject({ tag: 'session-reminder' });
    expect(ali.subject).toMatch(/^Reminder: Speaking club, /);
    expect(ali.text).toContain('Join here: https://meet.example/abc');
    expect(ali.text).toContain('(Afghanistan Time)');
    expect(ali.text).toMatch(/\/en\/me$/);
    const zarina = sent.find((m) => m.to === emails.Zarina)!;
    expect(zarina.subject).toMatch(/^یادونه: Speaking club، ۱?[۰-۹]/);
    expect(zarina.text).toMatch(/\/ps\/me$/);
    expect(zarina.text).toContain('۹۰ دقیقې');
    expect((await ctx.admin.pool.query('select reminder_sent_at from class_sessions where id = $1', [soon])).rows[0].reminder_sent_at).not.toBeNull();
  });

  it('skips cancelled sessions and people who left', async () => {
    const s = (await newSession(owner, cohort.A!, iso(10 * hour), 'Off').expect(201)).body.id;
    await owner.patch(`${org()}/class-sessions/${s}`).send({ status: 'cancelled' }).expect(200);
    await mail();
    expect(await reminders().runOnce()).toBe(0);
    await owner.patch(`${org()}/enrollments/${people.Zarina}`).send({ cohortId: null }).expect(200);
    await owner.patch(`${org()}/class-sessions/${s}`).send({ status: 'scheduled' }).expect(200);
    const sent = await mail();
    // Back on within a day: the notice carries the details, so no separate reminder follows.
    expect(sent.map((m) => [m.to, m.tag])).toEqual([[emails.Ali, 'session-restored']]);
    expect(await reminders().runOnce()).toBe(0);
    await owner.patch(`${org()}/enrollments/${people.Zarina}`).send({ cohortId: cohort.A }).expect(200);
  });

  it('tells participants when a session ahead is cancelled or moved, and reminds again at the new time', async () => {
    const s = (await newSession(staff.instructor.agent, cohort.A!, iso(22 * hour), 'Grammar').expect(201)).body.id;
    await reminders().runOnce();
    await mail();

    const later = iso(5 * 24 * hour);
    await staff.instructor.agent.patch(`${org()}/class-sessions/${s}`).send({ startsAt: later }).expect(200);
    let sent = await mail();
    expect(sent.map((m) => m.tag)).toEqual(['session-moved', 'session-moved']);
    const ali = sent.find((m) => m.to === emails.Ali)!;
    expect(ali.subject).toMatch(/^New time: Grammar, /);
    expect(ali.text).toMatch(/has moved from .+\(Afghanistan Time\)\./);
    // Moved more than a day away: it will be reminded again then.
    expect((await ctx.admin.pool.query('select reminder_sent_at from class_sessions where id = $1', [s])).rows[0].reminder_sent_at).toBeNull();

    // Editing only the title tells nobody.
    await staff.instructor.agent.patch(`${org()}/class-sessions/${s}`).send({ title: 'Grammar 2' }).expect(200);
    expect(await mail()).toEqual([]);

    await staff.instructor.agent.patch(`${org()}/class-sessions/${s}`).send({ status: 'cancelled' }).expect(200);
    sent = await mail();
    expect(sent.map((m) => m.tag)).toEqual(['session-cancelled', 'session-cancelled']);
    expect(sent.find((m) => m.to === emails.Zarina)!.subject).toMatch(/^لغوه شوه: Grammar 2، /);
  });

  it('does not write about sessions that are already over', async () => {
    const past = (await newSession(owner, cohort.A!, iso(-3 * hour), 'Done').expect(201)).body.id;
    await owner.patch(`${org()}/class-sessions/${past}`).send({ status: 'cancelled' }).expect(200);
    await owner.patch(`${org()}/class-sessions/${past}`).send({ status: 'scheduled' }).expect(200);
    expect(await reminders().runOnce()).toBe(0);
    expect(await mail()).toEqual([]);
  });
});
