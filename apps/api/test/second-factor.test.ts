import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode, stepAt } from '../src/identity/totp.js';
import { resetSecondFactor } from '../src/cli/reset-second-factor.js';
import { makeTenant, signIn, startTestApp, uniqueEmail, type TestContext } from './helpers.js';

type Agent = Awaited<ReturnType<typeof signIn>>;

describe('two-factor sign-in for admins', () => {
  let ctx: TestContext;
  let t: Awaited<ReturnType<typeof makeTenant>>;
  let other: Awaited<ReturnType<typeof makeTenant>>;
  let secret = '';
  let recovery: string[] = [];
  let firstStep = 0;
  let verifiedOwner: Agent;
  let adminSecret = '';
  let adminRecovery: string[] = [];
  const adminEmail = uniqueEmail('admin');
  const reviewerEmail = uniqueEmail('reviewer');
  const org = () => `/api/v1/o/${t.slug}`;
  const sf = '/api/v1/auth/second-factor';
  const now = () => stepAt(Date.now());

  beforeAll(async () => {
    ctx = await startTestApp({ SECOND_FACTOR_ROLES: 'org_owner,org_admin,program_manager' });
    t = await makeTenant(ctx, 'twofactor');
    other = await makeTenant(ctx, 'twofactor-other');
  });
  afterAll(() => ctx.close());

  it('asks an owner to set it up before opening the organization, and nobody else', async () => {
    const owner = await signIn(ctx, t.ownerEmail);
    expect((await owner.get(`${sf}`).expect(200)).body).toEqual({ required: true, enrolled: false, verified: false, recoveryCodesLeft: 0 });
    expect((await owner.get(org()).expect(403)).body.code).toBe('second_factor_setup_required');
    // Outsiders still can't tell the organization exists.
    await owner.get(`/api/v1/o/${other.slug}`).expect(404);

    // A participant or reviewer is not asked (only roles that see many people's details are).
    const someone = await signIn(ctx, uniqueEmail('applicant'));
    expect((await someone.get(sf).expect(200)).body.required).toBe(false);
  });

  it('sets up an authenticator app, proven by a code, and gives recovery codes once', async () => {
    const owner = await signIn(ctx, t.ownerEmail);
    await owner.post(`${sf}/confirm`).send({ code: '123456' }).expect(409); // not started
    const setup = (await owner.post(`${sf}/setup`).expect(200)).body;
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.uri).toBe(`otpauth://totp/FOROZ%3A${encodeURIComponent(t.ownerEmail)}?secret=${setup.secret}&issuer=FOROZ&algorithm=SHA1&digits=6&period=30`);
    secret = setup.secret;
    // The secret is encrypted in the database.
    const stored = (await ctx.admin.pool.query('select secret, confirmed_at from user_totp where user_id = $1', [t.ownerUserId])).rows[0];
    expect(stored.secret).toMatch(/^enc:v1:/);
    expect(stored.confirmed_at).toBeNull();

    const wrong = totpCode(secret, now() + 5);
    expect((await owner.post(`${sf}/confirm`).send({ code: wrong }).expect(400)).body.code).toBe('invalid_code');
    firstStep = now();
    const done = (await owner.post(`${sf}/confirm`).send({ code: totpCode(secret, firstStep) }).expect(200)).body;
    expect(done.recoveryCodes).toHaveLength(10);
    expect(new Set(done.recoveryCodes).size).toBe(10);
    for (const c of done.recoveryCodes) expect(c).toMatch(/^[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}$/);
    recovery = done.recoveryCodes;
    // Only hashes are kept.
    const hashes = (await ctx.admin.pool.query('select code_hash from user_recovery_codes where user_id = $1', [t.ownerUserId])).rows;
    expect(hashes.map((h) => h.code_hash)).not.toContain(recovery[0]);

    // This session passed; the organization opens.
    await owner.get(org()).expect(200);
    expect((await owner.get(sf).expect(200)).body).toMatchObject({ enrolled: true, verified: true, recoveryCodesLeft: 10 });
    await owner.post(`${sf}/setup`).expect(409); // can't silently replace a working app
  });

  it('asks every new session for a code, and never accepts the same code twice', async () => {
    const owner = await signIn(ctx, t.ownerEmail);
    expect((await owner.get(org()).expect(403)).body.code).toBe('second_factor_required');
    // The code already used at setup is refused.
    expect((await owner.post(`${sf}/verify`).send({ code: totpCode(secret, firstStep) }).expect(400)).body.code).toBe('invalid_code');
    await owner.post(`${sf}/verify`).send({ code: totpCode(secret, firstStep + 1) }).expect(204);
    await owner.get(org()).expect(200);
  });

  it('accepts each recovery code once, however it is typed', async () => {
    const a = await signIn(ctx, t.ownerEmail);
    await a.post(`${sf}/verify`).send({ code: ` ${recovery[0]!.replace('-', '').toUpperCase()} ` }).expect(204);
    await a.get(org()).expect(200);
    expect((await a.get(sf).expect(200)).body.recoveryCodesLeft).toBe(9);
    const b = await signIn(ctx, t.ownerEmail);
    await b.post(`${sf}/verify`).send({ code: recovery[0] }).expect(400);
    await b.post(`${sf}/recovery-codes`).expect(409); // only after passing the second factor
    const fresh = (await a.post(`${sf}/recovery-codes`).expect(200)).body.recoveryCodes;
    expect(fresh).toHaveLength(10);
    await b.post(`${sf}/verify`).send({ code: recovery[1] }).expect(400); // old codes are gone
    recovery = fresh;
    verifiedOwner = a;
  });

  it('applies to admins and program managers too, but not reviewers', async () => {
    await verifiedOwner.post(`${org()}/members`).send({ email: adminEmail, role: 'org_admin' }).expect(201);
    await verifiedOwner.post(`${org()}/members`).send({ email: reviewerEmail, role: 'reviewer' }).expect(201);
    const admin = await signIn(ctx, adminEmail);
    expect((await admin.get(org()).expect(403)).body.code).toBe('second_factor_setup_required');
    adminSecret = (await admin.post(`${sf}/setup`).expect(200)).body.secret;
    adminRecovery = (await admin.post(`${sf}/confirm`).send({ code: totpCode(adminSecret, now()) }).expect(200)).body.recoveryCodes;
    await admin.get(org()).expect(200);
    await (await signIn(ctx, reviewerEmail)).get(`${org()}/members`).expect(200);
  });

  it('ends the session after five wrong codes', async () => {
    const admin = await signIn(ctx, adminEmail);
    for (let left = 4; left >= 1; left--) {
      const res = await admin.post(`${sf}/verify`).send({ code: '000000' }).expect(400);
      expect(res.body.triesLeft).toBe(left);
    }
    expect((await admin.post(`${sf}/verify`).send({ code: '000000' }).expect(401)).body.code).toBe('session_ended');
    await admin.get(sf).expect(401);
  });

  it('lets an operator reset a lost app: signs the person out everywhere, audited', async () => {
    const admin = await signIn(ctx, adminEmail);
    await admin.post(`${sf}/verify`).send({ code: adminRecovery[0] }).expect(204);
    const r = await resetSecondFactor(ctx.admin.db, { email: adminEmail, reason: 'Lost phone; confirmed by phone call' });
    expect(r).toMatchObject({ hadApp: true, organizations: 1 });
    expect(r.sessionsEnded).toBeGreaterThanOrEqual(1);
    await admin.get(org()).expect(401);
    const again = await signIn(ctx, adminEmail);
    expect((await again.get(org()).expect(403)).body.code).toBe('second_factor_setup_required');
    const audit = (await ctx.admin.pool.query(
      "select reason from audit_logs where organization_id = $1 and action = 'security.second_factor_reset'", [t.organizationId])).rows;
    expect(audit[0].reason).toBe('platform operator: Lost phone; confirmed by phone call');
    await expect(resetSecondFactor(ctx.admin.db, { email: adminEmail, reason: '' })).rejects.toThrow(/reason/);
  });
});
