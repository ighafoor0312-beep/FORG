# Deployment requirements

What production needs from the hosting platform. The hosting region and the data controller are still open questions for FOROZ leadership (see the architecture document); nothing here depends on that choice.

## Processes

| Process | Command | Instances | Notes |
| --- | --- | --- | --- |
| Web (Next.js) | `next start` in `apps/web` | 2 or more | One process renders about 50 pages a second before it slows down (see `load-test.md`). Two give headroom and survive one failing. |
| API (NestJS) | `node dist/main.js` in `apps/api` | 2 | Fast; two for redundancy. Session reminders are safe with several processes. |
| Worker | `node dist/worker/main.js` in `apps/api` | 1 (2 is safe) | Sends email from the outbox. |
| PostgreSQL 17 | managed | 1 primary | Point-in-time recovery on; see `backups-and-restore.md`. |

Only the web app is public. The API listens on a private network and is reached only by the web app.

## Reverse proxy (required)

Put the web app behind the platform's load balancer or a reverse proxy that:

- terminates HTTPS (TLS 1.2 or newer) and redirects HTTP to HTTPS;
- **sets `X-Forwarded-For`** to the visitor's address, appending to anything the visitor sent. The web app passes only the last entry to the API, which uses it for its per-address limits (sign-in codes, certificate checks). Without such a proxy, every visitor looks like the same address and they share one limit;
- forwards the `Host` header unchanged.

## Settings and secrets

Secrets go in the platform's secret store, never in git or the database.

| Setting | Where | Value |
| --- | --- | --- |
| `NODE_ENV` | all | `production` (the API refuses insecure cookies and http origins; the worker refuses the console mailer) |
| `DATABASE_URL` | API | login role in `foroz_app`, **secret** password |
| `DATABASE_WORKER_URL` | worker | login role in `foroz_worker`, **secret** password |
| `DATABASE_ADMIN_URL` | migrations and operator commands only | table owner; never given to the running API |
| `FIELD_ENCRYPTION_KEY` | API | **secret**: `openssl rand -base64 32`. Encrypts phone numbers and application answers. Keep a copy somewhere safe outside the platform: without it that data cannot be read, including from backups. |
| `ALLOWED_ORIGINS` | API | the web app's https origin |
| `API_INTERNAL_URL` | web | the API's private URL, ending `/api/v1` |
| `WEB_BASE_URL` | worker, web | the public https URL, for links in emails and on certificates |
| `COOKIE_SECURE` | API, web | `true` (the default) |
| `MAIL_PROVIDER`, `POSTMARK_SERVER_TOKEN`, `MAIL_FROM` | worker | see `email.md` |
| `AUTH_RATE_LIMIT`, `VERIFY_RATE_LIMIT` | API | defaults 10 and 20 per address per minute |
| `SECOND_FACTOR_ROLES` | API | roles that must use two-step sign-in; default `org_owner,org_admin,program_manager` |

## First deploy

1. Create the database, then run migrations with `DATABASE_ADMIN_URL`: `pnpm db:migrate`.
2. Create the two login roles with secret passwords (`create role ... login nobypassrls password '...'; grant foroz_app to ...;` and the same for `foroz_worker`).
3. Provision the pilot tenant: `pnpm --filter @foroz/api provision-tenant -- --slug foroz --name "FOROZ" --owner-email <owner> --reason "Pilot tenant"`.
4. Start the processes; check `/api/v1/health` (from the private network) and the web app's home page.
5. Run the restore drill against the first backup (see `backups-and-restore.md`) before real applicants arrive.

For the DigitalOcean staging setup, step by step, see [staging-digitalocean.md](staging-digitalocean.md).

## Two-step sign-in: lost phone

Owners, admins and program managers sign in with an email code and then a code from an authenticator app. Someone who lost both their phone and their recovery codes asks an operator, who first confirms it is really them through another channel (a call, or their program lead), then runs:

```
pnpm --filter @foroz/api reset-second-factor -- --email <their email> --reason "<who asked, how it was confirmed>"
```

It removes their app, signs them out everywhere and writes an audit entry in each of their organizations. At their next sign-in they set up a new app.

## Upgrading a database that has data from before field encryption

Run once, after deploying with `FIELD_ENCRYPTION_KEY` set: `pnpm --filter @foroz/api encrypt-fields` (with `DATABASE_ADMIN_URL` and the same key). It is safe to run again.
