import { outboxEvents } from '@foroz/db';
import type { Locale } from '@foroz/contracts';

/** Every event type the worker knows how to handle, with its payload. */
export interface OutboxEventMap {
  'email.sign_in_code': { to: string; code: string; locale: Locale; expiresAt: string };
  'email.application_received': { to: string; locale: Locale; name: string; programName: string; organizationName: string };
  'email.decision_released': {
    to: string; locale: Locale; name: string; outcome: 'selected' | 'waitlisted' | 'rejected';
    programName: string; organizationName: string; orgSlug: string; programId: string; expiresAt: string | null; timezone: string;
  };
  'email.enrollment_welcome': {
    to: string; locale: Locale; name: string; programName: string; organizationName: string;
    orgSlug: string; programId: string; cohortName: string | null; startsOn: string | null;
  };
  /** startsAt is an ISO instant; the worker writes it in the reader's language and the program's zone. */
  'email.session_reminder': {
    to: string; locale: Locale; name: string; title: string; programName: string; organizationName: string;
    startsAt: string; durationMinutes: number; timezone: string; location: string;
  };
  'email.session_changed': {
    to: string; locale: Locale; name: string; change: 'cancelled' | 'moved' | 'restored'; title: string; programName: string;
    organizationName: string; startsAt: string; previousStartsAt: string | null; durationMinutes: number; timezone: string; location: string;
  };
  'email.certificate_issued': { to: string; locale: Locale; name: string; programName: string; organizationName: string; code: string };
  'email.certificate_revoked': { to: string; locale: Locale; name: string; programName: string; organizationName: string; code: string };
  'email.review_assigned': { to: string; locale: Locale; programName: string; label: string; orgSlug: string; applicationId: string };
}
export type OutboxEventType = keyof OutboxEventMap;

/** Payload fields replaced once an event is finished, so secrets do not stay in the database. */
export const SENSITIVE_TYPES: ReadonlySet<OutboxEventType> = new Set(['email.sign_in_code']);

/** Anything with Drizzle's insert(): the db or a transaction. */
type Inserter = { insert: (table: typeof outboxEvents) => { values: (v: typeof outboxEvents.$inferInsert) => PromiseLike<unknown> } };

/** Queue a side effect. Call it inside the same transaction as the state change it belongs to. */
export async function enqueue<T extends OutboxEventType>(
  db: Inserter,
  type: T,
  payload: OutboxEventMap[T],
  organizationId?: string,
) {
  await db.insert(outboxEvents).values({ type, payload, organizationId });
}
