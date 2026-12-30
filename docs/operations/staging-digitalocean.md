# Staging on DigitalOcean

Staging is a full copy of the platform with its own database and test data only. It is where the outside security test and the pilot rehearsal happen. Nothing in it should be real applicant data.

What runs where (all in Frankfurt, `fra`):

| Part | DigitalOcean product | Notes |
|---|---|---|
| Web app | App Platform service `web`, 2 instances | the only public part |
| API | App Platform service `api`, 2 instances | private: only the web app can reach it |
| Worker (emails, reminders) | App Platform worker `worker`, 1 instance | |
| Migrations | App Platform pre-deploy job `migrate` | runs before every deploy; a failure stops the deploy |
| Database | Managed PostgreSQL 17 | daily backups and point-in-time recovery (7 days) included |

The app is described in [`.do/app.yaml`](../../.do/app.yaml); every push to `main` deploys. All parts are built from the one [`Dockerfile`](../../Dockerfile).

Rough monthly cost at list prices: about $12 per small service instance (5 of them), $5 for the worker and job sizes, $15 for the smallest database: roughly $80. Check current prices before ordering.

## One-time setup

You need a DigitalOcean account in FOROZ's name (a team, so more than one person can get in), with two-step sign-in on for everyone, and `doctl` installed and signed in.

1. **Database.** Create a PostgreSQL 17 cluster in Frankfurt, smallest size, named `foroz-staging-db`. Then:
   - Databases → the cluster → **Users & Databases**: add a database `foroz`, and two users, `foroz_api` and `foroz_worker_login`. They get no rights of their own; the migration job gives each its role.
   - **Trusted sources**: add the app (after step 3), so nothing else can connect.
   - **Overview → Download CA certificate**. Keep the file; it goes in `DATABASE_CA_CERT`.
2. **Encryption key.** Generate one and keep a copy somewhere safe outside DigitalOcean (the FOROZ password manager): without it, encrypted applicant fields can't be read, even from backups.
   ```
   openssl rand -base64 32
   ```
3. **Create the app** from the spec: `doctl apps create --spec .do/app.yaml`. Give DigitalOcean access to the GitHub repository when asked.
4. **Secrets.** In the app's **Settings**, set these, each with **Encrypt** ticked:

   | Variable | Component | Value |
   |---|---|---|
   | `DATABASE_CA_CERT` | app-level | contents of the CA certificate file |
   | `DATABASE_ADMIN_URL` | migrate | the `doadmin` connection string for database `foroz` |
   | `DATABASE_URL` | api | `foroz_api`'s connection string for database `foroz` |
   | `DATABASE_WORKER_URL` | worker | `foroz_worker_login`'s connection string |
   | `FIELD_ENCRYPTION_KEY` | api | the key from step 2 |
   | `POSTMARK_SERVER_TOKEN` | worker | see "Email" below |

   Use the cluster's direct connection (port 25060), not its connection pool.
5. **Deploy.** The first deploy creates the tables, then gives the two users their roles. Then check:
   - `https://<app>.ondigitalocean.app/healthz` and the sign-in page load;
   - the API is not reachable from outside (it has no public route);
   - the response headers include `Strict-Transport-Security` and `Content-Security-Policy`.
6. **Custom domain** (optional): add `staging.foroz.me` under Settings → Domains, then change `WEB_BASE_URL` and `ALLOWED_ORIGINS` if `${APP_URL}` no longer gives that address.

## Email

The worker refuses to start in production with the console mailer, because that would write sign-in codes to the logs. For staging, make a separate Postmark **server** called "FOROZ staging" and use its token:
- While it is in Postmark's test mode, email is only delivered to addresses on FOROZ's own verified domain: fine for testers with `@foroz.me` addresses.
- Use `POSTMARK_API_TEST` as the token if no email should be delivered at all. Testers then can't sign in, because the sign-in code never arrives.

## Operator commands (first organization, lost phone)

The operator commands need the admin connection, which only the migration job has; the API never does. Run them from an operator's own computer, with the repository checked out and built:

1. In the database's **Trusted sources**, add your current IP address.
2. Run the command with the staging values in front of it. They take precedence over anything in your local `.env`:
   ```
   DATABASE_ADMIN_URL='<doadmin connection string>' DATABASE_CA_CERT="$(cat ca-certificate.crt)" \
     pnpm --filter @foroz/api provision-tenant -- --slug foroz --name "FOROZ" --owner-email <owner address> --reason "Staging tenant"
   ```
   The same pattern works for `reset-second-factor` (see [deployment.md](deployment.md)).
3. Remove your IP address from **Trusted sources** again.

The owner sets up two-step sign-in the first time they sign in.

## Restore drill on staging

Before the pilot, run the drill from [backups-and-restore.md](backups-and-restore.md) against the managed database: **Restore from backup** to a new cluster at a time from earlier today, point a copy of the API at it, and check the row counts and that sign-in works. Write down how long it took.

## Taking staging down

Destroying the app does not delete the database. Delete the cluster separately when staging is no longer needed, and remove the staging Postmark server.
