import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const motivation = { id: 'motivation', type: 'long_text', label: { en: 'Why do you want to join?', 'fa-AF': 'چرا می‌خواهید شرکت کنید؟' } };
const level = {
  id: 'level', type: 'single_choice', required: true, label: { en: 'Your English level' },
  options: [{ id: 'beginner', label: { en: 'Beginner' } }, { id: 'intermediate', label: { en: 'Intermediate' } }],
};

describe('application forms', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Awaited<ReturnType<typeof signIn>>;
  let pm: Awaited<ReturnType<typeof signIn>>;
  let otherPm: Awaited<ReturnType<typeof signIn>>;
  let programId: string;
  const url = () => `/api/v1/o/${t.slug}/programs/${programId}/form`;

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'form');
    owner = await signIn(ctx, t.ownerEmail);
    const [a, b] = [uniqueEmail('pm'), uniqueEmail('pm2')];
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: a, role: 'program_manager' }).expect(201);
    await owner.post(`/api/v1/o/${t.slug}/members`).send({ email: b, role: 'program_manager' }).expect(201);
    pm = await signIn(ctx, a);
    otherPm = await signIn(ctx, b);
    programId = (await pm.post(`/api/v1/o/${t.slug}/programs`).send({ name: 'English' }).expect(201)).body.id;
  });
  afterAll(() => ctx.close());

  it('starts empty, then each save with changes creates the next version', async () => {
    const empty = await pm.get(url()).expect(200);
    expect(empty.body).toEqual({ version: 0, questions: [], savedAt: null, canEdit: true });

    const v1 = await pm.put(url()).send({ baseVersion: 0, questions: [motivation] }).expect(200);
    expect(v1.body.version).toBe(1);
    // Defaults are filled in and empty languages dropped.
    expect(v1.body.questions[0]).toEqual({ ...motivation, help: {}, required: false, demographic: false, requiredReason: {}, options: [] });

    const same = await pm.put(url()).send({ baseVersion: 1, questions: [motivation] }).expect(200);
    expect(same.body.version).toBe(1);
    const v2 = await pm.put(url()).send({ baseVersion: 1, questions: [motivation, level] }).expect(200);
    expect(v2.body.version).toBe(2);
  });

  it('refuses a save based on an old version, so two editors cannot overwrite each other', async () => {
    const res = await owner.put(url()).send({ baseVersion: 1, questions: [level] }).expect(409);
    expect(res.body.currentVersion).toBe(2);
  });

  it('keeps old versions unchanged in the database', async () => {
    const rows = await ctx.admin.pool.query(
      'select version, jsonb_array_length(questions) as n from application_forms where program_id = $1 order by version', [programId]);
    expect(rows.rows).toEqual([{ version: 1, n: 1 }, { version: 2, n: 2 }]);
  });

  it('validates questions', async () => {
    const put = (questions: unknown[]) => pm.put(url()).send({ baseVersion: 2, questions });
    await put([{ ...motivation, label: { en: '  ' } }]).expect(400);
    await put([{ ...level, options: [level.options[0]] }]).expect(400);
    await put([{ ...motivation, options: level.options }]).expect(400);
    await put([motivation, motivation]).expect(400);
    await put([{ ...motivation, id: 'Bad Id!' }]).expect(400);
    await put([{ ...motivation, type: 'file_upload' }]).expect(400);
  });

  it('requires a reason for a required demographic question', async () => {
    const gender = {
      id: 'gender', type: 'single_choice', demographic: true, required: true, label: { en: 'Gender' },
      options: [{ id: 'f', label: { en: 'Female' } }, { id: 'm', label: { en: 'Male' } }],
    };
    await pm.put(url()).send({ baseVersion: 2, questions: [gender] }).expect(400);
    const ok = await pm.put(url()).send({
      baseVersion: 2, questions: [{ ...gender, requiredReason: { en: 'This program is for women only.' } }],
    }).expect(200);
    expect(ok.body.version).toBe(3);
  });

  it('lets only managers of the program edit its form', async () => {
    const asOther = await otherPm.get(url()).expect(200);
    expect(asOther.body.canEdit).toBe(false);
    await otherPm.put(url()).send({ baseVersion: 3, questions: [] }).expect(403);
    await owner.put(url()).send({ baseVersion: 3, questions: [motivation] }).expect(200);
  });

  it('makes the form read-only once the program is archived', async () => {
    await pm.patch(`/api/v1/o/${t.slug}/programs/${programId}`).send({ status: 'archived' }).expect(200);
    expect((await pm.get(url()).expect(200)).body.canEdit).toBe(false);
    await pm.put(url()).send({ baseVersion: 4, questions: [] }).expect(409);
    await pm.patch(`/api/v1/o/${t.slug}/programs/${programId}`).send({ status: 'draft' }).expect(200);
  });

  it('answers 404 for unknown or malformed programs, and other tenants', async () => {
    await pm.get(`/api/v1/o/${t.slug}/programs/00000000-0000-4000-8000-000000000000/form`).expect(404);
    await pm.get(`/api/v1/o/${t.slug}/programs/nope/form`).expect(404);
    const other = await makeTenant(ctx, 'form-b');
    const otherOwner = await signIn(ctx, other.ownerEmail);
    await otherOwner.get(`/api/v1/o/${other.slug}/programs/${programId}/form`).expect(404);
    await otherOwner.put(`/api/v1/o/${other.slug}/programs/${programId}/form`).send({ baseVersion: 0, questions: [] }).expect(404);
    await request(ctx.app.getHttpServer()).get(url()).expect(401);
  });

  it('audits each saved version', async () => {
    const log = await owner.get(`/api/v1/o/${t.slug}/audit-logs`).expect(200);
    const saves = log.body.items.filter((e: { action: string; targetId: string }) => e.action === 'form.version_saved' && e.targetId === programId);
    expect(saves.map((e: { after: { version: number } }) => e.after.version).sort()).toEqual([1, 2, 3, 4]);
    const v2 = saves.find((e: { after: { version: number } }) => e.after.version === 2);
    expect(v2.after).toMatchObject({ added: ['level'], removed: [] });
  });
});
