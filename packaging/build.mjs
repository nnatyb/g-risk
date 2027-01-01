#!/usr/bin/env node
// Builds the installers, into dist/installers:
//
//   node packaging/build.mjs windows [--arch x64,arm64]   Setup program (.exe). Needs Windows: it uses the C# compiler every Windows has.
//   node packaging/build.mjs linux   [--arch x64,arm64]   .deb, .rpm and .tar.gz. Works on every system.
//   node packaging/build.mjs mac                          .pkg, one for every Mac. Needs a Mac with Apple's command line tools.
//   node packaging/build.mjs mac-portable                 .tar.gz for Mac. Works on every system.
//
//   --downloads FOLDER   where the Node.js files are, or are downloaded to (default: build/downloads). Each is checked
//                        against the SHA-256 in packaging/runtime.json before it is used.
//   --offline            never download
//   --out FOLDER         default: dist/installers
//
// Signing (nothing is signed without it): see packaging/README.md.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { deb, gzip, rpm, tar, untar, unzip } from './lib/archives.mjs';
import { PROBLEMS } from '../src/server/startup.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');
export const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const RUNTIME = JSON.parse(fs.readFileSync(path.join(HERE, 'runtime.json'), 'utf8'));
const REPO = 'https://github.com/nnatyb/g-risk';
export const VERSION = process.env.CYPHER_RISK_BUILD_VERSION || pkg.version; // another version only to test updates
// The date inside the files: the one of the changelog's build, so that two builds of the same files are identical.
const mtime = Number(process.env.SOURCE_DATE_EPOCH) || Math.floor(Math.max(...sources().map((f) => fs.statSync(path.join(ROOT, f)).mtimeMs)) / 1000);

const TEXT = /\.(js|mjs|json|html|css|svg|md|sh|command|example|txt|service|yml|yaml)$|(^|\/)LICENSE$/;
/** A file of the project with the line endings of its destination, whatever the computer that builds. */
export function read(file, eol = '\n') {
  const data = fs.readFileSync(path.resolve(ROOT, file));
  return TEXT.test(file) ? Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n').replaceAll('\n', eol)) : data;
}

/** The files of the application, without tests, packaging and development tools. */
function sources() {
  const out = ['server.js', 'LICENSE', 'README.md', 'README.fr.md', 'CHANGELOG.md', 'SECURITY.md', 'cypher-risk.env.example', ...['manage', 'wsl', 'setup', 'address', 'reset-password', 'validate'].map((s) => `scripts/${s}.mjs`)];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === '.DS_Store' || e.name === 'Thumbs.db') continue;
      if (e.isDirectory()) walk(`${d}/${e.name}`);
      else out.push(`${d}/${e.name}`);
    }
  };
  ['src', 'public', 'methodologies', 'libraries', 'docs'].forEach(walk);
  return out;
}
const packageJson = () => Buffer.from(`${JSON.stringify({ ...pkg, version: VERSION }, null, 2)}\n`);
// Only for the tests of a failed update: a version that stops as soon as it starts.
const BROKEN = process.env.CYPHER_RISK_BUILD_BROKEN === '1';
const content = (f) => (BROKEN && f === 'server.js' ? Buffer.from("console.error('broken on purpose');\nprocess.exit(83);\n") : read(f));
export const appFiles = (prefix) => [...sources().map((f) => ({ path: `${prefix}${f}`, type: 'file', mode: 0o644, data: content(f) })), { path: `${prefix}package.json`, type: 'file', mode: 0o644, data: packageJson() }];

