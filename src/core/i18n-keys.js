// Finds the translation keys used in source code (for tests and scripts/i18n-check.mjs; Node only).
// A key is the first string argument of t(), L(), N_(), the 2nd and 3rd of t.n(), and the message of
// new HttpError(status, '…') / new AuthError(status, '…').
import fs from 'node:fs';
import path from 'node:path';

const STR = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
const CALL = new RegExp(String.raw`(?<![\w.$])(t|L|N_)\(\s*(${STR}|\x60)`, 'g');
const PLURAL = new RegExp(String.raw`(?<![\w.$])t\.n\(\s*[^,]+,\s*(${STR})\s*,\s*(${STR})`, 'g');
const ERR = new RegExp(String.raw`new (?:HttpError|AuthError)\(\s*\d+\s*,\s*(${STR}|\x60)`, 'g');

function unquote(s) {
  const body = s.slice(1, -1);
  return body.replace(/\\(u\{?[0-9a-fA-F]+\}?|.)/g, (m, c) => {
    if (c[0] === 'u') return String.fromCodePoint(parseInt(c.replace(/[u{}]/g, ''), 16));
    return { n: '\n', t: '\t', r: '\r' }[c] ?? c;
  });
}

export function extractKeys(source) {
  const keys = [];
  const dynamic = [];
  const lineOf = (i) => source.slice(0, i).split('\n').length;
  const add = (lit, i) => {
    if (lit === '`') dynamic.push({ line: lineOf(i), text: source.slice(i, i + 60).split('\n')[0] });
    else keys.push({ key: unquote(lit), line: lineOf(i) });
  };
  for (const m of source.matchAll(CALL)) add(m[2], m.index);
  for (const m of source.matchAll(PLURAL)) {
    add(m[1], m.index);
    add(m[2], m.index);
  }
  for (const m of source.matchAll(ERR)) {
    // Template literals in errors are allowed only without translation needs; report them so they get L().
    add(m[1], m.index);
  }
  return { keys, dynamic };
}

const SKIP = new Set(['node_modules', '.git', 'data', 'test', 'locales', 'methodologies', 'docs', 'scripts', 'deploy']);
export function sourceFiles(start) {
  const out = [];
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (SKIP.has(path.basename(p))) return;
      for (const f of fs.readdirSync(p)) walk(path.join(p, f));
    } else if (p.endsWith('.js') && !p.endsWith('i18n-keys.js')) out.push(p);
  };
  walk(start);
  return out;
}
