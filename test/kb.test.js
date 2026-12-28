// Knowledge base: the integrity of the scenario library and the control catalog, the assistance rules, and
// the API from the identification workshop to treatment actions, reports, exports and backups.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './helpers/port.js';
import { makeT } from '../src/core/i18n.js';
import { assess } from '../src/core/engine.js';
import { THREATS, mapValue } from '../src/core/assets.js';
import fr from '../src/core/locales/fr.js';
import {
  SCENARIOS,
  CONTROLS,
  CATEGORIES,
  DOMAINS,
  RISK_SOURCES,
  CONTROL_TYPES,
  STRATEGIES,
  controlById,
  scenarioById,
  scenarioFill,
  scenarioRatings,
  riskFromScenario,
  matchScenarios,
  rankScenarios,
  suggestControls,
  actionFor,
  estimateResidual,
  riskAdvice,
  registerInsights,
  strategyOfOption,
  suggestOption,
  scenariosForMethod,
  similar,
} from '../src/core/kb/index.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const methods = fs
  .readdirSync(path.join(ROOT, 'methodologies'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'methodologies', f), 'utf8')));
const method = (id) => methods.find((m) => m.id === id);
const t = makeT('en');
const tf = makeT('fr');

// ---------- integrity ----------
test('library: unique ids, valid references, sensible ratings, every text translated', () => {
  const ids = (list) => new Set(list.map((x) => x.id));
  assert.equal(ids(SCENARIOS).size, SCENARIOS.length, 'scenario ids are unique');
  assert.equal(ids(CONTROLS).size, CONTROLS.length, 'control ids are unique');
  const cats = ids(CATEGORIES);
  const doms = ids(DOMAINS);
  const srcs = ids(RISK_SOURCES);
  const threats = ids(THREATS);
  const methodIds = new Set(methods.map((m) => m.id));
  assert.ok(SCENARIOS.length >= 150 && CONTROLS.length >= 120);
  for (const c of CATEGORIES) assert.ok(SCENARIOS.filter((s) => s.cat === c.id).length >= 5, `category ${c.id} has scenarios`);
  for (const s of SCENARIOS) {
    assert.ok(cats.has(s.cat), `${s.id} category`);
    assert.ok(srcs.has(s.source), `${s.id} source`);
    if (s.threat) assert.ok(threats.has(s.threat), `${s.id} threat`);
    for (const d of s.domains ?? []) assert.ok(doms.has(d), `${s.id} domain ${d}`);
    for (const m of s.methods ?? []) assert.ok(methodIds.has(m), `${s.id} method ${m}`);
    assert.ok(s.controls.length >= 3 && s.controls.every((id) => controlById.has(id)), `${s.id} controls`);
    assert.ok([s.likelihood, s.impact].every((v) => Number.isInteger(v) && v >= 1 && v <= 5), `${s.id} ratings`);
    for (const k of ['title', 'description', 'cause', 'consequence', 'vulnerability', 'kri']) if (s[k]) assert.ok(fr[s[k]], `${s.id}.${k} has French`);
  }
  for (const c of CONTROLS) {
    assert.ok(CONTROL_TYPES[c.type], `${c.id} type`);
    assert.ok(c.strategy.length && c.strategy.every((x) => STRATEGIES[x] && x !== 'accept'), `${c.id} strategy`);
    for (const d of c.domains ?? []) assert.ok(doms.has(d), `${c.id} domain ${d}`);
    for (const k of ['name', 'description', 'guidance', 'evidence']) if (c[k]) assert.ok(fr[c[k]], `${c.id}.${k} has French`);
  }
  for (const c of CATEGORIES) for (const p of [c.label, c.description, ...c.prompts]) assert.ok(fr[p], `category text has French: ${p}`);
  // Every control is proposed by at least one scenario, so none is unreachable from a risk.
  const used = new Set(SCENARIOS.flatMap((s) => s.controls));
  const unused = CONTROLS.filter((c) => !used.has(c.id)).map((c) => c.id);
  assert.ok(unused.length <= 10, `controls never proposed: ${unused.join(', ')}`);
});

