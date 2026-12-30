#!/usr/bin/env node
/**
 * Load test: many simulated users at once, each repeating a mix of requests,
 * reporting throughput and latency percentiles per request type. No dependencies.
 *
 *   node scripts/load-test.mjs --users 300 --seconds 120 --think-ms 5000
 *
 * --think-ms is the average pause between one user's requests (people read pages);
 * 0 means no pause, a stress test of raw throughput.
 *
 * Settings come from the environment (all required except the URLs):
 *   WEB_URL (http://localhost:3000)   API_URL (http://localhost:3001/api/v1)
 *   ORG, PROGRAM            a tenant slug and one of its programs, open for applications
 *   SESSION, ENROLLMENT     a held class session and a participant in its cohort (attendance writes)
 *   CERT                    a certificate code
 *   OWNER_COOKIE, PARTICIPANT_COOKIE   foroz_session values for a program manager and a participant
 *
 * Run it against a staging copy, never production: it writes attendance. Each simulated
 * user sends its own X-Forwarded-For address, as a reverse proxy would for real visitors,
 * so the API's per-address limits apply per user (VERIFY_RATE_LIMIT is 20 a minute: raise
 * it on the target for the run, or certificate checks turn into 429s).
 */
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: { users: { type: 'string', default: '50' }, seconds: { type: 'string', default: '60' }, 'p95-ms': { type: 'string', default: '800' }, 'think-ms': { type: 'string', default: '0' } },
});
const env = (k, d) => {
  const v = process.env[k] ?? d;
  if (v === undefined) { console.error(`Set ${k}`); process.exit(2); }
  return v;
};
const WEB = env('WEB_URL', 'http://localhost:3000');
const API = env('API_URL', 'http://localhost:3001/api/v1');
const [ORG, PROGRAM, SESSION, ENROLLMENT, CERT] = ['ORG', 'PROGRAM', 'SESSION', 'ENROLLMENT', 'CERT'].map((k) => env(k));
const owner = { cookie: `foroz_session=${env('OWNER_COOKIE')}` };
const participant = { cookie: `foroz_session=${env('PARTICIPANT_COOKIE')}` };

/** The mix, weighted roughly like a deadline week: mostly applicants and participants. */
const SCENARIOS = [
  { name: 'web: public program page (fa-AF)', weight: 30, req: () => [`${WEB}/fa-AF/p/${ORG}/${PROGRAM}`, {}] },
  { name: 'web: participant portal', weight: 20, req: () => [`${WEB}/fa-AF/me`, { headers: participant }] },
  { name: 'api: participant programs', weight: 15, req: () => [`${API}/me/programs`, { headers: participant }] },
  { name: 'api: certificate check', weight: 10, req: () => [`${API}/public/certificates/${CERT}`, {}] },
  { name: 'web: staff completion page', weight: 10, req: () => [`${WEB}/en/o/${ORG}/programs/${PROGRAM}/completion`, { headers: owner }] },
  { name: 'api: program report', weight: 5, req: () => [`${API}/o/${ORG}/programs/${PROGRAM}/report`, { headers: owner }] },
  {
    name: 'api: save attendance (write)', weight: 10,
    req: () => [`${API}/o/${ORG}/class-sessions/${SESSION}/attendance`, {
      method: 'PUT',
      headers: { ...owner, 'content-type': 'application/json' }, // as the web server sends it: no Origin
      body: JSON.stringify({ records: [{ enrollmentId: ENROLLMENT, status: 'late' }] }),
    }],
  },
];
const total = SCENARIOS.reduce((n, s) => n + s.weight, 0);
const pick = () => {
  let r = Math.random() * total;
  return SCENARIOS.find((s) => (r -= s.weight) < 0) ?? SCENARIOS[0];
};

const stats = new Map(SCENARIOS.map((s) => [s.name, { times: [], errors: 0, statuses: {} }]));
const users = Number(args.users);
const until = Date.now() + Number(args.seconds) * 1000;
const think = Number(args['think-ms']);
const pause = () => (think > 0 ? new Promise((r) => setTimeout(r, Math.random() * 2 * think)) : null);

async function user(i) {
  const address = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
  await new Promise((r) => setTimeout(r, Math.random() * think)); // don't all start at once
  while (Date.now() < until) {
    const s = pick();
    const [url, base] = s.req();
    const init = { ...base, headers: { ...base.headers, 'x-forwarded-for': address } };
    const st = stats.get(s.name);
    const t0 = performance.now();
    try {
      const res = await fetch(url, { ...init, redirect: 'manual' });
      await res.arrayBuffer();
      st.times.push(performance.now() - t0);
      st.statuses[res.status] = (st.statuses[res.status] ?? 0) + 1;
      if (res.status >= 300) st.errors++; // every request in the mix should succeed outright
    } catch {
      st.errors++;
      st.statuses.network = (st.statuses.network ?? 0) + 1;
    }
    await pause();
  }
}

const started = Date.now();
console.log(`${users} users (think ${think} ms) for ${args.seconds}s against ${WEB} and ${API}…`);
await Promise.all(Array.from({ length: users }, (_, i) => user(i + 1)));
const secs = (Date.now() - started) / 1000;

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN);
const limit = Number(args['p95-ms']);
let failed = false;
const rows = [...stats].map(([name, st]) => {
  const t = st.times.sort((a, b) => a - b);
  const p95 = pct(t, 95);
  const ok = st.errors === 0 && p95 <= limit;
  if (!ok) failed = true;
  return {
    request: name, count: t.length + (st.statuses.network ?? 0), 'per sec': +(t.length / secs).toFixed(1),
    'p50 ms': Math.round(pct(t, 50)), 'p95 ms': Math.round(p95), 'p99 ms': Math.round(pct(t, 99)), 'max ms': Math.round(t.at(-1) ?? NaN),
    errors: st.errors, statuses: Object.entries(st.statuses).map(([k, v]) => `${k}×${v}`).join(' '), ok: ok ? 'yes' : 'NO',
  };
});
console.table(rows);
const all = rows.reduce((n, r) => n + r.count, 0);
console.log(`${all} requests in ${secs.toFixed(0)}s (${(all / secs).toFixed(0)}/s). Pass: no errors and p95 ≤ ${limit} ms for every request type.`);
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
