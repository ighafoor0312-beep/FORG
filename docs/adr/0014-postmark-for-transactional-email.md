# ADR-0014: Postmark for transactional email

**Status:** Proposed

## Decision

Send transactional email (sign-in codes first) through Postmark's transactional stream, from `no-reply@foroz.me`, via the outbox worker. Plain-text messages in the person's language, with open and link tracking off. Behind a small `Mailer` interface, so the provider can change without touching the rest of the code.

## Alternatives rejected

- Amazon SES: cheaper at volume and a good choice if FOROZ hosts on AWS, but it starts in a sandbox and needs more setup to reach the inbox reliably.
- The domain's own mailbox over SMTP: poor deliverability and no bounce handling.

## Consequences

Sign-in depends on Postmark. Messages it rejects permanently (bad address, hard bounce, spam complaint) are recorded and not retried. Going live needs a Postmark account and DNS records on foroz.me (see docs/operations/email.md).
