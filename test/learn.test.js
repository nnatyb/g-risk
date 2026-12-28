// The Learn page: every lesson is complete in both languages, names buttons that exist, has its pictures and opens
// a screen, and each person keeps their own progress.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LESSONS, LESSON_GROUPS, ROLE_NEEDED, cleanDone, placeOf, textParts } from '../src/core/learn.js';
import { extractKeys, sourceFiles } from '../src/core/i18n-keys.js';
import fr from '../src/core/locales/fr.js';
import { startApp } from './helpers/app.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const texts = (l) => [l.title, l.about, ...l.steps, l.tip, l.alt];
const names = (s) => textParts(s).filter((p) => p.name).map((p) => p.name);
let app;
after(() => app?.stop());

test('lessons are complete, short and in order', () => {
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length, 'identifiers are unique');
  const order = LESSONS.map((l) => LESSON_GROUPS.findIndex((g) => g.id === l.group));
  assert.ok(!order.includes(-1), 'every lesson is in a group');
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'groups follow each other');
  assert.deepEqual([...new Set(order)], LESSON_GROUPS.map((_, i) => i), 'no group is empty');
  for (const l of LESSONS) {
    assert.ok(l.steps.length >= 3 && l.steps.length <= 6, `${l.id}: 3 to 6 steps`);
    assert.ok([1, 2].includes(l.minutes), `${l.id}: one or two minutes`);
    if (l.roles) assert.ok(ROLE_NEEDED[l.roles], `${l.id}: unknown role`);
    for (const s of texts(l)) {
      assert.ok(s.length <= 260, `${l.id}: too long: ${s}`);
      // The same buttons in both languages, whatever their order in the sentence.
      assert.deepEqual(names(fr[s]).sort(), names(s).sort(), `${l.id}: other names in French: ${s}`);
    }
  }
});

test('every button, tab or field a lesson names exists in the interface', () => {
  const used = new Set();
  for (const f of sourceFiles(ROOT)) if (!/[\\/]learn\.js$/.test(f)) for (const k of extractKeys(fs.readFileSync(f, 'utf8')).keys) used.add(k.key);
  const missing = LESSONS.flatMap((l) => texts(l).flatMap(names).filter((n) => !used.has(n) || !fr[n]).map((n) => `${l.id}: ${n}`));
  assert.deepEqual(missing, []);
});

test('every lesson has a picture in each language, small enough, and none is left over', () => {
  for (const lang of ['en', 'fr']) {
    const dir = path.join(ROOT, 'public', 'learn', lang);
    assert.deepEqual(fs.readdirSync(dir).sort(), LESSONS.map((l) => `${l.id}.webp`).sort());
    for (const l of LESSONS) {
      const b = fs.readFileSync(path.join(dir, `${l.id}.webp`));
      assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', `${lang}/${l.id}`);
      assert.ok(b.length < 200_000, `${lang}/${l.id}: ${b.length} bytes`);
    }
  }
});

test('lessons open the screens of the application, with the registers of the person or without', () => {
  const routes = [...fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8').matchAll(/^ {2}\[\/(\^.*?\$)\/, render/gm)].map((m) => new RegExp(m[1]));
  assert.ok(routes.length > 15);
  const tabs = fs.readFileSync(path.join(ROOT, 'public', 'views', 'registers.js'), 'utf8');
  for (const l of LESSONS) {
    for (const have of [{}, { admin: true, register: 'r1', risk: 'k1', supplier: 's1' }, { register: 'r1' }]) {
      const to = placeOf(l.open, have);
      if (to === null) {
        assert.ok(l.open.startsWith('admin:') && !have.admin, l.id);
        continue;
      }
      assert.ok(routes.some((r) => r.test(to.slice(1).split('?')[0])), `${l.id}: ${to}`);
    }
    const [what, tab] = l.open.split(':');
    if (what === 'register') assert.ok(tabs.includes(`['${tab}', `), `${l.id}: no tab ${tab}`);
  }
});

test('progress is personal, kept, and holds lessons only', async () => {
  assert.deepEqual(cleanDone(['zz', 'treat', 'tour', 'tour']), ['tour', 'treat']);
  assert.deepEqual(cleanDone('tour'), []);
  app = await startApp();
  const bob = await app.person('bob');
  assert.deepEqual((await app.admin('GET', '/api/learn')).data, { done: [] });
  assert.deepEqual((await app.admin('PUT', '/api/learn', { lesson: 'assess', done: true })).data.done, ['assess']);
  assert.deepEqual((await app.admin('PUT', '/api/learn', { lesson: 'tour', done: true })).data.done, ['tour', 'assess']);
  assert.deepEqual((await bob('GET', '/api/learn')).data.done, [], 'not for someone else');
  assert.deepEqual((await app.admin('PUT', '/api/learn', { lesson: 'assess', done: false })).data.done, ['tour']);
  assert.equal((await bob('PUT', '/api/learn', { lesson: '__proto__', done: true })).status, 400);
  assert.equal((await fetch(`${app.base}/api/learn`)).status, 401);

  const img = await app.admin('GET', '/learn/fr/tour.webp');
  assert.equal(img.headers.get('content-type'), 'image/webp');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
});
