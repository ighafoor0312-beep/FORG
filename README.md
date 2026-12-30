# FOROZ Platform

Multi-tenant platform for running organizations and their educational programs. The pilot builds the **Program Workspace** first. The design is in the System Architecture Document (Claude Doc), and the decisions are in [docs/adr](docs/adr/README.md).

## Status: Phase 1 (Foundation) nearly done; Phase 2 (Applications and enrollment), Phase 3 (Delivery) and Phase 4 (Completion) done; Phase 5 (Pilot) in progress

Done:
- Monorepo (pnpm + Turborepo): `apps/api` (NestJS), `packages/db` (Drizzle schema and migrations), `packages/contracts` (Zod).
- Tenancy: `organization_id` on tenant tables, composite foreign keys, PostgreSQL row-level security, and an API database role that cannot bypass it.
- Passwordless sign-in with email codes, server-side sessions, an origin check for CSRF, and rate limits. Sessions end after `SESSION_IDLE_HOURS` (12) without use and in any case `SESSION_MAX_DAYS` (7) after sign-in; the cookie is renewed as the session is extended.
- Outbox worker: emails are queued in the same transaction as the change and sent by a separate process with retries. Postmark in production, sign-in emails in English, Dari or Pashto. Go-live steps: [docs/operations/email.md](docs/operations/email.md).
- Memberships and roles scoped to an organization, with permissions defined in CASL.
- Append-only audit log.
- A `provision-tenant` command for platform operators.
- Module boundaries enforced in CI (`pnpm lint:boundaries`): API modules import each other only through their `index.ts`, along the dependencies listed in `scripts/check-boundaries.mjs`; the web app cannot import the database package or the API.
- Performance budget checked in CI with Lighthouse (`pnpm --filter @foroz/web lighthouse` after a build): under 150 KB of compressed JavaScript and Largest Contentful Paint under 3 s on simulated slow 3G with a mid-range Android phone, and an accessibility score of at least 0.9. It checks the sign-in page in English and Dari for now; add participant routes to `ROUTES` in `apps/web/scripts/lighthouse.mjs` as they are built.
- Tests (Vitest, real PostgreSQL 17), including the cross-tenant suite that blocks merges, and CI.
- Web app (`apps/web`, Next.js 16): sign-in with an email code, your organizations, an organization page with its staff list. Pages render on the server and the forms submit through server actions; the browser never calls the API directly. English, plus draft Dari and Pashto with right-to-left layout.

Phase 2 so far:
- Program setup (`programs` module): staff create programs with capacity, an application window, program dates and a time zone; publish, unpublish and archive them. Owners and admins manage every program; a Program Manager manages the programs they created. Public pages at `/{locale}/p/{org}` list published programs in English, Dari and Pashto, without signing in.

- Application form builder (`applications` module): per-program questions (short answer, paragraph, one or several choices, number, date) written in English, Dari and Pashto, with a live preview in each. Each save is a new, immutable form version (`application_forms`); saving from an out-of-date version is refused, so two editors can't overwrite each other. Demographic questions are optional unless marked required with a reason, which applicants see.

- Public apply flow: applicants confirm their email with a code (no staff access comes with it), fill in the form in their language, save and come back, and submit before the deadline. Submissions are tied to the form version answered; drafts move to a newer version automatically, and submitting against an old one is refused. A confirmation email goes out in the applicant's language. The form works without JavaScript. Staff who manage the program see submitted applications; drafts stay private to the applicant.

- Review and scoring: each program has a rubric (criteria scored 0 to a maximum) and blind review, on by default, which hides applicants' names and contact details from reviewers. Managers assign reviewers per application (they are emailed); a reviewer sees only applications assigned to them, and sees other reviewers' scores only after submitting their own. Criteria lock once reviewing starts. Managers see review counts and average scores per application. Opening an application is logged.

- Decisions and offers: managers record offer, waiting list or decline per application (kept as history, with a staff-only note). Decisions stay private until a manager sends them all at once; sending refuses to offer more places than the program has. Applicants are emailed in their language and accept or decline on the apply page before a deadline. Declined, expired or withdrawn offers free their place for someone on the waiting list. Blind review ends once a decision is made.