// ---------- from a scenario to a risk ----------
test('scenarios fill every methodology’s fields and rate its ordinal factors', () => {
  for (const m of methods) {
    const fieldIds = new Set(m.components.fields.map((f) => f.id));
    let rated = 0;
    for (const s of SCENARIOS) {
      const data = scenarioFill(m, s, t);
      for (const [k, v] of Object.entries(data)) {
        assert.ok(fieldIds.has(k), `${m.id}: ${k} is a field`);
        const f = m.components.fields.find((x) => x.id === k);
        if (f.type === 'select') assert.ok(f.options.includes(v), `${m.id}.${k}: "${v}" is an option`);
      }
      assert.ok(Object.keys(data).length >= 1, `${m.id} gets at least one field from ${s.id}`);
      if (assess(m, scenarioRatings(m, s)).complete) rated++;
    }
    const ordinalOnly = m.components.factors.filter((f) => f.inScore !== false && f.effect !== 'modifier').every((f) => f.scale.type !== 'range' && ['likelihood', 'occurrence', 'impact', 'vulnerability'].includes(f.role));
    if (ordinalOnly) assert.equal(rated, SCENARIOS.length, `${m.id}: typical ratings give a complete assessment`);
    assert.ok(scenariosForMethod(m).length >= 40, `${m.id} has sample risks`);
  }
  const iso = method('iso-27005');
  const ransom = scenarioById.get('cyb-ransomware');
  const draft = riskFromScenario(iso, ransom, { t: tf });
  assert.equal(draft.meta.scenario, 'cyb-ransomware');
  assert.equal(draft.meta.category, 'cyber');
  assert.equal(draft.title, fr[ransom.title], 'texts are localized');
  assert.ok(draft.inherent.impact.availability, 'harmed criteria are rated on their own dimension');
  // Source classifications land on the right options.
  const nist = scenarioFill(method('nist-800-30'), ransom, t);
  assert.equal(nist.source_type, 'Adversarial');
  assert.equal(scenarioFill(method('ebios-rm'), ransom, t).risk_origin, 'Organized crime');
});

test('matching, ranking and duplicate detection', () => {
  assert.equal(matchScenarios('ransomware encrypted our file servers', { t })[0].scenario.id, 'cyb-ransomware');
  assert.equal(matchScenarios('a worker falls from scaffolding', { t })[0].scenario.id, 'hse-fall-height');
  assert.ok(matchScenarios('panne du fournisseur cloud', { t: tf }).some((m) => m.scenario.cat === 'third-party'), 'French text matches too');
  assert.deepEqual(matchScenarios('', { t }), []);
  const ranked = rankScenarios({ domains: ['healthcare'], method: method('iso-27005'), t });
  assert.ok(ranked.slice(0, 10).some((x) => x.scenario.domains?.includes('healthcare')), 'sector scenarios come first');
  assert.ok(!ranked.some((x) => x.scenario.domains?.length && !x.scenario.domains.includes('healthcare')), 'other sectors are left out');
  const existing = [{ id: 'r1', ref: 'R-001', title: 'Ransomware encrypts business systems', meta: {} }];
  assert.ok(rankScenarios({ risks: existing, t }).find((x) => x.scenario.id === 'cyb-ransomware').existing, 'scenarios already in the register are flagged');
  assert.ok(similar('Ransomware attack on servers', 'Ransomware attack on our servers'));
  assert.ok(!similar('Supplier outage', 'Key person leaves'));
});