// ---------- the runtime ----------
let options = { downloads: path.join(ROOT, 'build', 'downloads'), offline: false };
export async function runtime(target) {
  const [name, sha] = RUNTIME.files[target];
  const file = path.join(options.downloads, name);
  if (!fs.existsSync(file)) {
    const url = `https://nodejs.org/dist/v${RUNTIME.version}/${name}`;
    if (options.offline) throw new Error(`${file} is missing. Download it from ${url}`);
    console.log(`  downloading ${url}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} answered ${r.status}`);
    fs.mkdirSync(options.downloads, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  const data = fs.readFileSync(file);
  const found = crypto.createHash('sha256').update(data).digest('hex');
  if (found !== sha) throw new Error(`${file} is not the expected file (SHA-256 ${found} instead of ${sha}). Delete it and build again.`);
  const want = target.startsWith('win') ? ['node.exe', 'LICENSE'] : ['bin/node', 'LICENSE'];
  const out = {};
  for (const e of name.endsWith('.zip') ? unzip(data) : untar(zlib.gunzipSync(data))) {
    const inner = e.path.slice(e.path.indexOf('/') + 1);
    if (want.includes(inner)) out[inner === 'LICENSE' ? 'license' : 'node'] = e.read ? e.read() : Buffer.from(e.data);
  }
  if (!out.node || !out.license) throw new Error(`${name} does not hold Node.js and its licence`);
  return out;
}
export const notices = (license) => Buffer.from(`CYPHER-Risk is free software under the GNU General Public License, version 3 or later (see LICENSE).\nIt uses no third-party package. The installers also contain Node.js ${RUNTIME.version}, unchanged, from https://nodejs.org.\nIts licence, and those of the parts it is made of, follow.\n\n${'='.repeat(78)}\n\n${license.toString('utf8').replace(/\r\n/g, '\n')}`);

// ---------- results ----------
export function write(name, data) {
  fs.mkdirSync(options.out, { recursive: true });
  fs.writeFileSync(path.join(options.out, name), data);
  console.log(`  ${name}  ${(data.length / 1048576).toFixed(1)} MB`);
}
function checksums() {
  const files = fs.readdirSync(options.out).filter((f) => /^(CYPHER-Risk|cypher-risk).*\.(exe|deb|rpm|pkg|tar\.gz)$/.test(f)).sort();
  fs.writeFileSync(path.join(options.out, 'SHA256SUMS.txt'), files.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(options.out, f))).digest('hex')}  ${f}\n`).join(''));
}

// ---------- Unix ----------
const unixText = (f) => read(`packaging/${f}`).toString().replaceAll('@VERSION@', VERSION);
export function unixScript(system, body) {
  return `#!/bin/sh\n${unixText(`${system}/system.sh`)}\n${unixText('unix/common.sh')}\n${body}`;
}
export const unixCommand = (system) => Buffer.from(unixText('unix/cypher-risk.sh').replace('@SYSTEM@', () => unixText(`${system}/system.sh`)).replace('@COMMON@', () => unixText('unix/common.sh')));
/** Exit codes that starting again cannot cure. */
export const PERMANENT = Object.values(PROBLEMS).filter((p) => p.exit && !p.again).map((p) => p.exit).sort((a, b) => a - b);
const withFolders = (entries) => {
  const dirs = new Set();
  for (const e of entries) for (let d = path.posix.dirname(e.path); d !== '.' && d !== '/'; d = path.posix.dirname(d)) dirs.add(d);
  return [{ path: '.', type: 'dir', mode: 0o755 }, ...[...dirs].map((p) => ({ path: p, type: 'dir', mode: 0o755 })), ...entries].sort((a, b) => (a.path < b.path ? -1 : 1));
};

