// Enforces module boundaries (ADR-0001). Run: pnpm lint:boundaries
//
// API (apps/api/src): every top-level folder is a module. A module may import
//   - its own files,
//   - the shared kernel (common/, config.ts),
//   - another module only through that module's index.ts, and only if MODULE_DEPS allows it.
// The shared kernel may not import modules. The composition root (main.ts, bootstrap.ts,
// app.module.ts) may import any module's index.ts. Tests (apps/api/test) are not checked.
// Web (apps/web/src): talks to the API over HTTP, so it may not import @foroz/db or the API.
// Packages: never import apps; contracts imports no other workspace package.
// No relative import may leave its workspace package.
//
// To add a dependency between modules, add it to MODULE_DEPS in the same change, so a
// reviewer sees it. The allowed graph must stay acyclic.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Which modules each API module may import (through their index.ts). */
export const MODULE_DEPS = {
  access: [],
  audit: [],
  outbox: [],
  mail: [],
  identity: ['outbox'],
  tenancy: ['identity', 'access', 'audit'],
  me: ['identity'],
  portal: ['identity', 'programs', 'enrollment', 'completion'],
  reports: ['identity', 'tenancy', 'access', 'audit', 'programs', 'enrollment'],
  completion: ['identity', 'tenancy', 'access', 'audit', 'programs', 'enrollment', 'outbox'],
  programs: ['identity', 'tenancy', 'access', 'audit'],
  consents: ['identity', 'tenancy', 'access', 'audit'],
  enrollment: ['identity', 'tenancy', 'access', 'audit', 'programs', 'outbox'],
  applications: ['identity', 'tenancy', 'access', 'audit', 'programs', 'outbox', 'consents', 'enrollment', 'completion'],
  // Entry points: nothing imports them except the tests.
  worker: ['outbox', 'mail'],
  cli: [],
};
const SHARED = new Set(['common', 'config']);
const ROOT_FILES = new Set(['main', 'bootstrap', 'app.module']);

/** Workspace packages whose source is checked, and the workspace packages each may import. */
const PACKAGES = {
  'apps/api': { name: '@foroz/api', mayImport: ['@foroz/db', '@foroz/contracts'] },
  'apps/web': { name: '@foroz/web', mayImport: ['@foroz/contracts'] },
  'packages/db': { name: '@foroz/db', mayImport: [] },
  'packages/contracts': { name: '@foroz/contracts', mayImport: [] },
};

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|jsx)$/;

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return ['node_modules', 'dist', '.next'].includes(e.name) ? [] : walk(p);
    return SOURCE.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : [];
  });
}

/** Import specifiers in a source file, with line numbers. */
export function importsOf(text) {
  const stripped = text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  const found = [];
  for (const re of patterns) {
    for (const m of stripped.matchAll(re)) {
      const at = m.index + m[0].lastIndexOf(m[1]);
      found.push({ spec: m[1], line: stripped.slice(0, at).split('\n').length });
    }
  }
  return found;
}

const noExt = (p) => p.replace(/\.(d\.)?(ts|tsx|mts|cts|js|mjs|jsx)$/, '');
const workspaceName = (spec) => (spec.startsWith('@foroz/') ? spec.split('/').slice(0, 2).join('/') : null);

/** Module name and path inside it for a file under apps/api/src, e.g. ['identity', 'session.guard']. */
function apiLocation(srcDir, file) {
  const rel = noExt(path.relative(srcDir, file)).split(path.sep);
  if (rel.length === 1) return { module: SHARED.has(rel[0]) ? rel[0] : ROOT_FILES.has(rel[0]) ? '<root>' : rel[0], inner: '' };
  return { module: rel[0], inner: rel.slice(1).join('/') };
}

function checkApiImport(srcDir, file, target) {
  const from = apiLocation(srcDir, file);
  const to = apiLocation(srcDir, target);
  if (from.module === to.module) return null;
  const fromShared = SHARED.has(from.module);
  if (SHARED.has(to.module)) return null;
  if (!(to.module in MODULE_DEPS)) return `"${to.module}" is not a known module: add it to MODULE_DEPS in scripts/check-boundaries.mjs`;
  if (fromShared) return `shared code (${from.module}) may not import a module (${to.module})`;
  if (to.inner !== 'index' && to.inner !== '') return `import ${to.module} through ${to.module}/index.ts, not its internal file ${to.inner}`;
  if (from.module === '<root>') return null;
  if (!(from.module in MODULE_DEPS)) return `"${from.module}" is not a known module: add it to MODULE_DEPS in scripts/check-boundaries.mjs`;
  if (!MODULE_DEPS[from.module].includes(to.module)) {
    return `${from.module} may not depend on ${to.module} (allowed: ${MODULE_DEPS[from.module].join(', ') || 'none'}); if it should, add it to MODULE_DEPS`;
  }
  return null;
}

export function findCycle(deps) {
  const state = {};
  const visit = (n, trail) => {
    if (state[n] === 'done') return null;
    if (state[n] === 'active') return [...trail.slice(trail.indexOf(n)), n];
    state[n] = 'active';
    for (const d of deps[n] ?? []) {
      const c = visit(d, [...trail, n]);
      if (c) return c;
    }
    state[n] = 'done';
    return null;
  };
  for (const n of Object.keys(deps)) {
    const c = visit(n, []);
    if (c) return c;
  }
  return null;
}

/** Returns a list of violations for the workspace at root. */
export function check(root) {
  const problems = [];
  const cycle = findCycle(MODULE_DEPS);
  if (cycle) problems.push(`scripts/check-boundaries.mjs: MODULE_DEPS has a cycle: ${cycle.join(' -> ')}`);
  const apiSrc = path.join(root, 'apps/api/src');

  for (const [pkgDir, pkg] of Object.entries(PACKAGES)) {
    const pkgRoot = path.join(root, pkgDir);
    for (const file of walk(path.join(pkgRoot, 'src'))) {
      const where = path.relative(root, file);
      for (const { spec, line } of importsOf(fs.readFileSync(file, 'utf8'))) {
        const report = (msg) => problems.push(`${where}:${line}: '${spec}': ${msg}`);
        const ws = workspaceName(spec);
        if (ws) {
          if (ws !== pkg.name && !pkg.mayImport.includes(ws)) report(`${pkg.name} may not import ${ws}`);
          continue;
        }
        if (!spec.startsWith('.')) continue;
        const target = path.resolve(path.dirname(file), spec);
        if (path.relative(pkgRoot, target).startsWith('..')) {
          report(`relative import leaves ${pkgDir}; use the package name instead`);
          continue;
        }
        if (pkgDir === 'apps/api' && !path.relative(apiSrc, target).startsWith('..')) {
          const msg = checkApiImport(apiSrc, file, target);
          if (msg) report(msg);
        }
      }
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = check(root);
  if (problems.length) {
    console.error(`Module boundary violations (${problems.length}):\n${problems.map((p) => `  ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Module boundaries OK.');
}
