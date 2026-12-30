import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentIds, makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

const hour = 3600_000;
type Agent = Awaited<ReturnType<typeof signIn>>;

describe('decisions and offers', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let owner: Agent;
  let reviewer: Agent;
  let programId: string;
  const people: Record<string, { agent: Agent; email: string; id: string }> = {};
  let ids: Awaited<ReturnType<typeof consentIds>>;
  const accept = (who: string) => people[who]!.agent.post(`${mine()}/offer/accept`).send({ consentTextId: ids.program_participation });
  const org = () => `/api/v1/o/${t.slug}`;
  const mine = () => `/api/v1/public/o/${t.slug}/programs/${programId}/application`;
  const decide = (who: string, outcome: string, agent = owner) =>
    agent.post(`${org()}/applications/${people[who]!.id}/decision`).send({ outcome, note: `${who} note` });
  const release = (offerDays = 7) => owner.post(`${org()}/programs/${programId}/offers`).send({ offerDays });
  const summary = async () => (await owner.get(`${org()}/programs/${programId}/selection`).expect(200)).body;
  const emailsTo = async (who: string) => (await ctx.admin.pool.query(
    "select payload from outbox_events where type = 'email.decision_released' and payload->>'to' = $1 order by created_at", [people[who]!.email])).rows.map((r) => r.payload);

  beforeAll(async () => {
    ctx = await startTestApp();
    t = await makeTenant(ctx, 'decide');
    owner = await signIn(ctx, t.ownerEmail);
    const now = Date.now();
    programId = (await owner.post(`${org()}/programs`).send({
      name: 'English', capacity: 2,
      applicationsOpenAt: new Date(now - hour).toISOString(),
      applicationsCloseAt: new Date(now + hour).toISOString(),
    }).expect(201)).body.id;
    await owner.patch(`${org()}/programs/${programId}`).send({ status: 'published' }).expect(200);

    for (const who of ['A', 'B', 'C', 'D']) {
      const email = uniqueEmail(who.toLowerCase());
      const agent = await signIn(ctx, email);
      ids ??= await consentIds(agent, mine());
      await agent.post(`${mine()}/submit`).send({
        formVersion: 0, fullName: `Person ${who}`, phone: '', answers: {}, locale: 'fa-AF',
        consents: { application_processing: ids.application_processing, impact_followup: who === 'A' ? ids.impact_followup : null },
      }).expect(200);
      people[who] = { agent, email, id: '' };
    }
    const list = (await owner.get(`${org()}/programs/${programId}/applications`).expect(200)).body.items;
    for (const who of Object.keys(people)) people[who]!.id = list.find((i: { fullName: string }) => i.fullName === `Person ${who}`).id;

    const reviewerEmail = uniqueEmail('reviewer');
    await owner.post(`${org()}/members`).send({ email: reviewerEmail, role: 'reviewer' }).expect(201);
    reviewer = await signIn(ctx, reviewerEmail);
    const me = (await reviewer.get('/api/v1/me').expect(200)).body;
    const reviewerId = me.user?.id ?? me.id;
    await owner.post(`${org()}/applications/${people.A!.id}/assign-reviewers`).send({ reviewerIds: [reviewerId] }).expect(200);
  });
  afterAll(() => ctx.close());

  it('keeps decisions private until released, and lifts blind review once one is made', async () => {
    expect((await reviewer.get(`${org()}/applications/${people.A!.id}`).expect(200)).body.applicant).toBeNull();
    await decide('A', 'selected').expect(200);
    const a = await people.A!.agent.get(mine()).expect(200);
    expect(a.body).toMatchObject({ decision: null, offer: null });
    expect(await emailsTo('A')).toEqual([]);
    expect((await reviewer.get(`${org()}/applications/${people.A!.id}`).expect(200)).body.applicant).toMatchObject({ fullName: 'Person A' });
  });

  it('lets only managers decide', async () => {
    await decide('A', 'rejected', reviewer).expect(403);
    await decide('B', 'rejected', reviewer).expect(403);
    await owner.post(`${org()}/applications/not-a-uuid/decision`).send({ outcome: 'selected' }).expect(404);
    await decide('A', 'maybe').expect(400);
    const other = await makeTenant(ctx, 'decide-b');
    const otherOwner = await signIn(ctx, other.ownerEmail);
    await otherOwner.post(`/api/v1/o/${other.slug}/applications/${people.A!.id}/decision`).send({ outcome: 'rejected' }).expect(404);
    await otherOwner.post(`/api/v1/o/${other.slug}/programs/${programId}/offers`).send({}).expect(404);
  });

  it('refuses to release more offers than places, changing nothing', async () => {
    await decide('B', 'selected').expect(200);
    await decide('C', 'selected').expect(200);
    expect((await summary()).unreleased).toEqual({ selected: 3, waitlisted: 0, rejected: 0 });
    const res = await release().expect(409);
    expect(res.body).toMatchObject({ code: 'over_capacity', placesLeft: 2, selected: 3 });
    expect(await emailsTo('A')).toEqual([]);
    expect((await people.A!.agent.get(mine()).expect(200)).body.decision).toBeNull();
  });

  it('releases every decision at once: offers for the selected, emails for everyone', async () => {
    await decide('C', 'waitlisted').expect(200);
    await decide('D', 'rejected').expect(200);
    const after = (await release(5).expect(200)).body;
    expect(after).toMatchObject({ capacity: 2, placesTaken: 2, pendingOffers: 2, waitlisted: 1, unreleased: { selected: 0, waitlisted: 0, rejected: 0 } });
    await release().expect(409);

    expect((await emailsTo('A'))[0]).toMatchObject({ outcome: 'selected', locale: 'fa-AF', name: 'Person A' });
    expect((await emailsTo('A'))[0].expiresAt).toBeTruthy();
    expect((await emailsTo('C'))[0]).toMatchObject({ outcome: 'waitlisted', expiresAt: null });
    expect((await emailsTo('D'))[0]).toMatchObject({ outcome: 'rejected' });

    const a = (await people.A!.agent.get(mine()).expect(200)).body;
    expect(a.decision.outcome).toBe('selected');
    expect(a.offer.status).toBe('pending');
    expect(new Date(a.offer.expiresAt).getTime() - Date.now()).toBeGreaterThan(4.9 * 24 * hour);
    expect((await people.D!.agent.get(mine()).expect(200)).body).toMatchObject({ decision: { outcome: 'rejected' }, offer: null });
  });

  it('lets applicants accept or decline once; a declined place goes back', async () => {
    expect((await accept('A').expect(200)).body.offer.status).toBe('accepted');
    expect((await people.A!.agent.post(`${mine()}/offer/decline`).expect(409)).body.code).toBe('no_offer');
    await accept('D').expect(409);

    await people.B!.agent.post(`${mine()}/offer/decline`).expect(200);
    expect(await summary()).toMatchObject({ placesTaken: 1, accepted: 1, pendingOffers: 0 });
  });

  it('offers the freed place to someone on the waiting list', async () => {
    await decide('C', 'selected').expect(200);
    expect((await release().expect(200)).body).toMatchObject({ placesTaken: 2, waitlisted: 0 });
    expect((await emailsTo('C')).map((e: { outcome: string }) => e.outcome)).toEqual(['waitlisted', 'selected']);
    expect((await people.C!.agent.get(mine()).expect(200)).body.offer.status).toBe('pending');
  });

  it('does not take a place back from someone who accepted', async () => {
    expect((await decide('A', 'rejected').expect(409)).body.code).toBe('accepted');
  });

  it('frees the place when an offer expires', async () => {
    await ctx.admin.pool.query("update offers set expires_at = now() - interval '1 minute' where application_id = $1", [people.C!.id]);
    expect((await people.C!.agent.get(mine()).expect(200)).body.offer.status).toBe('expired');
    expect((await accept('C').expect(409)).body.code).toBe('expired');
    expect(await summary()).toMatchObject({ placesTaken: 1 });
  });

  it('withdraws an open offer when the decision changes', async () => {
    await decide('D', 'selected').expect(200);
    await release().expect(200);
    expect((await people.D!.agent.get(mine()).expect(200)).body.offer.status).toBe('pending');
    await decide('D', 'rejected').expect(200);
    await release().expect(200);
    expect((await people.D!.agent.get(mine()).expect(200)).body).toMatchObject({ decision: { outcome: 'rejected' }, offer: { status: 'withdrawn' } });
  });

  it('keeps every decision as history that the API cannot rewrite', async () => {
    const d = (await owner.get(`${org()}/applications/${people.C!.id}`).expect(200)).body;
    expect(d.decisions.map((x: { outcome: string }) => x.outcome)).toEqual(['selected', 'waitlisted', 'selected']);
    // The first "selected" was replaced before release, so C was never told it.
    expect(d.decisions.map((x: { releasedAt: string | null }) => x.releasedAt !== null)).toEqual([true, true, false]);
    expect(d.offer.status).toBe('expired');

    const { rows } = await ctx.admin.pool.query(
      "select has_column_privilege('foroz_app', 'decisions', 'outcome', 'UPDATE') as outcome, has_column_privilege('foroz_app', 'decisions', 'released_at', 'UPDATE') as released");
    expect(rows[0]).toEqual({ outcome: false, released: true });

    const list = (await owner.get(`${org()}/programs/${programId}/applications`).expect(200)).body.items;
    expect(list.find((i: { id: string }) => i.id === people.A!.id)).toMatchObject({ decision: { outcome: 'selected', released: true }, offerStatus: 'accepted' });
  });

  it('audits releases and answers', async () => {
    const log = (await owner.get(`${org()}/audit-logs`).expect(200)).body.items.map((e: { action: string }) => e.action);
    expect(log).toEqual(expect.arrayContaining(['decision.recorded', 'decisions.released', 'offer.accepted', 'offer.declined']));
  });
});
