import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeTenant, signIn, startTestApp, type TestContext } from './helpers.js';

/**
 * The release-blocking suite from the architecture document: with a session in
 * tenant A, every tenant route must answer 404 for tenant B, exactly as for an
 * organization that does not exist.
 */
describe('cross-tenant isolation', () => {
  let ctx: TestContext;
  let alpha: Awaited<ReturnType<typeof makeTenant>>;
  let beta: Awaited<ReturnType<typeof makeTenant>>;
  let ownerA: ReturnType<typeof request.agent>;
  let betaProgram: string;
  let betaCohort: string;
  let betaSession: string;
  let betaCourse: string;
  let alphaProgram: string;

  beforeAll(async () => {
    ctx = await startTestApp();
    alpha = await makeTenant(ctx, 'alpha');
    beta = await makeTenant(ctx, 'beta');
    ownerA = await signIn(ctx, alpha.ownerEmail);
    const ownerB = await signIn(ctx, beta.ownerEmail);
    betaProgram = (await ownerB.post(`/api/v1/o/${beta.slug}/programs`).send({ name: 'Beta program' }).expect(201)).body.id;
    betaCohort = (await ownerB.post(`/api/v1/o/${beta.slug}/programs/${betaProgram}/cohorts`).send({ name: 'Beta cohort' }).expect(201)).body.id;
    betaSession = (await ownerB.post(`/api/v1/o/${beta.slug}/cohorts/${betaCohort}/class-sessions`)
      .send({ title: 'Beta lesson', startsAt: new Date().toISOString(), durationMinutes: 60 }).expect(201)).body.id;
    betaCourse = (await ownerB.post(`/api/v1/o/${beta.slug}/programs/${betaProgram}/courses`).send({ title: { en: 'Beta course' } }).expect(201)).body.id;
    alphaProgram = (await ownerA.post(`/api/v1/o/${alpha.slug}/programs`).send({ name: 'Alpha program' }).expect(201)).body.id;
  });
  afterAll(() => ctx.close());

  const routes = (slug: string, targetUser: string, program: string) => [
    ['get', `/api/v1/o/${slug}`, undefined],
    ['get', `/api/v1/o/${slug}/members`, undefined],
    ['post', `/api/v1/o/${slug}/members`, { email: 'intruder@example.test', role: 'org_admin' }],
    ['delete', `/api/v1/o/${slug}/members/${targetUser}`, undefined],
    ['get', `/api/v1/o/${slug}/audit-logs`, undefined],
    ['get', `/api/v1/o/${slug}/programs`, undefined],
    ['post', `/api/v1/o/${slug}/programs`, { name: 'Intruder program' }],
    ['get', `/api/v1/o/${slug}/programs/${program}/cohorts`, undefined],
    ['get', `/api/v1/o/${slug}/programs/${program}/enrollments`, undefined],
  ] as const;

  it('allows the owner into their own tenant', async () => {
    for (const [method, url, body] of routes(alpha.slug, alpha.ownerUserId, alphaProgram)) {
      if (method === 'delete') continue; // would remove the last owner
      const res = await ownerA[method](url).send(body);
      expect(res.status, `${method} ${url}`).toBeLessThan(300);
    }
  });

  it("answers 404 for every route in another tenant, identical to a missing tenant", async () => {
    for (const [method, url, body] of routes(beta.slug, beta.ownerUserId, betaProgram)) {
      const res = await ownerA[method](url).send(body);
      expect(res.status, `${method} ${url}`).toBe(404);
    }
    const missing = await ownerA.get('/api/v1/o/does-not-exist');
    const other = await ownerA.get(`/api/v1/o/${beta.slug}`);
    expect(other.body).toEqual(missing.body);
  });

  it("cannot reach another tenant's program through its own tenant either", async () => {
    // Right tenant in the URL, wrong tenant's program id: still 404, never 403.
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}`).expect(404);
    await ownerA.patch(`/api/v1/o/${alpha.slug}/programs/${betaProgram}`).send({ name: 'Hijacked' }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/form`).expect(404);
    await ownerA.put(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/form`).send({ baseVersion: 0, questions: [] }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/cohorts`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/cohorts`).send({ name: 'Intruders' }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/enrollments`).expect(404);
    await ownerA.patch(`/api/v1/o/${alpha.slug}/cohorts/${betaCohort}`).send({ name: 'Hijacked' }).expect(404);
    await ownerA.put(`/api/v1/o/${alpha.slug}/cohorts/${betaCohort}/staff`).send({ instructorIds: [], mentorIds: [] }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/cohorts/${betaCohort}/class-sessions`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/cohorts/${betaCohort}/class-sessions`)
      .send({ title: 'Intrusion', startsAt: new Date().toISOString(), durationMinutes: 60 }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/class-sessions/${betaSession}`).expect(404);
    await ownerA.patch(`/api/v1/o/${alpha.slug}/class-sessions/${betaSession}`).send({ status: 'cancelled' }).expect(404);
    await ownerA.put(`/api/v1/o/${alpha.slug}/class-sessions/${betaSession}/attendance`)
      .send({ records: [{ enrollmentId: betaSession, status: 'present' }] }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/courses`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/courses`).send({ title: { en: 'Intruder' } }).expect(404);
    await ownerA.patch(`/api/v1/o/${alpha.slug}/courses/${betaCourse}`).send({ archived: true }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/cohorts/${betaCohort}/progress`).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/enrollments/${betaCourse}/progress`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/enrollments/${betaCourse}/progress`).send({ courseId: betaCourse, status: 'completed' }).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/progress/${betaCourse}/review`).send({ decision: 'verified' }).expect(404);
    await ownerA.post(`/api/v1/public/o/${alpha.slug}/programs/${betaProgram}/progress`).send({ courseId: betaCourse, status: 'completed' }).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/completion`).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/report`).expect(404);
    await ownerA.get(`/api/v1/o/${alpha.slug}/programs/${betaProgram}/participants.csv`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/enrollments/${betaCourse}/complete`).send({ outcome: 'completed' }).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/enrollments/${betaCourse}/certificate`).expect(404);
    await ownerA.post(`/api/v1/o/${alpha.slug}/certificates/${betaCourse}/revoke`).send({ reason: 'Hijack' }).expect(404);
    await ownerA.put(`/api/v1/public/o/${alpha.slug}/programs/${betaProgram}/certificate`).send({ showName: true }).expect(404);
    await request(ctx.app.getHttpServer()).get(`/api/v1/public/o/${alpha.slug}/programs/${betaProgram}`).expect(404);
  });

  it('did not change anything in the other tenant', async () => {
    const ownerB = await signIn(ctx, beta.ownerEmail);
    const members = await ownerB.get(`/api/v1/o/${beta.slug}/members`).expect(200);
    expect(members.body.items.map((m: { email: string }) => m.email)).toEqual([beta.ownerEmail]);
    const programs = await ownerB.get(`/api/v1/o/${beta.slug}/programs`).expect(200);
    expect(programs.body.items.map((p: { name: string }) => p.name)).toEqual(['Beta program']);
    const courses = await ownerB.get(`/api/v1/o/${beta.slug}/programs/${betaProgram}/courses`).expect(200);
    expect(courses.body.items).toMatchObject([{ title: { en: 'Beta course' }, archived: false }]);
  });

  it('requires a session', async () => {
    await request(ctx.app.getHttpServer()).get(`/api/v1/o/${alpha.slug}`).expect(401);
  });

  it("lists only the caller's own organizations", async () => {
    const res = await ownerA.get('/api/v1/me/memberships').expect(200);
    expect(res.body.items.map((i: { slug: string }) => i.slug)).toEqual([alpha.slug]);
  });

  it("never mixes a member's other-tenant rows into a tenant's lists", async () => {
    // Beta's owner also joins alpha. RLS lets them read their own beta rows,
    // so alpha's member list must still filter by tenant explicitly.
    await ownerA.post(`/api/v1/o/${alpha.slug}/members`).send({ email: beta.ownerEmail, role: 'reviewer' }).expect(201);
    const ownerB = await signIn(ctx, beta.ownerEmail);
    const mine = await ownerB.get('/api/v1/me/memberships').expect(200);
    expect(mine.body.items.map((i: { slug: string }) => i.slug).sort()).toEqual([alpha.slug, beta.slug].sort());

    const list = await ownerB.get(`/api/v1/o/${alpha.slug}/members`).expect(200);
    const roles = list.body.items.find((m: { email: string }) => m.email === beta.ownerEmail).roles;
    expect(roles).toEqual([{ role: 'reviewer', scopeType: 'organization', scopeId: null }]);
  });
});
