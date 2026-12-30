// Performance budget check (System Architecture Document: participant routes load under
// 150 KB of compressed JavaScript, with Largest Contentful Paint under 3 s on a simulated
// slow 3G connection and a mid-range Android phone).
//
// Run after `next build`:  pnpm --filter @foroz/web lighthouse
// Starts `next start` on PORT (default 3100), or set LIGHTHOUSE_URL to test a running app.
// HTML reports are written to apps/web/.lighthouse/. Needs Chrome or Chromium (CHROME_PATH
// if it is not found by itself).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

/**
 * Routes to check. Add each participant route here as it is built, once CI can serve
 * it (pages that need the API need the API running). LIGHTHOUSE_ROUTES (comma-separated)
 * replaces the list, e.g. to check public program pages locally.
 */
const ROUTES = process.env.LIGHTHOUSE_ROUTES?.split(',').map((r) => r.trim()).filter(Boolean)
  ?? ['/en/sign-in', '/fa-AF/sign-in'];

const BUDGET = {
  scriptKb: 150, // compressed (transferred) JavaScript per page load
  lcpMs: 3000,
  accessibility: 0.9, // Lighthouse accessibility score, 0–1
};
const RUNS = 3; // per route; the median is compared with the budget

// Slow 3G as Chrome DevTools defines it (400 ms round trip, 400 Kbps), with Lighthouse's
// mid-range phone CPU (4x slowdown) and screen (Moto G Power). Lighthouse simulates the
// throttling from an unthrottled load, so results are stable from run to run.
const config = {
  extends: 'lighthouse:default',
  settings: {
    onlyCategories: ['performance', 'accessibility'],
    formFactor: 'mobile',
    throttlingMethod: 'simulate',
    throttling: { rttMs: 400, throughputKbps: 400, cpuSlowdownMultiplier: 4 },
  },
};

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(webDir, '.lighthouse');

async function startServer() {
  if (process.env.LIGHTHOUSE_URL) return { base: process.env.LIGHTHOUSE_URL.replace(/\/$/, ''), stop: () => {} };
  const port = process.env.PORT ?? '3100';
  const base = `http://localhost:${port}`;
  const next = path.join(webDir, 'node_modules/next/dist/bin/next');
  const child = spawn(process.execPath, [next, 'start', '--port', port], {
    cwd: webDir,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const stop = () => child.kill('SIGTERM');
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error('next start exited; run `next build` first');
    try {
      await fetch(`${base}${ROUTES[0]}`, { redirect: 'manual' });
      return { base, stop };
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  stop();
  throw new Error(`next start did not answer on ${base} within 30 s`);
}

function measure(lhr) {
  const requests = lhr.audits['network-requests'].details?.items ?? [];
  const scriptBytes = requests
    .filter((r) => r.resourceType === 'Script')
    .reduce((sum, r) => sum + (r.transferSize ?? 0), 0);
  return {
    scriptKb: scriptBytes / 1024,
    lcpMs: lhr.audits['largest-contentful-paint'].numericValue,
    accessibility: lhr.categories.accessibility.score,
    performance: lhr.categories.performance.score,
  };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const { base, stop } = await startServer();
const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'] });
fs.mkdirSync(outDir, { recursive: true });
const failures = [];
const rows = [];
try {
  for (const route of ROUTES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const result = await lighthouse(`${base}${route}`, { port: chrome.port, output: 'html', logLevel: 'error' }, config);
      if (!result) throw new Error(`Lighthouse returned nothing for ${route}`);
      if (result.lhr.runtimeError) throw new Error(`${route}: ${result.lhr.runtimeError.message}`);
      runs.push(measure(result.lhr));
      if (i === 0) fs.writeFileSync(path.join(outDir, `${route.slice(1).replaceAll('/', '_')}.html`), result.report);
    }
    const m = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))]));
    rows.push({ route, ...m });
    if (m.scriptKb > BUDGET.scriptKb) failures.push(`${route}: ${m.scriptKb.toFixed(1)} KB of JavaScript (budget ${BUDGET.scriptKb} KB)`);
    if (m.lcpMs > BUDGET.lcpMs) failures.push(`${route}: LCP ${Math.round(m.lcpMs)} ms (budget ${BUDGET.lcpMs} ms)`);
    if (m.accessibility < BUDGET.accessibility) failures.push(`${route}: accessibility ${m.accessibility} (budget ${BUDGET.accessibility})`);
  }
} finally {
  await chrome.kill();
  stop();
}

console.log(`Median of ${RUNS} runs, simulated slow 3G (400 ms RTT, 400 Kbps), 4x CPU slowdown, mobile:`);
console.table(
  Object.fromEntries(
    rows.map((r) => [
      r.route,
      {
        'JS (KB)': `${r.scriptKb.toFixed(1)} / ${BUDGET.scriptKb}`,
        'LCP (ms)': `${Math.round(r.lcpMs)} / ${BUDGET.lcpMs}`,
        Accessibility: `${r.accessibility} / ${BUDGET.accessibility}`,
        Performance: r.performance,
      },
    ]),
  ),
);
console.log(`Reports: ${path.relative(process.cwd(), outDir) || '.'}/`);
if (failures.length) {
  console.error(`Over budget:\n${failures.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
