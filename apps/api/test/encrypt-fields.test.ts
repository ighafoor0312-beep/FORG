import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FieldCipher } from '../src/common/field-cipher.js';
import { encryptFields } from '../src/cli/encrypt-fields.js';
import { makeTenant, signIn, startTestApp, TEST_FIELD_KEY, uniqueEmail, type TestContext } from './helpers.js';

describe('encrypt-fields command', () => {
  let ctx: TestContext;
  beforeAll(async () => { ctx = await startTestApp(); });
  afterAll(() => ctx.close());

  it('encrypts values stored before encryption, once, and the app still reads them', async () => {
    const t = await makeTenant(ctx, 'encrypt');
    const owner = await signIn(ctx, t.ownerEmail);
    const program = (await owner.post(`/api/v1/o/${t.slug}/programs`).send({ name: 'Legacy' }).expect(201)).body.id;
    const user = (await ctx.admin.pool.query("insert into users (email) values ($1) returning id", [uniqueEmail('legacy')])).rows[0].id;
    // A row as it was written before this change: plain phone and answers.
    const app = (await ctx.admin.pool.query(
      `insert into applications (organization_id, program_id, applicant_user_id, full_name, phone, answers, status, submitted_at)
       values ($1, $2, $3, 'Old Row', '+93 79 111 2222', '{"why":"plain"}', 'submitted', now()) returning id`,
      [t.organizationId, program, user])).rows[0].id;

    const list = async () => (await owner.get(`/api/v1/o/${t.slug}/programs/${program}/applications`).expect(200)).body.items[0];
    expect((await list()).phone).toBe('+93 79 111 2222');

    expect(await encryptFields(ctx.admin.db, new FieldCipher(TEST_FIELD_KEY))).toBeGreaterThanOrEqual(1);
    const row = (await ctx.admin.pool.query('select phone, answers from applications where id = $1', [app])).rows[0];
    expect(row.phone).toMatch(/^enc:v1:/);
    expect(row.answers).toHaveProperty('$enc');
    expect((await list()).phone).toBe('+93 79 111 2222');
    expect(await encryptFields(ctx.admin.db, new FieldCipher(TEST_FIELD_KEY))).toBe(0);
  });
});
