import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAll } from './gen-lib.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = await generateAll(root);
let changed = 0;
for (const f of files) {
  const full = join(root, f.path);
  mkdirSync(dirname(full), { recursive: true });
  const same = existsSync(full) && readFileSync(full, 'utf8') === f.content;
  if (!same) {
    writeFileSync(full, f.content, 'utf8');
    changed++;
    console.log(`wrote ${f.path}`);
  }
}
console.log(changed === 0 ? 'gen: no changes' : `gen: ${changed} file(s) updated`);
