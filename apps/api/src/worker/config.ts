import { z } from 'zod';
import { ConsoleMailer, PostmarkMailer, type Mailer } from '../mail/index.js';

const Env = z
  .object({
    NODE_ENV: z.string().default('development'),
    /** Login role that is a member of foroz_worker (not the API's role). */
    DATABASE_WORKER_URL: z.url(),
    MAIL_PROVIDER: z.enum(['console', 'postmark']).default('console'),
    POSTMARK_SERVER_TOKEN: z.string().optional(),
    POSTMARK_MESSAGE_STREAM: z.string().default('outbound'),
    MAIL_FROM: z.string().default('FOROZ <no-reply@foroz.me>'),
    WORKER_POLL_MS: z.coerce.number().int().positive().default(1000),
    /** Where the web app is served, for links in emails. */
    WEB_BASE_URL: z.url().default('http://localhost:3000'),
  })
  .superRefine((env, ctx) => {
    if (env.MAIL_PROVIDER === 'postmark' && !env.POSTMARK_SERVER_TOKEN) {
      ctx.addIssue({ code: 'custom', path: ['POSTMARK_SERVER_TOKEN'], message: 'Required when MAIL_PROVIDER=postmark' });
    }
    if (env.NODE_ENV === 'production' && env.MAIL_PROVIDER === 'console') {
      ctx.addIssue({ code: 'custom', path: ['MAIL_PROVIDER'], message: 'The console mailer would print sign-in codes to the log; set a real provider in production' });
    }
  });

export type WorkerConfig = z.infer<typeof Env>;

export const loadWorkerConfig = (env: NodeJS.ProcessEnv = process.env): WorkerConfig => Env.parse(env);

export function createMailer(config: WorkerConfig): Mailer {
  if (config.MAIL_PROVIDER === 'postmark') {
    return new PostmarkMailer({
      serverToken: config.POSTMARK_SERVER_TOKEN!,
      from: config.MAIL_FROM,
      messageStream: config.POSTMARK_MESSAGE_STREAM,
    });
  }
  return new ConsoleMailer();
}