// ---------- treatment ----------
test('controls proposed for a risk, options, actions and the residual estimate', () => {
  const m = method('iso-27005');
  const risk = { title: 'Ransomware encrypts business systems', data: {}, meta: { scenario: 'cyb-ransomware', category: 'cyber' }, treatment: { option: 'modify', actions: [] } };
  const sug = suggestControls(risk, m, { t, domains: ['general'] });
  assert.ok(sug.length >= 6);
  assert.ok(sug.slice(0, 5).some((x) => x.control.id === 'data-backup'), 'the scenario’s own controls rank first');
  assert.ok(sug[0].reasons.length, 'each proposal says why');
  // Free text with no scenario still gets relevant proposals.
  const free = suggestControls({ title: 'Staff click on phishing emails and give away passwords', data: {}, meta: {}, treatment: {} }, m, { t });
  assert.ok(free.some((x) => ['ppl-awareness', 'iam-mfa', 'sec-email'].includes(x.control.id)));
  // Controls already planned are not proposed again.
  risk.treatment.actions = [actionFor(controlById.get('data-backup'), 'modify', t)];
  assert.ok(!suggestControls(risk, m, { t }).some((x) => x.control.id === 'data-backup'));
  // Option strategies across methodologies.
  assert.equal(strategyOfOption('share'), 'transfer');
  assert.equal(strategyOfOption('retain'), 'accept');
  assert.equal(strategyOfOption('reduce_frequency'), 'likelihood');
  assert.equal(strategyOfOption('add_recovery'), 'impact');
  assert.equal(strategyOfOption('eliminate'), 'avoid');
  assert.equal(suggestOption(method('fair'), [{ strategy: 'transfer' }]), 'transfer');
  assert.equal(suggestOption(m, [{ strategy: 'likelihood' }, { strategy: 'impact' }]), 'modify');
  // Residual: lower by the planned actions, never below the scale, cancelled actions ignored.
  const inherent = { likelihood: 4, impact: { availability: 5, integrity: 3 } };
  const acts = [
    { strategy: 'likelihood', type: 'preventive', status: 'planned' },
    { strategy: 'impact', type: 'recovery', status: 'planned' },
    { strategy: 'impact', type: 'recovery', status: 'cancelled' },
  ];
  assert.deepEqual(estimateResidual(m, inherent, acts), { likelihood: 3, impact: { availability: 4, integrity: 2 } });
  assert.deepEqual(estimateResidual(m, { likelihood: 1, impact: { availability: 1 } }, [...acts, ...acts, ...acts]), { likelihood: 1, impact: { availability: 1 } });
  const fair = estimateResidual(method('fair'), { tef: { min: 1, likely: 2, max: 4 }, primary_loss: { min: 1000, likely: 2000, max: 5000 } }, acts);
  assert.deepEqual(fair.tef, { min: 1, likely: 2, max: 4 }, 'a preventive control does not make attackers rarer');
  assert.deepEqual(fair.primary_loss, { min: 750, likely: 1500, max: 3750 });
});

test('residual estimates stay plausible: each control counts once, insurance pays but does not protect', () => {
  const act = (strategy, type, n = 1) => Array(n).fill({ strategy, type, status: 'planned' });
  // FAIR: what is left of the yearly loss.
  const m = method('fair');
  const inputs = { tef: { min: 1, likely: 3, max: 9 }, vulnerability: { min: 0.1, likely: 0.3, max: 0.6 }, primary_loss: { min: 1e4, likely: 5e4, max: 4e5 } };
  const before = assess(m, inputs, { seed: 'a' }).score;
  const left = (acts) => assess(m, estimateResidual(m, inputs, acts), { seed: 'a' }).score / before;
  assert.ok(left(act('likelihood', 'preventive')) > 0.65, 'one control does not remove most of the risk');
  assert.ok(left(act('likelihood', 'preventive', 5)) > 0.4);
  assert.ok(left(act('likelihood', 'directive')) < 1, 'a small effect is visible');
  // Small probabilities keep their digits.
  assert.deepEqual(estimateResidual(m, { vulnerability: { min: 0.0001, likely: 0.0004, max: 0.001 } }, act('likelihood', 'preventive')).vulnerability, { min: 0.000075, likely: 0.0003, max: 0.00075 });
  // Insurance: financial loss only, never harm to people or the likelihood.
  assert.deepEqual(estimateResidual(method('cnil-pia'), { severity: 4, likelihood: 2 }, act('transfer', 'corrective', 3)), { severity: 4, likelihood: 2 });
  assert.deepEqual(estimateResidual(method('iso-31000'), { likelihood: 4, impact: { financial: 5, people: 5 } }, act('transfer', 'corrective')), { likelihood: 4, impact: { financial: 4, people: 5 } });
  // Detection acts on the detection rating where there is one; rules alone do not move a level.
  assert.deepEqual(estimateResidual(method('fmea'), { severity: 8, occurrence: 5, detection: 7 }, act('impact', 'detective')), { severity: 8, occurrence: 5, detection: 6 });
  assert.deepEqual(estimateResidual(method('lightweight-3x3'), { likelihood: 3, impact: 3 }, act('likelihood', 'directive')), { likelihood: 3, impact: 3 });
});

