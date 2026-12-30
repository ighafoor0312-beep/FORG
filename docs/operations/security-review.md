# Security review before the pilot

Reviewed 30 Dec 2026 against the threat model in the architecture document. A review by someone outside the team is still recommended before go-live (see "Still open").

## What was checked and holds

| Area | How it is protected | Evidence |
| --- | --- | --- |
| Tenant isolation | `organization_id` on every tenant table, checked in every query and by row-level security as a second layer; composite foreign keys | `rls.test.ts`, `cross-tenant.test.ts` (every route answers 404 for another tenant's ids) |
| Permissions | Roles on scopes (organization, program, cohort) enforced with CASL; staff of a cohort see only their cohort | `permissions.test.ts` and each feature's tests |
| Sign-in | Email codes: 6 digits, 10 minutes, 5 tries, hashed at rest, at most a few per email per window and per address per minute; never reveals whether an account exists | `auth.test.ts` |
| Sessions | Random tokens, only a hash stored; HttpOnly, Secure, SameSite=Lax cookies; idle and absolute expiry; sign-out ends the session on the server | `auth.test.ts` |
| CSRF | SameSite=Lax cookies; the API refuses state-changing requests from other origins; Next.js server actions check the origin | origin guard tests |
| Injection | Parameterized SQL only (Drizzle); no raw HTML rendering; links people enter must be http(s); CSV cells that look like formulas are defused | code search; `completion.test.ts` |
| Public certificate check | Narrow database function returning only the needed fields; name only if the holder opts in; rate-limited per address | `completion.test.ts` |
| Errors | Problem-details responses; unexpected errors never leak internals | |
| Dependencies | `pnpm audit --prod`: no known vulnerabilities | |
| Secrets | Not in git; production refuses the console mailer | |

## Found and fixed in this review

| # | Finding | Risk | Fix |
| --- | --- | --- | --- |
| 1 | Phone numbers and application answers were stored in plain text, though the architecture document requires application-level encryption | A stolen database or backup would expose them | AES-256-GCM with a key outside the database, bound to the organization; `encrypt-fields` command for existing rows. Tests check the database holds only ciphertext |
| 2 | The web app passed the visitor's own `X-Forwarded-For` to the API | Anyone could fake their address and get past per-address limits on sign-in codes and certificate checks | Only the last entry (added by our proxy) is passed on; proxy requirement written in `deployment.md` |
| 3 | No Content-Security-Policy on the web app | An injected script would run | Strict policy with a fresh nonce per request; inline event handlers are blocked (checked in a browser) |
| 4 | No HSTS on the web app | First visit could be downgraded to http | `Strict-Transport-Security` for a year when cookies are secure |
| 5 | Database errors were logged with the query's parameters | Personal data (emails, names) in logs, against the architecture document | Errors are logged with the database's message and code only; tested |
| 6 | Production could start with insecure cookies or http origins | Session theft over plain http | The API refuses to start that way |
| 7 | When the API was busy (429), pages said "not found" | People told a program does not exist on deadline day | "Busy, try again" page in the person's language |
| 8 | No health endpoint for uptime checks | Outages noticed late | `GET /api/v1/health` checks the database |
| 9 | Sign-in links to `/me/...` (from emails) lost their destination | Inconvenience | Allowed, still only paths on this site |
| 10 | No two-factor sign-in for admins (ADR-005) | A stolen email account gives access to every applicant's details | Authenticator-app codes (TOTP) required for organization owners, admins and program managers, enforced by the API on every request to the organization; 10 one-time recovery codes; codes can't be replayed; 5 wrong codes end the session; secret encrypted; operator reset command, audited. `second-factor.test.ts` |

## Still open

- **Google sign-in** (ADR-005). Not built; email codes work for everyone meanwhile.
- **Outside review.** A short penetration test by someone not on the team, against staging.
- **Styles allow inline** in the CSP (pages set widths with style attributes). Low risk: scripts stay locked down.
- **Key rotation** for `FIELD_ENCRYPTION_KEY`: values carry a version prefix so a second key can be added later; there is no rotation command yet.