- Consent records (`consents` module): consent per purpose (processing the application, taking part, follow-up about impact), recorded against the exact text version and language the person saw. Each organization starts with the platform's texts in English, Dari and Pashto; owners and admins publish new versions, and earlier agreements keep the version they agreed to. Submitting needs consent to processing, accepting an offer needs consent to take part, and follow-up is optional and can be given or withdrawn later. Withdrawing consent to processing withdraws the application, erases its answers and contact details, and deletes its reviews; withdrawing consent to take part frees the place. The API can only fill in when a consent was withdrawn, never rewrite it, and the audit log records consent without personal data.

- Cohorts and enrollment (`programs` owns cohorts, new `enrollment` module): managers add cohorts to a program (name, places, dates) and choose each cohort's instructors and mentors from the staff. Accepting an offer enrolls the participant and places them in the cohort with the most free places, in the same transaction; if every cohort is full they wait under "Not in a cohort" until a manager moves them. A welcome email goes out in the participant's language, and the apply page shows their group and its dates. Instructors and mentors see only the participants of their own cohorts. Withdrawing consent to take part ends the enrollment; withdrawing consent to processing also erases the participant's name from it. Every status and cohort change is kept as history the API cannot rewrite. Staff screen: `/{locale}/o/{org}/programs/{id}/cohorts` (works without JavaScript).

Phase 2 is done.

