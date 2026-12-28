// Demo registers: an invented company with its assets, risks at every stage, indicators and frameworks, to try
// CYPHER-Risk before using it for real.
import crypto from 'node:crypto';
import { DEMO_COMPANIES } from '../core/demo.js';
import { DEFAULT_ASSET_CONFIG } from '../core/assets.js';
import { scenarioById, riskFromScenario, suggestControls, actionFor, estimateResidual, strategyOfOption } from '../core/kb/index.js';
import { CLAUSES } from '../core/suppliers.js';
import { frameworkById } from '../core/libraries.js';
import { cleanContract, cleanSupplier } from './suppliers.js';
import { cleanIncident, cleanLevel, cleanSubcontractor, withValue } from './supplierlife.js';
import { cleanDocument, cleanFinding, newAssessment } from './assessments.js';
import { PROOFS, proposedFindings, scoreOf } from '../core/questionnaire.js';
import { tierOf } from '../core/suppliers.js';
import { assetRegisterView, cleanAsset, cleanRisk, scoreRisk } from './services.js';

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Creates the registers of a company with `method` and returns the risk register. */
export function createDemo(store, method, user, t, company = DEMO_COMPANIES.shop) {
  const { domains } = company;
  const note = t('An invented company, to try CYPHER-Risk. Change anything, then delete the register when you no longer need it.');
  return store.tx(() => {
    const config = structuredClone(DEFAULT_ASSET_CONFIG);
    for (const x of [...config.types, ...config.criteria, ...config.scale]) x.label = t(x.label);
    const inventory = store.createRegister({ id: crypto.randomUUID(), name: `${t(company.title)} · ${t('assets')}`, description: note, owner: user.display_name, kind: 'asset', config, userId: user.id });
    const assets = new Map();
    for (const [key, name, type, confidentiality, integrity, availability] of company.assets) {
      assets.set(key, store.saveAsset(cleanAsset(store, { name: t(name), type, owner_id: user.id, valuation: { confidentiality, integrity, availability } }, null, inventory, config), user.id, { audit: false }).id);
    }
    for (const [key, , , , , , supports] of company.assets) if (supports.length) store.setSupports(assets.get(key), supports.map((k) => assets.get(k)));

    const reg = store.createRegister({
      id: crypto.randomUUID(),
      name: t(company.title),
      description: note,
      scope: t(company.scope),
      owner: user.display_name,
      methodology: method,
      config: { domains, frameworks: company.frameworks.filter((id) => frameworkById.has(id)) },
      assetRegisterId: inventory.id,
      userId: user.id,
    });
    const phases = method.components.process.phases.map((p) => p.id);
    const phase = (id) => (phases.includes(id) ? id : phases[0]);
    const ids = [];
    company.risks.forEach(([id, stage, on], i) => {
      const draft = riskFromScenario(method, scenarioById.get(id), { t });
      const risk = { ...draft, owner_id: user.id, owner: user.display_name, stage: phase('identify'), status: 'open', review_date: inDays(60 + 10 * i), asset_ids: on.map((k) => assets.get(k)) };
      if (stage !== 'identified') {
        const option = method.components.treatment.options.find((o) => ['reduce', 'likelihood', 'impact'].includes(strategyOfOption(o.id)))?.id ?? method.components.treatment.options[0].id;
        const controls = suggestControls({ ...draft, treatment: { option } }, method, { domains, t, limit: stage === 'reviewed' ? 3 : 4 });
        const done = { decided: 0, progress: 1, reviewed: controls.length }[stage];
        const actions = controls.map((x, n) =>
          // One late action, so that the dashboard has something to point at.
          actionFor(x.control, option, t, { owner_id: user.id, cost: [1500, 6000, 20000][x.control.effort - 1] * (1 + (i % 3) / 2), status: n < done ? 'done' : n === done && stage === 'progress' ? 'in progress' : 'planned', due: inDays(n < done ? -20 + n : i === 0 && n === done ? -3 : 20 + 15 * n) }),
        );
        risk.treatment = { option, plan: '', owner_id: user.id, due: actions.at(-1)?.due ?? '', actions };
        risk.status = stage === 'reviewed' ? 'monitoring' : 'in treatment';
        risk.stage = phase(stage === 'reviewed' ? 'monitor' : 'treat');
        risk.residual = estimateResidual(method, draft.inherent, actions);
      }
      ids.push(store.saveRisk(scoreRisk(method, cleanRisk(store, risk, null, reg)), user.id).id);
    });
    for (const [name, on, answers, contract, review, life] of company.suppliers) {
      const text = (x) => (x ? t(x) : '');
      const s = store.saveSupplier({ ...cleanSupplier({ ...answers, name: t(name), description: note, critical_function: text(answers.critical_function), alternative: text(answers.alternative), review_date: inDays(answers.review) }, { demo: inventory.id }), owner_id: user.id }, user.id);
      for (const k of on) store.linkSupplier('asset', s.id, assets.get(k), true);
      if (review) assessDemo(store, s, review, user, t, inventory.id);
      if (life) lifeDemo(store, s.id, life, user, t);
      if (!contract) continue;
      const [title, start, end, renewal, notice_days, amount, missing] = contract;
      const clauses = Object.fromEntries(Object.keys(CLAUSES).map((k) => [k, missing.includes(k) ? 'no' : 'yes']));
      store.saveContract({ ...cleanContract({ title: t(title), start: inDays(start), end: inDays(end), renewal, notice_days, amount, currency: 'EUR', clauses }, null), supplier_id: s.id });
    }
    company.indicators.forEach(([name, unit, direction, warn, alert, every, values], i) => {
      const ind = store.saveIndicator({ id: crypto.randomUUID(), register_id: reg.id, risk_id: ids[i], name: t(name), owner_id: user.id, unit: unit ? t(unit) : '', direction, warn, alert, every, help: '' });
      values.forEach((value, n) => store.saveIndicatorValue(ind.id, { day: inDays((n - values.length + 1) * every - 2), value }, user.id));
    });
    return store.getRegister(reg.id);
  });
}

