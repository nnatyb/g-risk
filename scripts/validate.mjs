#!/usr/bin/env node
// Checks methodology files and library packs before they are shared or used.
//
//   node scripts/validate.mjs                     everything that comes with CYPHER-Risk
//   node scripts/validate.mjs my-pack.json …      your own files or folders
//
// Ends with an error code when a file cannot be used, so that it fits in an automated check.
import fs from 'node:fs';
import path from 'node:path';
import { validateMethodology } from '../src/core/validate.js';
import { frameworkById, useLibrary, validateLibrary } from '../src/core/libraries.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const asked = process.argv.slice(2);
const files = (asked.length ? asked : [path.join(ROOT, 'methodologies'), path.join(ROOT, 'libraries')]).flatMap((p) => {
  if (!fs.existsSync(p)) {
    console.error(`  ✖ ${p}: not found`);
    process.exitCode = 1;
    return [];
  }
  return fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => f.endsWith('.json')).map((f) => path.join(p, f)) : [p];
});

let bad = process.exitCode ? 1 : 0;
const packs = [];
const report = (file, errors, warnings = [], what = '') => {
  if (errors.length) bad++;
  console.log(`  ${errors.length ? '✖' : '✓'} ${path.relative(process.cwd(), file)}${what ? `  ${what}` : ''}`);
  for (const e of errors) console.log(`      ${e.path ? `${e.path}: ` : ''}${e.msg}`);
  for (const e of warnings) console.log(`      note: ${e.path ? `${e.path}: ` : ''}${e.msg}`);
};
for (const file of files) {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    report(file, [{ msg: `not valid JSON: ${e.message}` }]);
    continue;
  }
  if (doc?.components) {
    const v = validateMethodology(doc);
    report(file, v.errors, v.warnings, 'methodology');
  } else packs.push({ file, doc });
}
// A pack may use the controls of the other packs checked with it.
const known = new Set(packs.flatMap((p) => (Array.isArray(p.doc?.controls) ? p.doc.controls : []).map((c) => c?.id)));
for (const { file, doc } of packs) {
  const errors = validateLibrary(doc, { known });
  const size = errors.length ? '' : ['frameworks', 'scenarios', 'controls', 'weaknesses'].filter((k) => doc[k]?.length).map((k) => `${doc[k].length} ${k}`).join(', ');
  const taken = errors.length ? [] : useLibrary(doc);
  report(file, errors, taken.map((id) => ({ path: id, msg: 'this id is already used, so this entry would be left out' })), errors.length ? 'library pack' : `library pack: ${size}`);
}
console.log(bad ? `\n  ${bad} file(s) with errors.\n` : `\n  ${files.length} file(s) checked, ${frameworkById.size} framework(s), no error.\n`);
if (bad) process.exitCode = 1;
