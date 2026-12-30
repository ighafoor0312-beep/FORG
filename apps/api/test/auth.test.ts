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

  describe('session lifetime', () => {
    const hourMs = 3600_000;
    /** Signs in, then moves the session's clock back as if it was created or last used earlier. */
    async function session(label: string, { createdHoursAgo = 0, lastSeenHoursAgo = 0, expiresInHours = 12 } = {}) {
      const email = uniqueEmail(label);
      const agent = await signIn(ctx, email);
      await ctx.admin.pool.query(
        `update sessions set created_at = now() - make_interval(secs => $2), last_seen_at = now() - make_interval(secs => $3),
           expires_at = now() + make_interval(secs => $4)
         where user_id = (select id from users where email = $1)`,
        [email, createdHoursAgo * 3600, lastSeenHoursAgo * 3600, expiresInHours * 3600]);
      return { agent, email };
    }
    const expiry = async (email: string) => (await ctx.admin.pool.query(
      'select expires_at from sessions where user_id = (select id from users where email = $1)', [email])).rows[0].expires_at as Date;

    it('extends an idle session on use and renews the cookie to match', async () => {
      const { agent, email } = await session('slide', { createdHoursAgo: 11, lastSeenHoursAgo: 1, expiresInHours: 1 });
      const res = await agent.get('/api/v1/me').expect(200);
      const until = await expiry(email);
      expect(until.getTime() - Date.now()).toBeGreaterThan(11.9 * hourMs);
      const cookie = String(res.headers['set-cookie']);
      expect(cookie).toMatch(/foroz_session=/);
      // The cookie now expires with the session (to the second), not 12 hours after sign-in.
      const cookieExpires = Date.parse(cookie.match(/Expires=([^;]+)/)![1]!);
      expect(Math.abs(cookieExpires - until.getTime())).toBeLessThan(1000);
    });

    it('does not rewrite the session or the cookie on every request', async () => {
      const { agent } = await session('fresh');
      const res = await agent.get('/api/v1/me').expect(200);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('ends a session left unused for longer than the idle period', async () => {
      const { agent } = await session('idle', { createdHoursAgo: 13, lastSeenHoursAgo: 13, expiresInHours: -1 });
      await agent.get('/api/v1/me').expect(401);
    });

    it('ends any session 7 days after sign-in, however active, and never extends past that', async () => {
      const { agent: old } = await session('old', { createdHoursAgo: 7 * 24 + 1, lastSeenHoursAgo: 0.5, expiresInHours: 11 });
      await old.get('/api/v1/me').expect(401);
      const { agent, email } = await session('nearly', { createdHoursAgo: 7 * 24 - 2, lastSeenHoursAgo: 1, expiresInHours: 1 });
      await agent.get('/api/v1/me').expect(200);
      const left = (await expiry(email)).getTime() - Date.now();
      expect(left).toBeLessThan(2 * hourMs + 60_000);
      expect(left).toBeGreaterThan(1.9 * hourMs);
    });
  });
});
