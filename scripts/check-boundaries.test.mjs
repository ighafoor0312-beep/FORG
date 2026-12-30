// Tests for check-boundaries.mjs. Run: node --test scripts/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, findCycle, importsOf } from './check-boundaries.mjs';

function workspace(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boundaries-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

test('finds import, export, side-effect and dynamic imports, skipping comments', () => {
  const specs = importsOf(`
    import { a,
      b } from './a.js';
    import type { T } from "./t.js";
    export * from './e.js';
    import './side.js';
    const x = await import('./dyn.js');
    // import { no } from './commented.js';
    /* import { no } from './block.js'; */
    const url = 'https://example.org'; import { c } from './c.js';
  `).map((i) => i.spec);
  assert.deepEqual(specs.sort(), ['./a.js', './c.js', './dyn.js', './e.js', './side.js', './t.js']);
});

test('accepts imports through index.ts along allowed dependencies', () => {
  const root = workspace({
    'apps/api/src/tenancy/orgs.ts': "import { SessionGuard } from '../identity/index.js';\nimport { CONFIG } from '../config.js';",
    'apps/api/src/app.module.ts': "import { TenancyModule } from './tenancy/index.js';",
    'apps/web/src/page.tsx': "import { X } from '@foroz/contracts';",
  });
  assert.deepEqual(check(root), []);
});

test('rejects deep imports, disallowed dependencies, shared-to-module and unknown modules', () => {
  const root = workspace({
    'apps/api/src/tenancy/a.ts': "import { SessionGuard } from '../identity/session.guard.js';",
    'apps/api/src/identity/b.ts': "import { AuditService } from '../audit/index.js';",
    'apps/api/src/common/c.ts': "import { enqueue } from '../outbox/index.js';",
    'apps/api/src/me/d.ts': "import { x } from '../billing/index.js';",
  });
  const problems = check(root).join('\n');
  assert.match(problems, /tenancy\/a\.ts:1: .*through identity\/index\.ts/);
  assert.match(problems, /identity\/b\.ts:1: .*identity may not depend on audit/);
  assert.match(problems, /common\/c\.ts:1: .*shared code \(common\) may not import a module/);
  assert.match(problems, /me\/d\.ts:1: .*"billing" is not a known module/);
});

test('keeps the web app and packages away from the database and the API', () => {
  const root = workspace({
    'apps/web/src/a.ts': "import { users } from '@foroz/db';",
    'apps/web/src/b.ts': "import { x } from '../../api/src/config.js';",
    'packages/contracts/src/c.ts': "import { users } from '@foroz/db';",
  });
  const problems = check(root).join('\n');
  assert.match(problems, /web\/src\/a\.ts:1: .*@foroz\/web may not import @foroz\/db/);
  assert.match(problems, /web\/src\/b\.ts:1: .*leaves apps\/web/);
  assert.match(problems, /contracts\/src\/c\.ts:1: .*@foroz\/contracts may not import @foroz\/db/);
});

test('detects cycles in the allowed graph', () => {
  assert.deepEqual(findCycle({ a: ['b'], b: ['c'], c: ['a'] }), ['a', 'b', 'c', 'a']);
  assert.equal(findCycle({ a: ['b'], b: [] }), null);
});
