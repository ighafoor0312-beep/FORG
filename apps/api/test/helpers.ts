import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { inject } from 'vitest';
import { createDb, type DbHandle } from '@foroz/db';
import { createApp } from '../src/bootstrap.js';
import { loadConfig } from '../src/config.js';
import type { MailMessage, Mailer } from '../src/mail/mailer.js';
import { createHandlers } from '../src/worker/handlers.js';
import { OutboxWorker } from '../src/worker/outbox-worker.js';
import { provisionTenant } from '../src/cli/provision-tenant.js';

export class MemoryMailer implements Mailer {
  sent: MailMessage[] = [];
  async send(m: MailMessage) {
    this.sent.push(m);
  }
  lastCodeFor(email: string): string {
    const m = [...this.sent].reverse().find((x) => x.to === email);
    const code = m?.text.match(/\b(\d{6})\b/)?.[1];
    if (!code) throw new Error(`no code sent to ${email}`);
    return code;
  }
}

export interface TestContext {
  app: INestApplication;
  mailer: MemoryMailer;
  admin: DbHandle;
  /** The real outbox worker, with the in-memory mailer. */
  worker: OutboxWorker;
  /** Runs the worker, then returns the last code emailed to this address. */
  codeFor(email: string): Promise<string>;
  close(): Promise<void>;
}

/** A fixed key for tests only. */
export const TEST_FIELD_KEY = Buffer.alloc(32, 7).toString('base64');

export async function startTestApp(overrides: Record<string, string> = {}): Promise<TestContext> {
  const mailer = new MemoryMailer();
  const config = loadConfig({
    DATABASE_URL: inject('apiUrl'),
    COOKIE_SECURE: 'false',
    NODE_ENV: 'test',
    AUTH_RATE_LIMIT: '1000',
    FIELD_ENCRYPTION_KEY: TEST_FIELD_KEY,
    // Off for most tests; second-factor.test.ts turns it on.
    SECOND_FACTOR_ROLES: '',
    SESSION_REMINDER_POLL_SECONDS: '0',
    ...overrides,
  });
  const app = await createApp(config, { logger: false });
  await app.init();
  const admin = createDb(inject('adminUrl'), { max: 2 });
  const workerDb = createDb(inject('workerUrl'), { max: 2 });
  const worker = new OutboxWorker(workerDb, createHandlers(mailer));
  return {
    app,
    mailer,
    admin,
    worker,
    codeFor: async (email) => {
      while ((await worker.runOnce()) > 0);
      return mailer.lastCodeFor(email);
    },
    close: async () => {
      await app.close();
      await admin.close();
      await workerDb.close();
    },
  };
}

/** A unique tenant with its owner. */
export async function makeTenant(ctx: TestContext, label: string) {
  const suffix = randomUUID().slice(0, 8);
  const slug = `${label}-${suffix}`;
  const ownerEmail = `owner-${suffix}@${label}.test`;
  const { organizationId, ownerUserId } = await provisionTenant(ctx.admin.db, {
    slug, name: `${label} org`, ownerEmail, reason: 'test',
  });
  return { slug, ownerEmail, organizationId, ownerUserId };
}

/** Signs in through the real code flow; the returned agent keeps the session cookie. */
export async function signIn(ctx: TestContext, email: string) {
  const agent = request.agent(ctx.app.getHttpServer());
  await agent.post('/api/v1/auth/code').send({ email }).expect(202);
  await agent.post('/api/v1/auth/verify').send({ email, code: await ctx.codeFor(email) }).expect(200);
  return agent;
}

export const uniqueEmail = (label: string) => `${label}-${randomUUID().slice(0, 8)}@example.test`;

/** The current consent text ids of an organization, as an applicant's page shows them. */
export async function consentIds(agent: { get: (url: string) => import('supertest').Test }, mine: string) {
  const texts = (await agent.get(mine).expect(200)).body.consentTexts;
  return {
    application_processing: texts.application_processing.id as string,
    program_participation: texts.program_participation.id as string,
    impact_followup: texts.impact_followup.id as string,
  };
}