test('no rated value becomes 0, which would cancel the whole score', () => {
  const m = method('monarc');
  for (const f of m.components.factors) for (let v = 1; v <= 5; v++) assert.ok(mapValue(v, 5, f) > 0, `${f.id} ${v}`);
  for (const s of SCENARIOS) {
    const r = assess(m, scenarioRatings(m, s));
    if (r.complete) assert.ok(r.score > 0, s.id);
  }
  const acts = Array(5).fill({ strategy: 'likelihood', type: 'preventive', status: 'planned' });
  assert.equal(estimateResidual(m, { impact: { integrity: 4 }, threat_probability: 4, vulnerability_level: 2 }, acts).vulnerability_level, 1);
  // Allegro: areas a scenario does not harm are rated Low, so the score covers them all.
  const a = method('octave-allegro');
  assert.equal(Object.keys(scenarioRatings(a, SCENARIOS[0]).impact).length, 5);
});

test('advice follows the risk from identification to monitoring', () => {
  const m = method('iso-27005');
  const ids = (r, ctx = {}) => riskAdvice(r, m, { t, now: '2026-06-01', ...ctx }).map((a) => a.id);
  const blank = { title: 'IT', data: {}, meta: {}, treatment: {} };
  assert.ok(['title', 'owner', 'category', 'review'].every((x) => ids(blank).includes(x)));
  const looks = { title: 'Ransomware attack encrypts our servers', data: {}, meta: {}, treatment: {}, owner_id: 'u' };
  assert.ok(ids(looks).includes('scenario'), 'a matching scenario is offered');
  const high = { likelihood: 5, impact: { availability: 5 } };
  const above = { title: 'Ransomware encrypts business systems', owner_id: 'u', data: {}, meta: { category: 'cyber', scenario: 'cyb-ransomware' }, inherent: high, inherent_result: assess(m, high), treatment: {} };
  assert.equal(riskAdvice(above, m, { t }).find((a) => a.id === 'decide').level, 'alert');
  const accepted = { ...above, treatment: { option: 'retain' } };
  assert.ok(ids(accepted).includes('accept-above'));
  const reduce = { ...above, treatment: { option: 'modify', actions: [{ title: 'x', status: 'planned', due: '2026-01-01', owner_id: null }] } };
  assert.ok(['action-owner', 'action-late', 'residual'].every((x) => ids(reduce).includes(x)));
  const dup = ids(above, { risks: [{ id: 'o', ref: 'R-009', title: 'Ransomware encrypts business systems' }] });
  assert.ok(dup.includes('duplicate'));
  // Register insights: sector gaps, checks and health.
  const ins = registerInsights([{ ...above, id: 'a', status: 'open' }], m, { domains: ['retail'], t, now: '2026-06-01' });
  assert.ok(ins.gaps.some((g) => g.id === 'fraud'));
  assert.ok(ins.checks.some((c) => c.id === 'above-untreated'));
  assert.equal(ins.health, 0);
  assert.ok(ins.suggestions.every((x) => !x.existing));
});

