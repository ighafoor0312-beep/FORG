import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const level = {
  id: 'level', type: 'single_choice', required: true, label: { en: 'Your English level' },
  options: [{ id: 'beginner', label: { en: 'Beginner' } }, { id: 'intermediate', label: { en: 'Intermediate' } }],
};
const why = { id: 'why', type: 'long_text', label: { en: 'Why?' } };
const age = { id: 'age', type: 'number', label: { en: 'Age' } };
const hour = 3600_000;

describe('applying to a program', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let programId: string;
  const programs = () => `/api/v1/o/${t.slug}/programs`;
  const mine = (id = programId) => `/api/v1/public/o/${t.slug}/programs/${id}/application`;
  let processing = '';
  const draft = (over: Record<string, unknown> = {}) => ({
    formVersion: 1, fullName: '', phone: '', answers: {}, consents: { application_processing: processing, impact_followup: null }, ...over,
  });

  async function makeProgram(open = true) {
    const now = Date.now();
    const res = await owner.post(programs()).send({
      name: 'English',
      applicationsOpenAt: new Date(now - (open ? hour : -hour)).toISOString(),
      applicationsCloseAt: new Date(now + 2 * hour).toISOString(),
    }).expect(201);
    await owner.put(`${programs()}/${res.body.id}/form`).send({ baseVersion: 0, questions: [level, why, age] }).expect(200);
    await owner.patch(`${programs()}/${res.body.id}`).send({ status: 'published' }).expect(200);
    return res.body.id as string;
  }

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'apply');
    owner = await signIn(ctx, t.ownerEmail);
    programId = await makeProgram();
    processing = (await consentIds(owner, mine())).application_processing;
  });
  afterAll(() => ctx.close());

  it('needs a signed-in person, but no membership', async () => {
    await request(ctx.app.getHttpServer()).get(mine()).expect(401);
    const applicant = await signIn(ctx, uniqueEmail('applicant'));
    const res = await applicant.get(mine()).expect(200);
    expect(res.body).toMatchObject({ application: null, form: { version: 1 }, program: { applicationsOpen: true } });
    expect(res.body.form.questions.map((q: { id: string }) => q.id)).toEqual(['level', 'why', 'age']);
    // Applying gives no staff access.
    await applicant.get(programs()).expect(404);
  });

  it('saves drafts, keeping valid answers and reporting the rest', async () => {
    const applicant = await signIn(ctx, uniqueEmail('drafter'));
    const res = await applicant.put(mine()).send(draft({ fullName: 'Sara', answers: { why: 'To learn', level: 'expert', age: 'old' } })).expect(200);
    expect(res.body.application).toMatchObject({ status: 'draft', fullName: 'Sara', answers: { why: 'To learn' } });
    expect(res.body.fields).toEqual({ answers: { level: 'invalid', age: 'invalid' } });
    const again = await applicant.get(mine()).expect(200);
    expect(again.body.application.answers).toEqual({ why: 'To learn' });
  });

  it('checks required answers and the name on submit, then sends a confirmation', async () => {
    const email = uniqueEmail('submitter');
    const applicant = await signIn(ctx, email);
    const bad = await applicant.post(`${mine()}/submit`).send(draft({ answers: { why: 'x' } })).expect(400);
    expect(bad.body.fields).toEqual({ fullName: 'required', answers: { level: 'required' } });

    const ok = await applicant.post(`${mine()}/submit`).send(draft({
      fullName: 'Sara Ahmadi', phone: '+93 70 000 0000', locale: 'fa-AF', answers: { level: 'beginner', age: '19' },
    })).expect(200);
    expect(ok.body.application).toMatchObject({ status: 'submitted', answers: { level: 'beginner', age: '19' } });
    expect(ok.body.application.submittedAt).toBeTruthy();

    // Phone and answers are encrypted in the database; the name is not (staff search and sort by it).
    const stored = (await ctx.admin.pool.query(
      'select a.phone, a.answers::text as answers, a.full_name from applications a join users u on u.id = a.applicant_user_id where u.email = $1',
      [email])).rows[0];
    expect(stored.phone).toMatch(/^enc:v1:/);
    expect(stored.answers).toMatch(/^\{"\$enc": "enc:v1:/);
    expect(stored.answers).not.toContain('beginner');
    expect(stored.full_name).toBe('Sara Ahmadi');

    const { rows } = await ctx.admin.pool.query(
      "select payload from outbox_events where type = 'email.application_received' and payload->>'to' = $1", [email]);
    expect(rows).toHaveLength(1);
    expect(rows[0].payload).toMatchObject({ locale: 'fa-AF', name: 'Sara Ahmadi', programName: 'English' });

    // Submitted is final.
    await applicant.put(mine()).send(draft({ fullName: 'Changed' })).expect(409);
    const resubmit = await applicant.post(`${mine()}/submit`).send(draft({ fullName: 'Changed', answers: { level: 'beginner' } })).expect(409);
    expect(resubmit.body.code).toBe('already_submitted');
  });

  it('moves a draft to a newer form version, dropping answers to removed questions', async () => {
    const applicant = await signIn(ctx, uniqueEmail('rebase'));
    await applicant.put(mine()).send(draft({ answers: { why: 'Because', age: '20' } })).expect(200);
    await owner.put(`${programs()}/${programId}/form`).send({ baseVersion: 1, questions: [level, why] }).expect(200);

    // Submitting against the old version is refused, so nobody submits unseen questions.
    const stale = await applicant.post(`${mine()}/submit`).send(draft({ fullName: 'Ali', answers: { level: 'beginner' } })).expect(409);
    expect(stale.body.code).toBe('form_changed');

    const res = await applicant.get(mine()).expect(200);
    expect(res.body).toMatchObject({ formChanged: true, form: { version: 2 }, application: { answers: { why: 'Because' } } });
    await applicant.post(`${mine()}/submit`).send(draft({ formVersion: 2, fullName: 'Ali', answers: { level: 'beginner' } })).expect(200);
  });

  it('only accepts applications while the window is open', async () => {
    const later = await makeProgram(false);
    const applicant = await signIn(ctx, uniqueEmail('early'));
    const res = await applicant.get(mine(later)).expect(200);
    expect(res.body.program.applicationsOpen).toBe(false);
    expect((await applicant.put(mine(later)).send(draft()).expect(409)).body.code).toBe('closed');
    await applicant.post(`${mine(later)}/submit`).send(draft({ fullName: 'Ali', answers: { level: 'beginner' } })).expect(409);
  });

  it('hides unpublished programs, except from people who already applied', async () => {
    const draftProgram = (await owner.post(programs()).send({ name: 'Hidden' }).expect(201)).body.id;
    const applicant = await signIn(ctx, uniqueEmail('hidden'));
    await applicant.get(mine(draftProgram)).expect(404);
    await applicant.get(mine('not-a-uuid')).expect(404);

    // Someone who submitted can still see what they sent after the program is archived.
    const p = await makeProgram();
    await applicant.post(`${mine(p)}/submit`).send(draft({ fullName: 'Ali', answers: { level: 'beginner' } })).expect(200);
    await owner.patch(`${programs()}/${p}`).send({ status: 'archived' }).expect(200);
    expect((await applicant.get(mine(p)).expect(200)).body.application.status).toBe('submitted');
  });

  it("shows applicants only their own application, and other tenants nothing", async () => {
    const a = await signIn(ctx, uniqueEmail('a'));
    const b = await signIn(ctx, uniqueEmail('b'));
    await a.put(mine()).send(draft({ formVersion: 2, fullName: 'Private' })).expect(200);
    expect((await b.get(mine()).expect(200)).body.application).toBeNull();

    const other = await makeTenant(ctx, 'apply-b');
    await a.get(`/api/v1/public/o/${other.slug}/programs/${programId}/application`).expect(404);
  });

  it("lists submitted applications for the program's managers only, never drafts", async () => {
    const res = await owner.get(`${programs()}/${programId}/applications`).expect(200);
    expect(res.body.items.map((i: { fullName: string }) => i.fullName).sort()).toEqual(['Ali', 'Sara Ahmadi']);
    expect(res.body.items.every((i: { status: string; email: string }) => i.status === 'submitted' && i.email.includes('@'))).toBe(true);
    expect(res.body.drafts).toBeGreaterThanOrEqual(2);

    const reviewerEmail = uniqueEmail('reviewer');
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: reviewerEmail, role: 'reviewer' }).expect(201);
    const reviewer = await signIn(ctx, reviewerEmail);
    await reviewer.get(`${programs()}/${programId}/applications`).expect(403);

    const other = await makeTenant(ctx, 'apply-c');
    const otherOwner = await signIn(ctx, other.ownerEmail);
    await otherOwner.get(`/api/v1/o/${other.slug}/programs/${programId}/applications`).expect(404);
  });

  it('audits submissions without copying answers', async () => {
    const log = await owner.get(`/api/v1/o/${t.slug}/audit-logs`).expect(200);
    const subs = log.body.items.filter((e: { action: string }) => e.action === 'application.submitted');
    expect(subs.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(subs)).not.toContain('beginner');
  });
});
