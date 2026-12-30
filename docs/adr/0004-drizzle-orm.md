# ADR-0004: Drizzle ORM

**Status:** Proposed

## Decision

Drizzle with node-postgres; tenant set per transaction with set_config(..., true).

## Alternative rejected

Prisma: awkward with RLS and transaction-scoped settings behind a pooler.

## Consequences

SQL-like queries; migrations generated as plain SQL and reviewed in pull requests.
