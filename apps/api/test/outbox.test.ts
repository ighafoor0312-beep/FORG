import request from 'supertest';
import { sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@foroz/db';
import type { MailMessage, Mailer } from '../src/mail/mailer.js';
import { PermanentMailError } from '../src/mail/mailer.js';
import { createHandlers } from '../src/worker/handlers.js';
import { OutboxWorker, backoffSeconds } from '../src/worker/outbox-worker.js';
import { enqueue } from '../src/outbox/outbox.js';
import { startTestApp, uniqueEmail, type TestContext } from './helpers.js';

/** A mailer whose next sends can be made to fail. */
class ScriptedMailer implements Mailer {
  sent: MailMessage[] = [];
  failures: Error[] = [];
  async send(m: MailMessage) {
    const next = this.failures.shift();
    if (next) throw next;
    this.sent.push(m);
  }
}


describe('outbox and email worker', () => {
  let ctx: TestContext;
  let workerDb: DbHandle;
  let apiDb: DbHandle;
  beforeAll(async () => {
    ctx = await startTestApp();
    workerDb = createDb(inject('workerUrl'), { max: 4 });
    apiDb = createDb(inject('apiUrl'), { max: 1 });
  });
  afterAll(async () => {
    await workerDb.close();
    await apiDb.close();
    await ctx.close();
  });
  // Start each test with an empty queue so the assertions only see their own events.
  beforeEach(async () => {
    await ctx.admin.pool.query('delete from outbox_events');
  });

  const requestCode = (email: string, locale?: string) =>
    request(ctx.app.getHttpServer()).post('/api/v1/auth/code').send({ email, locale }).expect(202);

  it('queues the sign-in email instead of sending it, then the worker delivers it and wipes the code', async () => {
    const email = uniqueEmail('queued');
    await requestCode(email);
    const { rows: [queued] } = await ctx.admin.pool.query('select * from outbox_events');
    expect(queued).toMatchObject({ type: 'email.sign_in_code', processed_at: null, attempts: 0 });
    expect(queued.payload.to).toBe(email);

    const mailer = new ScriptedMailer();
    expect(await new OutboxWorker(workerDb, createHandlers(mailer)).runOnce()).toBe(1);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe(email);
    expect(mailer.sent[0]!.text).toContain(queued.payload.code);

    const { rows: [done] } = await ctx.admin.pool.query('select * from outbox_events where id = $1', [queued.id]);
    expect(done.processed_at).not.toBeNull();
    expect(done.payload).toEqual({ redacted: true });
  });

  it('writes the email in the language the person used', async () => {
    const email = uniqueEmail('dari');
    await requestCode(email, 'fa-AF');
    const mailer = new ScriptedMailer();
    await new OutboxWorker(workerDb, createHandlers(mailer)).runOnce();
    expect(mailer.sent[0]!.subject).toContain('کد ورود');
  });

  it('rejects an unsupported language', async () => {
    await request(ctx.app.getHttpServer())
      .post('/api/v1/auth/code').send({ email: uniqueEmail('x'), locale: 'xx' }).expect(400);
  });

  it('does not let the API role read the outbox', async () => {
    await expect(apiDb.pool.query('select payload from outbox_events')).rejects.toThrow(/permission denied/);
  });

  it('retries a temporary failure later, with backoff', async () => {
    await requestCode(uniqueEmail('retry'));
    const mailer = new ScriptedMailer();
    mailer.failures.push(new Error('Postmark 503'));
    const worker = new OutboxWorker(workerDb, createHandlers(mailer));
    await worker.runOnce();
    const { rows: [after] } = await ctx.admin.pool.query(
      `select *, extract(epoch from available_at - now()) as wait from outbox_events`);
    expect(after).toMatchObject({ attempts: 1, processed_at: null, failed_at: null, last_error: 'Error: Postmark 503' });
    expect(Number(after.wait)).toBeGreaterThan(5);
    expect(Number(after.wait)).toBeLessThanOrEqual(backoffSeconds(1));

    // Not picked up again before its time.
    expect(await worker.runOnce()).toBe(0);
    await ctx.admin.pool.query('update outbox_events set available_at = now()');
    expect(await worker.runOnce()).toBe(1);
    expect(mailer.sent).toHaveLength(1);
  });

  it('gives up at once on a permanent failure and still wipes the code', async () => {
    await requestCode(uniqueEmail('bounced'));
    const mailer = new ScriptedMailer();
    mailer.failures.push(new PermanentMailError('Postmark 422, ErrorCode 406: inactive recipient'));
    await new OutboxWorker(workerDb, createHandlers(mailer)).runOnce();
    const { rows: [after] } = await ctx.admin.pool.query('select * from outbox_events');
    expect(after.failed_at).not.toBeNull();
    expect(after.attempts).toBe(1);
    expect(after.last_error).toMatch(/406/);
    expect(after.payload).toEqual({ redacted: true });
  });

  it('gives up after the maximum number of attempts', async () => {
    await requestCode(uniqueEmail('flaky'));
    const mailer = new ScriptedMailer();
    const worker = new OutboxWorker(workerDb, createHandlers(mailer), { maxAttempts: 2 });
    mailer.failures.push(new Error('down'), new Error('down'));
    await worker.runOnce();
    await ctx.admin.pool.query('update outbox_events set available_at = now()');
    await worker.runOnce();
    const { rows: [after] } = await ctx.admin.pool.query('select * from outbox_events');
    expect(after.attempts).toBe(2);
    expect(after.failed_at).not.toBeNull();
  });

  it('does not send a code that expired while queued', async () => {
    await enqueue(ctx.admin.db, 'email.sign_in_code', {
      to: uniqueEmail('late'), code: '123456', locale: 'en', expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    const mailer = new ScriptedMailer();
    await new OutboxWorker(workerDb, createHandlers(mailer)).runOnce();
    expect(mailer.sent).toHaveLength(0);
    const { rows: [after] } = await ctx.admin.pool.query('select * from outbox_events');
    expect(after.failed_at).not.toBeNull();
    expect(after.payload).toEqual({ redacted: true });
  });

  it('sends each email once when two workers run at the same time', async () => {
    for (let i = 0; i < 30; i++) await requestCode(uniqueEmail(`many${i}`));
    const mailer = new ScriptedMailer();
    const a = new OutboxWorker(workerDb, createHandlers(mailer), { batchSize: 5 });
    const b = new OutboxWorker(workerDb, createHandlers(mailer), { batchSize: 5 });
    const drain = async (w: OutboxWorker) => { while ((await w.runOnce()) > 0); };
    await Promise.all([drain(a), drain(b)]);
    expect(mailer.sent).toHaveLength(30);
    expect(new Set(mailer.sent.map((m) => m.to)).size).toBe(30);
  });

  it('retries an event whose worker crashed, once its lease runs out', async () => {
    await requestCode(uniqueEmail('crash'));
    // Simulate a worker that claimed the event and died before finishing it.
    await workerDb.pool.query(
      `update outbox_events set attempts = 1, available_at = now() + interval '60 seconds'`);
    const mailer = new ScriptedMailer();
    const worker = new OutboxWorker(workerDb, createHandlers(mailer));
    expect(await worker.runOnce()).toBe(0);
    await ctx.admin.pool.query(`update outbox_events set available_at = now() - interval '1 second'`);
    expect(await worker.runOnce()).toBe(1);
    expect(mailer.sent).toHaveLength(1);
  });

  it('purges finished events after the retention period', async () => {
    await requestCode(uniqueEmail('old'));
    const worker = new OutboxWorker(workerDb, createHandlers(new ScriptedMailer()));
    await worker.runOnce();
    expect(await worker.purge()).toBe(0);
    await ctx.admin.db.execute(sql`update outbox_events set processed_at = now() - interval '8 days'`);
    expect(await worker.purge()).toBe(1);
  });
});