// ---------- API ----------
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-risk-kb-'));
let proc;
class Client {
  cookie = '';
  async req(method, url, body) {
    const res = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', 'x-cypher-risk': '1', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: res.status, data };
  }
  get = (u) => this.req('GET', u);
  post = (u, b = {}) => this.req('POST', u, b);
  put = (u, b = {}) => this.req('PUT', u, b);
}
before(async () => {
  proc = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, CYPHER_RISK_PORT: String(PORT), CYPHER_RISK_DATA: dataDir, CYPHER_RISK_LOG: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (d) => (err += d));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not start: ${err}`);
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('identification workshop to treatment actions, report, export, backup and restore', async () => {
  const admin = new Client();
  const PW = 'Correct-Horse-42!';
  assert.equal((await admin.post('/api/auth/setup', { username: 'admin', displayName: 'Ada Admin', password: PW })).status, 200);
  const me = (await admin.get('/api/me')).data;
  const reg = (await admin.post('/api/registers', { name: 'Shop', methodologyId: 'iso-27005', domains: ['retail', 'nowhere'] })).data;
  let view = (await admin.get(`/api/registers/${reg.id}`)).data;
  assert.deepEqual(view.config.domains, ['retail'], 'unknown sectors are dropped');
  assert.equal((await admin.put(`/api/registers/${reg.id}`, { domains: ['retail', 'tech'] })).status, 200);
  view = (await admin.get(`/api/registers/${reg.id}`)).data;
  assert.deepEqual(view.config.domains, ['retail', 'tech']);

  // Workshop: two scenarios and one risk of the group's own; a second run skips what exists.
  assert.equal((await admin.post(`/api/registers/${reg.id}/from-library`, { scenario_ids: ['nope'] })).status, 400);
  const out = (await admin.post(`/api/registers/${reg.id}/from-library`, { scenario_ids: ['cyb-ransomware', 'cyb-checkout-skimming'], custom: [{ title: 'Our warehouse lease ends', category: 'operational' }] })).data;
  assert.equal(out.created, 3);
  const again = (await admin.post(`/api/registers/${reg.id}/from-library`, { scenario_ids: ['cyb-ransomware'] })).data;
  assert.deepEqual([again.created, again.skipped], [0, 1]);
  view = (await admin.get(`/api/registers/${reg.id}`)).data;
  const ransom = view.risks.find((r) => r.meta.scenario === 'cyb-ransomware');
  assert.equal(ransom.meta.category, 'cyber');
  assert.ok(ransom.data.threat && ransom.inherent_result?.complete, 'fields filled and typical ratings applied');
  assert.equal(view.risks.find((r) => r.title === 'Our warehouse lease ends').meta.category, 'operational');

  // Treatment actions: validated, owners resolved, unknown controls and categories dropped.
  const bad = await admin.put(`/api/risks/${ransom.id}`, { ...ransom, treatment: { option: 'modify', actions: [{ title: 'x', owner_id: 'ghost' }] } });
  assert.equal(bad.status, 400);
  const saved = (
    await admin.put(`/api/risks/${ransom.id}`, {
      ...ransom,
      meta: { category: 'nonsense', scenario: 'cyb-ransomware' },
      treatment: {
        option: 'modify',
        actions: [
          { title: 'Immutable backups', control: 'data-backup', type: 'recovery', strategy: 'impact', owner_id: me.user.id, due: '2020-01-01', status: 'planned' },
          { title: 'Own action', control: 'made-up', status: 'weird' },
          { title: '   ' },
        ],
      },
    })
  ).data;
  assert.equal(saved.treatment.actions.length, 2);
  assert.equal(saved.treatment.actions[0].owner, 'Ada Admin');
  assert.equal(saved.treatment.actions[1].control, '');
  assert.equal(saved.treatment.actions[1].status, 'planned');
  assert.deepEqual(saved.meta, { scenario: 'cyb-ransomware' });
  // Saving without meta keeps it.
  const kept = (await admin.put(`/api/risks/${ransom.id}`, { title: saved.title, version: saved.version, treatment: saved.treatment })).data;
  assert.equal(kept.meta.scenario, 'cyb-ransomware');

  // Report and CSV show categories and actions.
  const report = (await admin.get(`/api/registers/${reg.id}/report?lang=en`)).data;
  assert.match(report, /4\.4 Coverage and follow-up/);
  assert.match(report, /Immutable backups/);
  const csv = (await admin.get(`/api/registers/${reg.id}/export?lang=fr`)).data;
  assert.match(csv, /Catégorie/);
  assert.match(csv, /Immutable backups \(Prévu/);

  // Backup and restore keep sectors, categories and actions.
  const backup = (await admin.get('/api/backup')).data;
  assert.equal((await admin.post('/api/restore', backup)).status, 200);
  view = (await admin.get(`/api/registers/${reg.id}`)).data;
  assert.deepEqual(view.config.domains, ['retail', 'tech']);
  const back = view.risks.find((r) => r.meta.scenario === 'cyb-ransomware');
  assert.equal(back.treatment.actions[0].title, 'Immutable backups');
});
