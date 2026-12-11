#!/usr/bin/env node
// Lists translation keys used in the code that a language does not have, and placeholder mismatches.
// Usage: node scripts/i18n-check.mjs [files or folders…]   (default: the whole application)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractKeys, sourceFiles } from '../src/core/i18n-keys.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { default: fr } = await import('../src/core/locales/fr.js');

const args = process.argv.slice(2);
const files = args.length ? args.flatMap((a) => sourceFiles(path.resolve(a))) : sourceFiles(ROOT);
let problems = 0;
for (const file of files) {
  const { keys, dynamic } = extractKeys(fs.readFileSync(file, 'utf8'));
  const rel = path.relative(ROOT, file);
  for (const d of dynamic) {
    problems++;
    console.log(`${rel}:${d.line}  key is not a literal string: ${d.text}`);
  }
  for (const k of keys) {
    const tr = fr[k.key];
    if (tr === undefined) {
      problems++;
      console.log(`${rel}:${k.line}  missing French: ${JSON.stringify(k.key)}`);
    } else {
      const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
      if (ph(k.key) !== ph(tr)) {
        problems++;
        console.log(`${rel}:${k.line}  placeholders differ: ${JSON.stringify(k.key)} → ${JSON.stringify(tr)}`);
      }
    }
  }
}
console.log(problems ? `\n${problems} problem(s).` : `All translation keys in ${files.length} file(s) are translated.`);
process.exitCode = problems ? 1 : 0;