async function linux(arch) {
  const rt = await runtime(`linux-${arch}`);
  const file = (p, data, mode = 0o644) => ({ path: `.${p}`, type: 'file', mode, data: Buffer.from(data) });
  const LIB = '/usr/lib/cypher-risk';
  const DOC = '/usr/share/doc/cypher-risk';
  const entries = withFolders([
    ...appFiles(`.${LIB}/app/`),
    file(`${LIB}/bin/node`, rt.node, 0o755),
    file(`${LIB}/VERSION`, `${VERSION}\n`),
    file('/usr/bin/cypher-risk', unixCommand('linux'), 0o755),
    file('/usr/lib/systemd/system/cypher-risk.service', unixText('linux/cypher-risk.service').replace('@PERMANENT@', PERMANENT.join(' '))),
    file('/usr/share/applications/cypher-risk.desktop', unixText('linux/cypher-risk.desktop')),
    file('/usr/share/icons/hicolor/scalable/apps/cypher-risk.svg', read('public/favicon.svg')),
    file(`${DOC}/copyright`, notices(rt.license)),
    file(`${DOC}/INSTALL.md`, read('docs/INSTALL.md')),
    file(`${DOC}/INSTALL.fr.md`, read('docs/fr/INSTALL.md')),
  ]);
  const script = (f) => unixScript('linux', unixText(`linux/${f}.sh`));
  const installed = Math.ceil(entries.reduce((n, e) => n + (e.data?.length ?? 0), 0) / 1024);
  const summary = 'Risk management that runs on your own computer or server';
  const about = ['Use a recognized methodology or build your own, work on risks with your', 'colleagues, and produce branded reports. Everything stays on this computer.'];
  write(`cypher-risk_${VERSION}_${{ x64: 'amd64', arm64: 'arm64' }[arch]}.deb`, deb({
    mtime,
    entries,
    control: `Package: cypher-risk\nVersion: ${VERSION}\nArchitecture: ${{ x64: 'amd64', arm64: 'arm64' }[arch]}\nMaintainer: CYPHER-Risk <noreply@github.com>\nInstalled-Size: ${installed}\nDepends: libc6 (>= 2.28), libstdc++6, libatomic1, passwd\nRecommends: systemd\nSection: misc\nPriority: optional\nHomepage: ${REPO}\nDescription: ${summary}\n${about.map((l) => ` ${l}`).join('\n')}\n`,
    scripts: { preinst: script('deb-preinst'), postinst: script('deb-postinst'), prerm: script('deb-prerm'), postrm: script('deb-postrm') },
  }));
  const PRE = 512 | 64; // needed before the first script runs
  write(`cypher-risk-${VERSION}-1.${{ x64: 'x86_64', arm64: 'aarch64' }[arch]}.rpm`, rpm({
    name: 'cypher-risk', version: VERSION, release: '1', arch: { x64: 'x86_64', arm64: 'aarch64' }[arch], mtime,
    summary, description: about.join('\n'), license: 'GPL-3.0-or-later AND MIT', url: REPO, vendor: 'CYPHER-Risk', group: 'Applications/Productivity',
    requires: [['libc.so.6(GLIBC_2.28)(64bit)'], ['libstdc++.so.6()(64bit)'], ['libatomic.so.1()(64bit)'], ['shadow-utils', PRE], ['coreutils', PRE], ['gawk', PRE], ['util-linux']], // util-linux has su, which "cypher-risk run" needs
    // System folders belong to the system, not to this package.
    entries: entries.filter((e) => e.type !== 'dir' || e.path.includes('cypher-risk')),
    scripts: { pre: script('rpm-pre').replace(/^#!.*\n/, ''), posttrans: script('rpm-posttrans').replace(/^#!.*\n/, ''), preun: script('rpm-preun').replace(/^#!.*\n/, ''), postun: script('rpm-postun').replace(/^#!.*\n/, '') },
  }));
  portable('linux', arch, rt);
}

/** The program with its runtime in one folder: nothing is installed, and the data stays in the folder. */
function portable(system, arch, rt) {
  const top = `cypher-risk-${VERSION}-${system}-${arch}`;
  const own = [['start.sh', 0o755], ...(system === 'mac' ? [['start.command', 0o755]] : [['deploy/install-linux.sh', 0o755], ['deploy/cypher-risk.service', 0o644]])];
  const entries = withFolders([
    ...appFiles(`${top}/`),
    ...own.map(([f, mode]) => ({ path: `${top}/${f}`, type: 'file', mode, data: read(f) })),
    { path: `${top}/runtime/node`, type: 'file', mode: 0o755, data: rt.node },
    { path: `${top}/THIRD-PARTY-NOTICES.txt`, type: 'file', mode: 0o644, data: notices(rt.license) },
  ]).filter((e) => e.path !== '.');
  write(`${top}.tar.gz`, gzip(tar(entries, { mtime })));
}

async function main() {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { arch: { type: 'string' }, downloads: { type: 'string' }, out: { type: 'string' }, offline: { type: 'boolean' }, test: { type: 'boolean' }, stage: { type: 'string' } } });
  options = { ...options, ...o, out: path.resolve(o.out ?? path.join(ROOT, 'dist', 'installers')) };
  const what = positionals[0];
  const archs = (o.arch ?? 'x64,arm64').split(',');
  if (!['windows', 'linux', 'mac', 'mac-portable'].includes(what) || archs.some((a) => !['x64', 'arm64'].includes(a))) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^#!.*\n/, '').replace(/^\/\/ ?/gm, ''));
    process.exit(2);
  }
  console.log(`\n  CYPHER-Risk ${VERSION}, Node.js ${RUNTIME.version}: ${what}`);
  const kit = { options, archs, runtime, appFiles, notices, read, write, unixText, unixScript, unixCommand, withFolders, VERSION, PERMANENT, mtime, run: (cmd, args, more) => execFileSync(cmd, args, { stdio: 'inherit', ...more }) };
  if (what === 'linux') for (const a of archs) await linux(a);
  else if (what === 'mac-portable') for (const a of archs) portable('mac', a, await runtime(`darwin-${a}`));
  else if (what === 'mac' && o.stage) { // the files of the package without the package, for tests on other systems
    (await import('./mac/build.mjs')).stage(kit, await runtime(`darwin-${archs[0]}`), path.resolve(o.stage));
    return;
  } else await (await import(`./${what}/build.mjs`)).build(kit);
  checksums();
  console.log(`  in ${options.out}\n`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`\n  The build stopped: ${e.message}\n`);
    process.exit(1);
  });
}
