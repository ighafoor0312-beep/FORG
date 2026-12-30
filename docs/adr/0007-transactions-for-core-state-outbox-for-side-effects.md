# ADR-0007: Transactions for core state, outbox for side effects

**Status:** Proposed

## Decision

State that belongs together changes in one transaction. Emails, PDFs and exports are written to `outbox_events` in that same transaction and carried out afterwards by a worker, with handlers that are safe to run twice.

For the pilot the worker reads the outbox straight from PostgreSQL (`FOR UPDATE SKIP LOCKED`, a lease, retries with backoff). BullMQ and Redis come in only if a job type needs what PostgreSQL polling cannot give, such as heavy PDF batches or scheduled fan-out.

## Alternatives rejected

- Event-driven core: eventual consistency in enrollment and completion.
- BullMQ from day one: a second datastore to run, back up and secure, for a few hundred emails a day.

## Consequences

No half-done enrollments and no lost emails when the provider is down. Delivery is at least once: a worker that crashes after sending but before recording it will send again, which for a sign-in code is harmless. A separate database role (`foroz_worker`) is the only one that can read the outbox.