Phase 3 (delivery) so far:
- Class sessions and attendance (`enrollment` module): a cohort's instructors and mentors, the program's managers and admins schedule sessions (start time entered in the program's time zone, length, room or meeting link, notes) and cancel them; cancelled sessions stay listed and are never deleted. Attendance (present, late, absent, excused) is taken once a session has started, for the cohort's participants, and can be corrected; people who moved to another cohort keep their past records. Every change is in the audit log without names. Staff screens: `/{locale}/o/{org}/programs/{id}/cohorts/{cohortId}` and its sessions, without JavaScript.

- Courses and progress: a program's managers list its courses (title in up to three languages, link to where it is taken, due date, required or optional; archived, never deleted). Staff record progress, which counts at once; participants send their own updates from their application page, which count once a cohort instructor or mentor or a program manager accepts them; a turned-down update tells the participant why. Progress records are never rewritten, so the full history stays. Staff screens: a cohort's progress grid and each participant's page.

- Participant portal (`/{locale}/me`, linked as "My programs"): everything a person applied to or takes part in, in any organization. For each program: their group, the next sessions with a join link (cancelled ones marked), their attendance, required courses completed, past sessions with their own attendance, and offers waiting for an answer. People who are not staff anywhere land here after signing in. The cross-organization list comes from one narrow database function, `my_participation()`, which returns only the signed-in person's own rows; everything else is read inside each organization's own tenant.

- Session reminders: participants get an email a day before each session (time in the program's zone, join link or room, link to their programs), in the language they accepted their place in. When a session still ahead is cancelled, moved to a new time or put back on, they are told, and a moved session is reminded again at its new time. Each API process checks every `SESSION_REMINDER_POLL_SECONDS` (60; 0 turns it off); a session is locked and marked in the same transaction that queues its emails, so running several processes never sends a reminder twice. The emails go through the outbox like all others.

Phase 3 is done.

Phase 4 (completion):

- Completion rules per program: a minimum attendance (present or late, out of sessions marked present, late or absent; excused absences don't count either way) and whether all required courses must be completed and verified. The completion page shows each participant against the rules. Cohort staff see their own participants; only the program's managers decide.
- Deciding: "completed" or "did not complete" ends the enrollment. Completing someone who doesn't meet the rules needs a written reason. Every decision is audited with the numbers it was based on.
- Certificates: completing issues a certificate with a 12-character code (no look-alike characters) and emails it to the participant in their language. The holder sees it in their programs and can print it or save it as a PDF; it is laid out in Dari and Pashto right to left. Managers can withdraw a certificate with a reason (audited; the holder is emailed that it no longer counts, without the reason) and issue a new one. A program can name who signs its certificates (name and title, under a signature line); each certificate keeps the signer it was issued with. The app's database role can't change or delete a certificate's code, holder or dates.
- Public check at `/{locale}/verify`: anyone with a code sees whether it's valid or withdrawn, the program, the organization and the date. The holder's name is shown only if they turn that on (off by default). Codes are matched however they're typed. Checks are rate-limited per address (`VERIFY_RATE_LIMIT`, 20 a minute), and a narrow database function returns only those fields. When someone withdraws consent and their details are erased, the name on their certificates is erased too.
- Program report: how many people started an application, submitted, were selected, offered a place, accepted, enrolled, completed and hold a valid certificate, with the counts behind each step and by group. Managers can download the participants as CSV (UTF-8, opens in spreadsheets with Dari and Pashto intact; cells that look like formulas are defused). Each download is audited.

Phase 4 is done.

Phase 5 (pilot readiness) so far, details in `docs/operations/`:

- Security review (`security-review.md`): phone numbers and application answers are now encrypted with a key kept outside the database (`FIELD_ENCRYPTION_KEY`; `pnpm --filter @foroz/api encrypt-fields` encrypts older rows); strict Content-Security-Policy and HSTS on the web app; visitors can no longer fake their address to get past rate limits; no personal data in error logs; production refuses insecure settings; `GET /api/v1/health`.
- Load test (`load-test.md`, `pnpm load-test`): 300 people active at once with no errors and p95 under 270 ms on one laptop. A "busy, try again" page replaces the "not found" that a busy API used to cause.
- Restore drill (`backups-and-restore.md`, `pnpm restore-drill`): a full point-in-time recovery on throwaway clusters, with checks that data, tenant isolation, roles and encrypted fields come back.
- Deployment requirements (`deployment.md`): processes, reverse proxy, settings and secrets, first deploy.

- Two-step sign-in for organization owners, admins and program managers (ADR-005): an authenticator app (QR code to set up) plus one-time recovery codes, enforced by the API for every request to the organization; `SECOND_FACTOR_ROLES` sets which roles; `reset-second-factor` for a lost phone.

- Staging on DigitalOcean (Frankfurt): one `Dockerfile` for every part, the App Platform spec in `.do/app.yaml` (web public; API private; worker; migrations before each deploy), managed PostgreSQL verified against its own CA (`DATABASE_CA_CERT`). Steps in [docs/operations/staging-digitalocean.md](docs/operations/staging-digitalocean.md).

Still open for go-live: an outside security test, and the hosting and pilot-program decisions that only FOROZ can make.

Still open in Phase 1: Google sign-in, two-factor for admins, and a native-speaker review of the Dari and Pashto text (screens and emails).

## Run locally

Needs Node 22+ and pnpm. Docker is optional.

```bash
pnpm install
cp .env.example .env
pnpm turbo run build
pnpm db:dev            # terminal 1: local PostgreSQL 17 on :54329 (or: docker compose up)
pnpm provision-tenant --slug foroz --name "FOROZ" --owner-email you@example.org --reason "local dev"
pnpm dev               # terminal 2: API on http://localhost:3001/api/v1
pnpm dev:worker        # terminal 3: outbox worker (sends the emails)
cp apps/web/.env.example apps/web/.env.local
pnpm dev:web           # terminal 4: web app on http://localhost:3000
```

In development (`MAIL_PROVIDER=console`), emails are printed in the worker log instead of being sent. Open http://localhost:3000, enter the owner's email and type the code from the worker log. You can also test the API directly:

```bash
curl -X POST localhost:3001/api/v1/auth/code -H 'content-type: application/json' -d '{"email":"you@example.org"}'
curl -c jar -X POST localhost:3001/api/v1/auth/verify -H 'content-type: application/json' -d '{"email":"you@example.org","code":"<from worker log>"}'
curl -b jar localhost:3001/api/v1/o/foroz/members
```

## Test

```bash
pnpm lint:boundaries
pnpm turbo run typecheck test
pnpm turbo run build --filter=@foroz/web && pnpm --filter @foroz/web lighthouse   # needs Chrome or Chromium (set CHROME_PATH if not found)
```

## Database roles

| Role | Used by | Can |
| --- | --- | --- |
| `postgres` (owner) | migrations, `provision-tenant` | everything; never used to serve requests |
| `foroz_app` (group) | inherited by the API's login role | read and write tenant data, only inside RLS; insert-only on the audit log |
| `foroz_api` (login) | the API | member of `foroz_app`; its password is a deployment secret (the dev one is in `.env.example`) |
| `foroz_worker` (group) | inherited by the worker's login role | read, update and delete the outbox; nothing else. The API's role can only add to the outbox |
| `foroz_worker_login` (login) | the outbox worker | member of `foroz_worker`; password is a deployment secret |
