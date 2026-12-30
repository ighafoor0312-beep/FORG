import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('consent records', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let programId: string;
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const org = () => `/api/v1/o/${t.slug}`;
  const mine = () => `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
  const body = (consents: Record<string, string | null>, over: Record<string, unknown> = {}) => ({
    formVersion: 0, fullName: 'Sara Ahmadi', phone: '+93 70 000 0000', answers: {}, locale: 'ps',
    consents: { application_processing: null, impact_followup: null, ...consents }, ...over,
  });
  const appIdOf = async (email: string) => (await ctx.admin.pool.query(
    'select a.id from applications a join users u on u.id = a.applicant_user_id where u.email = $1 and a.program_id = $2', [email, programId])).rows[0]?.id;

  /** An applicant who has submitted, been offered a place and (optionally) accepted it. */
  async function applicant(name: string, { offer = false, accept = false, impact = false } = {}) {
    const email = uniqueEmail(name);
    const agent = await signIn(ctx, email);
    await agent.post(`${mine()}/submit`)
      .send(body({ application_processing: ids.application_processing, impact_followup: impact ? ids.impact_followup : null }))
      .expect(200);
    const id = await appIdOf(email);
    if (offer) {
      await owner.post(`${org()}/applications/${id}/decision`).send({ outcome: 'selected' }).expect(200);
      await owner.post(`${org()}/programs/${programId}/offers`).send({}).expect(200);
    }
    if (accept) await agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.program_participation, locale: 'ps' }).expect(200);
    return { agent, email, id: id as string };
  }

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'consent');
    owner = await signIn(ctx, t.ownerEmail);
    const now = Date.now();
    programId = (await owner.post(`${org()}/programs`).send({
      name: 'English', capacity: 5,
      applicationsOpenAt: new Date(now - hour).toISOString(),
      applicationsCloseAt: new Date(now + hour).toISOString(),
    }).expect(201)).body.id;
    await owner.patch(`${org()}/programs/${programId}`).send({ status: 'published' }).expect(200);
    ids = await consentIds(owner, mine());
  });
  afterAll(() => ctx.close());

  it('starts every organization with the platform texts, in three languages', async () => {
    const res = (await owner.get(`${org()}/consent-texts`).expect(200)).body;
    expect(res.canEdit).toBe(true);
    for (const purpose of ['application_processing', 'program_participation', 'impact_followup']) {
      expect(res.current[purpose]).toMatchObject({ version: 1 });
      expect(Object.keys(res.current[purpose].body).sort()).toEqual(['en', 'fa-AF', 'ps']);
    }
  });

  it('needs consent to application processing to submit; follow-up is optional', async () => {
    const email = uniqueEmail('noconsent');
    const agent = await signIn(ctx, email);
    expect((await agent.post(`${mine()}/submit`).send(body({})).expect(400)).body.fields).toEqual({ consent: 'required' });

    const res = (await agent.post(`${mine()}/submit`).send(body({ application_processing: ids.application_processing })).expect(200)).body;
    expect(res.consents).toEqual([expect.objectContaining({ purpose: 'application_processing', version: 1, locale: 'ps', withdrawnAt: null })]);
    const staff = (await owner.get(`${org()}/applications/${await appIdOf(email)}`).expect(200)).body;
    expect(staff.consents.map((c: { purpose: string }) => c.purpose)).toEqual(['application_processing']);
  });

  it('refuses agreement to a text the person was not shown, saving nothing', async () => {
    const other = await makeTenant(ctx, 'consent-b');
    const otherOwner = await signIn(ctx, other.ownerEmail);
    const foreign = (await otherOwner.get(`/api/v1/o/${other.slug}/consent-texts`).expect(200)).body.current.application_processing.id;
    const email = uniqueEmail('foreign');
    const agent = await signIn(ctx, email);
    expect((await agent.post(`${mine()}/submit`).send(body({ application_processing: foreign })).expect(409)).body.code).toBe('consent_changed');
    expect(await appIdOf(email)).toBeUndefined();
  });

  it('lets owners publish new versions; older agreements keep their version', async () => {
    const before = await applicant('v1');
    const pmEmail = uniqueEmail('pm');
    await owner.post(`${org()}/members`).send({ email: pmEmail, role: 'program_manager' }).expect(201);
    const pm = await signIn(ctx, pmEmail);
    const text = { en: 'New English wording of the processing consent.', 'fa-AF': 'متن تازهٔ موافقت برای بررسی درخواست.', ps: 'د غوښتنلیک د کتنې د موافقې نوې متن.' };
    await pm.post(`${org()}/consent-texts`).send({ purpose: 'application_processing', body: text }).expect(403);
    expect((await pm.get(`${org()}/consent-texts`).expect(200)).body.canEdit).toBe(false);
    await owner.post(`${org()}/consent-texts`).send({ purpose: 'application_processing', body: { ...text, en: 'short' } }).expect(400);

    const published = (await owner.post(`${org()}/consent-texts`).send({ purpose: 'application_processing', body: text }).expect(200)).body;
    expect(published).toMatchObject({ changed: true, text: { version: 2 } });
    expect((await owner.post(`${org()}/consent-texts`).send({ purpose: 'application_processing', body: text }).expect(200)).body.changed).toBe(false);

    // Someone still looking at version 1 must read the new text first.
    const late = await signIn(ctx, uniqueEmail('late'));
    expect((await late.post(`${mine()}/submit`).send(body({ application_processing: ids.application_processing })).expect(409)).body.code).toBe('consent_changed');
    ids = await consentIds(owner, mine());
    expect((await before.agent.get(mine()).expect(200)).body.consents[0].version).toBe(1);
  });

  it('needs consent to take part before accepting an offer', async () => {
    const a = await applicant('accepter', { offer: true });
    await a.agent.post(`${mine()}/offer/accept`).send({}).expect(400);
    expect((await a.agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.application_processing }).expect(409)).body.code).toBe('consent_changed');
    expect((await a.agent.get(mine()).expect(200)).body.offer.status).toBe('pending');
    const res = (await a.agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.program_participation, locale: 'ps' }).expect(200)).body;
    expect(res.offer.status).toBe('accepted');
    expect(res.consents.map((c: { purpose: string }) => c.purpose).sort()).toEqual(['application_processing', 'program_participation']);
  });

  it('lets applicants opt in to follow-up later and withdraw it', async () => {
    const a = await applicant('followup');
    await a.agent.post(`${mine()}/consents/program_participation`).send({ textId: ids.program_participation, locale: 'en' }).expect(400);
    await a.agent.post(`${mine()}/consents/impact_followup`).send({ textId: ids.impact_followup, locale: 'en' }).expect(200);
    const after = (await a.agent.post(`${mine()}/consents/impact_followup/withdraw`).expect(200)).body;
    expect(after.consents.find((c: { purpose: string }) => c.purpose === 'impact_followup').withdrawnAt).toBeTruthy();
    expect(after.application.status).toBe('submitted');
    expect((await a.agent.post(`${mine()}/consents/impact_followup/withdraw`).expect(409)).body.code).toBe('not_active');
    await a.agent.post(`${mine()}/consents/bogus/withdraw`).expect(400);
  });

  it('frees the place when someone withdraws consent to take part', async () => {
    const a = await applicant('leaver', { offer: true, accept: true });
    const taken = (await owner.get(`${org()}/programs/${programId}/selection`).expect(200)).body.accepted;
    const res = (await a.agent.post(`${mine()}/consents/program_participation/withdraw`).expect(200)).body;
    expect(res.offer.status).toBe('declined');
    expect(res.application.status).toBe('submitted');
    expect((await owner.get(`${org()}/programs/${programId}/selection`).expect(200)).body.accepted).toBe(taken - 1);
  });

  it('withdraws the application and erases it when consent to processing is withdrawn', async () => {
    const a = await applicant('eraser', { offer: true, accept: true, impact: true });
    const me = (await owner.get('/api/v1/me').expect(200)).body;
    await owner.post(`${org()}/applications/${a.id}/assign-reviewers`).send({ reviewerIds: [me.user?.id ?? me.id] }).expect(200);
    await owner.post(`${org()}/applications/${a.id}/reviews`).send({ scores: {}, recommendation: 'yes', comment: 'Mentions her school by name.' }).expect(200);

    const res = (await a.agent.post(`${mine()}/consents/application_processing/withdraw`).expect(200)).body;
    expect(res.application).toMatchObject({ status: 'withdrawn', fullName: '', phone: '', answers: {} });
    expect(res.offer.status).toBe('withdrawn');
    expect(res.consents.every((c: { withdrawnAt: string | null }) => c.withdrawnAt)).toBe(true);

    const db = (q: string) => ctx.admin.pool.query(q, [a.id]).then((r) => r.rows);
    expect(await db('select full_name, phone, answers, withdrawn_at is not null as gone from applications where id = $1'))
      .toEqual([{ full_name: '', phone: '', answers: {}, gone: true }]);
    expect(await db('select 1 from reviews where application_id = $1')).toEqual([]);
    expect(await db('select 1 from review_assignments where application_id = $1')).toEqual([]);

    await a.agent.post(`${mine()}/consents/application_processing/withdraw`).expect(409);
    await owner.post(`${org()}/applications/${a.id}/decision`).send({ outcome: 'selected' }).expect(409);
  });

  it('keeps consent as history the API cannot rewrite', async () => {
    const { rows } = await ctx.admin.pool.query(`select
      has_column_privilege('foroz_app', 'consents', 'text_id', 'UPDATE') as text_id,
      has_column_privilege('foroz_app', 'consents', 'withdrawn_at', 'UPDATE') as withdrawn_at,
      has_table_privilege('foroz_app', 'consent_texts', 'UPDATE') as texts_update,
      has_table_privilege('foroz_app', 'consents', 'DELETE') as consents_delete`);
    expect(rows[0]).toEqual({ text_id: false, withdrawn_at: true, texts_update: false, consents_delete: false });
  });

  it('audits consent without personal data', async () => {
    const items = (await owner.get(`${org()}/audit-logs`).expect(200)).body.items as { action: string; after?: unknown }[];
    const actions = items.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['consent_text.published', 'consent.granted', 'consent.withdrawn']));
    expect(JSON.stringify(items.filter((e) => e.action.startsWith('consent')))).not.toContain('Sara');
  });
});
