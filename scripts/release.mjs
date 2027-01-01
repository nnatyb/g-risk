#!/usr/bin/env node
// Builds the files of a release from what is committed, into dist/:
//
//   cypher-risk-<version>.zip      Windows and Mac
//   cypher-risk-<version>.tar.gz   Linux servers
//   SHA256SUMS.txt            to check a download
//   NOTES.md                  this version's section of CHANGELOG.md
//
//   node scripts/release.mjs             build from the current commit
//   node scripts/release.mjs v0.1.0      also check that the tag matches package.json (used by GitHub)
//
// Needs git. Settings, data and anything not committed never end up in the files.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const fail = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};
const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1e9 });

const tag = process.argv[2] ?? '';
const version = JSON.parse(git('show', 'HEAD:package.json').toString()).version;
if (tag && tag !== `v${version}`) fail(`The tag ${tag} does not match version ${version} in package.json.`);

const changelog = git('show', 'HEAD:CHANGELOG.md').toString().replace(/\r\n/g, '\n');
const notes = changelog.split(/^## /m).find((s) => s.startsWith(`${version} `) || s.startsWith(`${version}\n`));
if (!notes) fail(`CHANGELOG.md has no section for version ${version}.`);

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST);
const name = `cypher-risk-${version}`;
// The line endings come from .gitattributes only, whatever the settings of the computer that builds.
const archive = (...args) => git('-c', 'core.autocrlf=false', '-c', 'core.eol=lf', 'archive', `--prefix=${name}/`, ...args, 'HEAD');
const files = [`${name}.zip`, `${name}.tar.gz`];
archive('--format=zip', '-9', '-o', path.join(DIST, files[0]));
archive('--format=tar.gz', '-o', path.join(DIST, files[1]));

const sums = files.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST, f))).digest('hex')}  ${f}`);
fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
fs.writeFileSync(path.join(DIST, 'NOTES.md'), `${notes.split('\n').slice(1).join('\n').trim()}\n`);

for (const f of fs.readdirSync(DIST)) console.log(`  dist/${f}  ${Math.ceil(fs.statSync(path.join(DIST, f)).size / 1024)} KB`);
