# ADR-0002: Shared schema tenancy with row-level security

**Status:** Proposed

## Decision

One database and schema; organization_id on every tenant table; composite foreign keys; PostgreSQL RLS as a second layer under application checks.

## Alternative rejected

Schema or database per tenant: harder migrations and cross-tenant reporting.

## Consequences

Isolation is tested on every pull request. The API connects as a role without BYPASSRLS; operator tools use a separate audited role.
