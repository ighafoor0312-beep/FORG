# Backups and restore

Policy (from the architecture document): point-in-time recovery for 7 days, encrypted daily snapshots kept 30 days, and a restore drill to a scratch database monthly and before go-live.

## What a managed database must provide

- Point-in-time recovery with at least 7 days of retention.
- Daily snapshots kept 30 days, encrypted at rest.
- Backups in the same legal region as the database.

The field-encryption key (`FIELD_ENCRYPTION_KEY`) is **not** in the backups, by design: a stolen backup does not reveal phone numbers or application answers. That also means a backup is only useful with the key, so keep a copy of the key in a separate safe place (for example a password manager that two named people can open).

## Restore drill

### Locally (proves the procedure and the checks)

```
pnpm build
node scripts/restore-drill.mjs
```

It runs a full point-in-time recovery on throwaway clusters and prints a table of checks. Last run (30 Dec 2026): all checks passed, and the restore took 0.3 s for a small database.

| Check | Why |
| --- | --- |
| WAL archived through the disaster | Continuous archiving works |
| All migrations present | The schema came back whole |
| Data from before the backup restored | The base backup is complete |
| Data written after the backup replayed from WAL | Point-in-time recovery works, not just snapshots |
| Disaster not replayed | Recovery stopped at the chosen time |
| Row-level security on every tenant table | Tenant isolation survived the restore |
| API login works, sees nothing without a tenant, sees its tenant's rows | Roles, passwords and policies came back |
| Encrypted fields decrypt with the key, and not without it | The key is needed and sufficient |

### On the hosting platform (monthly, and before go-live)

1. Restore the production database to a new scratch instance at a chosen time (the platform's "restore to point in time").
2. Point a copy of the API at it (with the production `FIELD_ENCRYPTION_KEY`), on a private network.
3. Check by hand, as in the table above: migrations count, a recent application and enrollment are there, a staff page and a participant page load, a phone number shows correctly.
4. Note the time from starting the restore to the checks passing. That is the real recovery time; record it here.
5. Delete the scratch instance.

| Date | Restored to | Time to restore | Checked by | Result |
| --- | --- | --- | --- | --- |
| | | | | |

## If data is lost or damaged

1. Stop the worker first, so no emails go out from a damaged state.
2. Note the time just before the damage (the audit log shows who did what and when).
3. Restore to that time into a new instance; check it as above.
4. Point the API at the restored instance; start the worker.
5. Anything written after that time is gone: tell the affected program managers what to re-enter.
