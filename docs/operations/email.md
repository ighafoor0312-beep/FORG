# Email: going live

The platform sends sign-in codes through Postmark from `no-reply@foroz.me`. Until the steps below are done, use `MAIL_PROVIDER=console`, which prints emails (and their codes) to the worker log. Never use it in production: the worker refuses to start that way.

## 1. Postmark account (FOROZ)

1. Create a Postmark account and a server named `foroz-platform`. New accounts start in test mode and can only send to addresses on the same domain as the sender until Postmark approves the account (ErrorCode 412). Request approval early; Postmark reviews it by hand.
2. Under **Sender Signatures**, add the domain `foroz.me`.
3. Copy the server's API token from **API Tokens**. It is a secret: store it in the hosting platform's secret settings, never in git.

## 2. DNS records on foroz.me (whoever manages the domain)

Postmark shows the exact values after step 1.2. Add:

| Record | Purpose |
| --- | --- |
| DKIM (TXT, `<selector>._domainkey`) | Proves the email really comes from foroz.me |
| Return-Path (CNAME, e.g. `pm-bounces`) | Bounce handling and SPF alignment |
| DMARC (TXT, `_dmarc`), if foroz.me has none | Start with `v=DMARC1; p=none;`, tighten later |

These do not affect the existing website, LMS or other email on foroz.me. If the domain already has a DMARC record, keep it; do not add a second one.

## 3. Worker settings

```
MAIL_PROVIDER=postmark
POSTMARK_SERVER_TOKEN=<secret from step 1.3>
MAIL_FROM=FOROZ <no-reply@foroz.me>
DATABASE_WORKER_URL=<login role that is a member of foroz_worker>
```

To check the settings without delivering anything, set `POSTMARK_SERVER_TOKEN=POSTMARK_API_TEST` first.

## 4. Check

Sign in with a real address on Gmail and Outlook. The email should arrive within seconds, outside the spam folder, and Postmark's activity page should show it. Then send a test from https://www.mail-tester.com and aim for 9/10 or better.

## Operating it

- Failed or stuck emails: `select type, attempts, last_error, failed_at from outbox_events where processed_at is null order by created_at desc;` (as the owner role).
- Sign-in codes are wiped from the outbox once sent or abandoned, and finished rows are deleted after 7 days.
- Run one worker or several; each email is sent once (at least once if a worker crashes mid-send).
