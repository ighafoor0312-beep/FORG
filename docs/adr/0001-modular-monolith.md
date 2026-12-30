# ADR-0001: Modular monolith

**Status:** Proposed

## Decision

One NestJS API and one worker from the same codebase; modules own their tables and talk through exported services.

## Alternative rejected

Microservices: too much infrastructure for 3–4 developers.

## Consequences

Simple deploys and transactions. Module boundaries must be enforced by review and a lint rule, or they erode.

Enforced by `scripts/check-boundaries.mjs` (`pnpm lint:boundaries`, run in CI): each folder in `apps/api/src` is a module with a public `index.ts`; other modules import only that file, and only along the dependencies listed in `MODULE_DEPS`, which must stay acyclic. `common/` and `config.ts` are shared and import no module. Adding a dependency means editing `MODULE_DEPS` in the same change, so it is visible in review.
