// Translations: every text used in the code has a French version, methodology overlays match their
// methodologies, and methodology contents switch language without touching what people wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeT, normalizeLang, langFromAcceptLanguage, L, localize } from '../src/core/i18n.js';
import { extractKeys, sourceFiles } from '../src/core/i18n-keys.js';
import { extractStrings, localizeMethodology, overlayProblems, optionLabel } from '../src/core/methodology-i18n.js';
import { composeMethodology } from '../src/core/compose.js';
import fr, { parts } from '../src/core/locales/fr.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const builtins = fs
  .readdirSync(path.join(ROOT, 'methodologies'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', f), 'utf8')));
const catalog = {
  en: Object.fromEntries(builtins.map((m) => [m.id, extractStrings(m)])),
  fr: Object.fromEntries(builtins.map((m) => [m.id, JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', 'i18n', 'fr', `${m.id}.json`), 'utf8'))])),
};
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every interface text has a French translation with the same placeholders', () => {
  const missing = [];
  const dynamic = [];
  for (const file of sourceFiles(ROOT)) {
    const rel = path.relative(ROOT, file);
    const found = extractKeys(fs.readFileSync(file, 'utf8'));
    for (const d of found.dynamic) dynamic.push(`${rel}:${d.line} ${d.text}`);
    for (const k of found.keys) {
      if (fr[k.key] === undefined) missing.push(`${rel}:${k.line} ${JSON.stringify(k.key)}`);
      else if (placeholders(k.key) !== placeholders(fr[k.key])) missing.push(`${rel}:${k.line} placeholders differ in ${JSON.stringify(k.key)}`);
    }
  }
  assert.deepEqual(dynamic, [], `Translation keys must be literal strings:\n${dynamic.join('\n')}`);
  assert.deepEqual(missing, [], `Missing or inconsistent French translations:\n${missing.join('\n')}`);
});

test('French dictionaries are consistent and filled', () => {
  const seen = {};
  const problems = [];
  for (const [area, dict] of Object.entries(parts)) {
    for (const [k, v] of Object.entries(dict)) {
      if (typeof v !== 'string' || !v.trim()) problems.push(`${area}: empty translation for ${JSON.stringify(k)}`);
      else if (placeholders(k) !== placeholders(v)) problems.push(`${area}: placeholders differ in ${JSON.stringify(k)}`);
      if (seen[k] !== undefined && seen[k].v !== v) problems.push(`${JSON.stringify(k)} is translated differently in ${seen[k].area} and ${area}`);
      seen[k] = { v, area };
    }
  }
  assert.deepEqual(problems, []);
});

test('translator: placeholders, plurals, fallbacks, formatting', () => {
  const t = makeT('fr');
  const en = makeT('en');
  assert.equal(en('Some text nobody translated'), 'Some text nobody translated');
  assert.equal(t('Some text nobody translated'), 'Some text nobody translated');
  assert.equal(en('{a} and {b}', { a: 1, b: 2 }), '1 and 2');
  assert.equal(en.n(1, '{n} risk', '{n} risks'), '1 risk');
  assert.equal(en.n(0, '{n} risk', '{n} risks'), '0 risks');
  // French treats 0 and 1 as singular.
  assert.equal(t.n(0, 'X{n}', 'Y{n}'), 'X0');
  assert.equal(t.n(2, 'X{n}', 'Y{n}'), 'Y2');
  assert.equal(t.num(1234.5), '1 234,5');
  assert.equal(normalizeLang('fr-CA'), 'fr');
  assert.equal(normalizeLang('de'), null);
  assert.equal(langFromAcceptLanguage('de-DE,fr;q=0.8,en;q=0.5'), 'fr');
  assert.equal(langFromAcceptLanguage(''), null);
  const msg = L('{name} saved this risk while you were editing it.', { name: 'Ana' });
  assert.equal(String(msg), 'Ana saved this risk while you were editing it.');
  assert.match(localize('fr', msg), /^Ana /);
  assert.notEqual(localize('fr', msg), String(msg), 'French translation exists for the conflict message');
});

test('every built-in methodology has a complete French overlay', () => {
  for (const m of builtins) {
    assert.deepEqual(overlayProblems(m, catalog.fr[m.id]), [], m.id);
  }
});

test('methodology contents switch language and back', () => {
  const ebios = builtins.find((m) => m.id === 'ebios-rm');
  const frDoc = localizeMethodology(ebios, 'fr', catalog);
  assert.notEqual(frDoc.components.process.phases[0].name, ebios.components.process.phases[0].name);
  assert.equal(frDoc.components.process.phases[0].name, catalog.fr['ebios-rm'].phases[ebios.components.process.phases[0].id].name);
  // Ids, values and scoring are untouched.
  assert.deepEqual(frDoc.components.factors.map((f) => f.id), ebios.components.factors.map((f) => f.id));
  const noNote = (sc) => ({ ...sc, params: { ...sc.params, note: undefined } });
  assert.deepEqual(noNote(frDoc.components.scoring), noNote(ebios.components.scoring));
  assert.deepEqual(frDoc.components.levels.bands.map((b) => [b.id, b.min, b.color]), ebios.components.levels.bands.map((b) => [b.id, b.min, b.color]));
  // Back to English gives the original texts.
  const back = localizeMethodology(frDoc, 'en', catalog);
  assert.deepEqual(back.components.process, ebios.components.process);
  assert.deepEqual(back.components.levels.bands, ebios.components.levels.bands);
  assert.equal(back.components.scoring.params.note, ebios.components.scoring.params.note);
});

test('select fields keep their stored values and gain translated labels', () => {
  const m = builtins.find((x) => x.components.fields.some((f) => f.type === 'select' && f.options?.length));
  const field = m.components.fields.find((f) => f.type === 'select' && f.options?.length);
  const local = localizeMethodology(m, 'fr', catalog).components.fields.find((f) => f.id === field.id);
  assert.deepEqual(local.options, field.options);
  assert.equal(local.optionLabels.length, field.options.length);
  assert.equal(optionLabel(local, field.options[0]), catalog.fr[m.id].fields[field.id].options[0]);
});

test('a hybrid methodology is translated part by part; custom text is kept', () => {
  const library = builtins;
  const fair = builtins.find((m) => m.id === 'fair');
  const doc = composeMethodology(
    {
      name: 'Hybrid',
      picks: {
        process: 'ebios-rm',
        fields: builtins.find((m) => m.id === 'ebios-rm').components.fields.slice(0, 2).map((f) => ({ from: 'ebios-rm', id: f.id })),
        factors: fair.components.factors.map((f) => ({ from: 'fair', id: f.id })),
        scoring: 'fair',
        levels: 'fair',
        treatment: 'ebios-rm',
        monitoring: 'ebios-rm',
      },
    },
    library,
  );
  doc.components.treatment.options[0].label = 'Our own wording';
  const local = localizeMethodology(doc, 'fr', catalog);
  assert.equal(local.name, 'Hybrid');
  assert.equal(local.components.treatment.options[0].label, 'Our own wording');
  const fairFactor = doc.components.factors[0];
  assert.equal(local.components.factors[0].label, catalog.fr.fair.factors[fairFactor.id].label);
  const phase = doc.components.process.phases[0];
  assert.equal(local.components.process.phases[0].name, catalog.fr['ebios-rm'].phases[phase.id].name);
});
