# ADR-0003: TypeScript monorepo: Next.js, NestJS, shared Zod contracts

**Status:** Proposed

## Decision

pnpm + Turborepo; apps/web, apps/api, packages/db, packages/contracts.

## Alternative rejected

FastAPI backend: two languages for one small team.

## Consequences

Shared types and validation between web and API. A Python AI service can be added later if justified.
