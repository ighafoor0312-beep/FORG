// Fails if any locale file is missing a key that en.json has, or has extra keys.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../messages');
const keys = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

const source = new Set(keys(read('en.json')));
let failed = false;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
  const have = new Set(keys(read(file)));
  const missing = [...source].filter((k) => !have.has(k));
  const extra = [...have].filter((k) => !source.has(k));
  if (missing.length || extra.length) {
    failed = true;
    console.error(`${file}: missing [${missing.join(', ')}] extra [${extra.join(', ')}]`);
  }
}
if (failed) process.exit(1);
console.log(`All locale files match en.json (${source.size} keys).`);
