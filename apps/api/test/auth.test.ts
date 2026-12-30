import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

describe('passwordless sign-in', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startTestApp();
  });
  afterAll(() => ctx.close());

  const http = () => request(ctx.app.getHttpServer());

  it('signs in with a code and sets an HttpOnly, SameSite cookie', async () => {
    const email = uniqueEmail('user');
    await http().post('/api/v1/auth/code').send({ email: email.toUpperCase() }).expect(202);
    const res = await http().post('/api/v1/auth/verify').send({ email, code: await ctx.codeFor(email) }).expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/foroz_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it('answers the same for unknown emails (no account enumeration)', async () => {
    const res = await http().post('/api/v1/auth/code').send({ email: uniqueEmail('nobody') }).expect(202);
    expect(res.body).toEqual({ status: 'sent_if_allowed' });
  });

  it('locks a code after 5 wrong attempts', async () => {
    const email = uniqueEmail('guess');
    await http().post('/api/v1/auth/code').send({ email }).expect(202);
    const code = await ctx.codeFor(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await http().post('/api/v1/auth/verify').send({ email, code: wrong }).expect(400);
    await http().post('/api/v1/auth/verify').send({ email, code }).expect(400);
  });

  it('cannot reuse a code', async () => {
    const email = uniqueEmail('reuse');
    await signIn(ctx, email);
    await http().post('/api/v1/auth/verify').send({ email, code: await ctx.codeFor(email) }).expect(400);
  });

  it('revokes the session on logout', async () => {
    const agent = await signIn(ctx, uniqueEmail('bye'));
    await agent.get('/api/v1/me').expect(200);
    await agent.post('/api/v1/auth/logout').expect(204);
    await agent.get('/api/v1/me').expect(401);
  });

  it('rejects state-changing requests from other origins', async () => {
    await http().post('/api/v1/auth/code').set('Origin', 'https://evil.example').send({ email: uniqueEmail('x') }).expect(403);
  });

  it('returns errors as Problem Details', async () => {
    const res = await http().post('/api/v1/auth/verify').send({ email: 'not-an-email', code: '12' }).expect(400);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({ type: 'about:blank', status: 400, title: 'Bad Request' });
    expect(res.body.errors.length).toBeGreaterThan(0);
  });
});