/** What happened since the approval: an incident, a service level, subcontractors. */
function lifeDemo(store, id, { incident, level, subs = [] }, user, t) {
  const s = store.getSupplier(id);
  store.saveSupplier(
    {
      ...s,
      incidents: incident ? [cleanIncident({ title: t(incident[0]), kind: incident[1], severity: incident[2], date: inDays(-incident[3]), told: inDays(-incident[4]), end: incident[5] ? inDays(-incident[5]) : '', status: incident[5] ? 'closed' : 'open' }, null, user)] : [],
      levels: level ? [level[4].reduce((l, value, i, all) => withValue(l, { value, day: inDays(-30 * (all.length - 1 - i)) }), cleanLevel({ name: t(level[0]), unit: t(level[1]), direction: level[2], target: level[3] }))] : [],
      // Known since the approval: they do not call for a new assessment.
      subcontractors: subs.map(([name, service, country, key]) => ({ ...cleanSubcontractor({ name: t(name), service: t(service), country: t(country), key, data: true }), at: new Date(Date.now() - 60 * 86400000).toISOString() })),
    },
    user.id,
  );
}

/** A questionnaire at the stage given, with its findings and the decision that followed. */
function assessDemo(store, s, { stage, weak = {}, due = -25, state = null, until = 0, proof = null }, user, t, inventoryId) {
  const documents = proof ? [{ ...cleanDocument({ kind: proof, name: t(PROOFS[proof].label), until: inDays(45) }, null), by: user.display_name }] : [];
  // The tier it really had, with what relies on it: otherwise it would seem to have become more critical since.
  const linked = new Set(store.supplierAssetLinks().filter((x) => x.supplier_id === s.id).map((x) => x.asset_id));
  const view = assetRegisterView(store, inventoryId);
  const values = view.assets.filter((x) => linked.has(x.id)).map((x) => (x.effective_criticality ?? 0) / view.config.scale.length);
  const tier = tierOf(s, Math.max(0, ...values) || null, t).tier;
  const a = newAssessment({ ...s, tier, documents }, { due: inDays(due), lang: t.lang }, user);
  if (stage !== 'sent') {
    a.answers = Object.fromEntries(a.questions.map((q) => [q.id, { a: weak[q.id] ?? 'yes', c: '' }]));
    Object.assign(a, { status: stage, answered_at: new Date(Date.now() - 24 * 86400000).toISOString(), respondent: { name: 'Sam Weber', role: '', email: '', at: inDays(-24) } });
  }
  if (stage === 'closed') Object.assign(a, { closed_at: new Date(Date.now() - 20 * 86400000).toISOString(), closed_by: user.display_name, note: '' });
  store.saveAssessment(a);
  const found = stage === 'closed' ? proposedFindings(a, t) : [];
  // The first one is late, so that there is something to follow up.
  found.forEach((f, i) => store.saveFinding({ ...cleanFinding({ text: f.text, severity: f.severity, controls: f.controls, due: inDays(i || state === 'approved' ? 30 + 20 * i : -4), status: i === 1 ? 'doing' : 'open' }, null), question: f.question, assessment_id: a.id, supplier_id: s.id, owner_id: user.id }));
  const reason = { approved: t('The service is needed and the answers are good.'), conditional: t('The service is needed. The findings have to be fixed in time.') }[state];
  const decisions = state ? [{ id: crypto.randomUUID(), state, reason, until: inDays(until), conditions: state === 'conditional' ? found.map((f) => ({ text: f.text, due: '' })) : [], at: new Date(Date.now() - 18 * 86400000).toISOString(), by: user.display_name, by_id: user.id, tier, score: scoreOf(a).score, open: found.length }] : [];
  store.saveSupplier({ ...store.getSupplier(s.id), documents, decisions }, user.id);
}
