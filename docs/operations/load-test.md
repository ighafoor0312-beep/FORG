# Load test

`scripts/load-test.mjs` runs many simulated people at once, each repeating a mix weighted like a deadline week: the public program page, the participant portal, certificate checks, staff pages, the program report and attendance saves (a write). Each simulated person has their own address, as behind the production proxy.

```
WEB_URL=... API_URL=... ORG=... PROGRAM=... SESSION=... ENROLLMENT=... CERT=... \
OWNER_COOKIE=... PARTICIPANT_COOKIE=... \
node scripts/load-test.mjs --users 300 --seconds 120 --think-ms 5000
```

Pass: no failed requests, and the 95th percentile under 800 ms for every kind of request. Run it against staging, never production (it writes attendance).

## Results, 30 Dec 2026 (one laptop, 8 cores: one web, one API process, local database)

**300 people active at once, a click every 5 seconds on average: PASS.**

| Request | Per second | p50 | p95 | p99 | Errors |
| --- | --- | --- | --- | --- | --- |
| Public program page (Dari) | 16.4 | 47 ms | 241 ms | 348 ms | 0 |
| Participant portal | 11.0 | 60 ms | 262 ms | 381 ms | 0 |
| API: participant programs | 8.1 | 24 ms | 51 ms | 75 ms | 0 |
| API: certificate check | 5.7 | 4 ms | 12 ms | 16 ms | 0 |
| Staff completion page | 5.6 | 69 ms | 243 ms | 379 ms | 0 |
| API: program report | 2.7 | 25 ms | 55 ms | 76 ms | 0 |
| API: save attendance (write) | 5.6 | 26 ms | 54 ms | 68 ms | 0 |

7,123 requests in about 2 minutes (55 a second).

**Stress, 50 people clicking without pause:** 89 requests a second, no errors. The API stayed fast (p95 under 420 ms); pages rendered by the single web process reached p95 1.3–1.5 s. A page costs about 20 ms to render, so one web process handles about 50 pages a second. Hence two or more web processes in production (`deployment.md`).

## What the test found and fixed

- When the API turned requests away for being too many (429), pages showed "not found". They now show a "busy, try again" page in the person's language.
