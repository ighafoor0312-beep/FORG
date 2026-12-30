import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.string().default('development'),
  DATABASE_URL: z.url(),
  PORT: z.coerce.number().int().default(3001),
  COOKIE_SECURE: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /** A session ends after this many hours without use. Each use extends it. */
  SESSION_IDLE_HOURS: z.coerce.number().positive().default(12),
  /** And in any case this many days after sign-in, however active it is. */
  SESSION_MAX_DAYS: z.coerce.number().positive().default(7),
  /** Comma-separated origins allowed to make state-changing requests with the session cookie. */
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  /** How often each API process checks for sessions due a reminder email. 0 turns reminders off. */
  SESSION_REMINDER_POLL_SECONDS: z.coerce.number().int().min(0).default(60),
  /** Sign-in code requests per IP per minute. */
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  /** Certificate checks per IP per minute. */
  VERIFY_RATE_LIMIT: z.coerce.number().int().positive().default(20),
});

export type AppConfig = z.infer<typeof Env>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return Env.parse(env);
}
