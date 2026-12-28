// The working tables each method is known by: the FMEA worksheet, the five EBIOS RM workshops, the HAZOP record…
// One description serves the report, the Excel workbook and the pages. Tables are chosen from the fields a
// methodology has, so a method composed from several gets the tables of each.
import { makeT, N_ } from './i18n.js';
import { currencyOf } from './money.js';
import { isMoneyModel } from './engine.js';
import { resultOf } from './stats.js';

const EN = makeT('en');
const ACTION_STATUS = { planned: N_('Planned'), 'in progress': N_('In progress'), done: N_('Done') };

/**
 * [{ id, name, title, note, columns: [{ label, width }], rows }]: the tables of a method. The width is relative.
 * A cell is a text, a number, { date }, { band } or { money, currency }.
 */
export function worksheets(method, risks, t = EN) {
  const c = method.components;
  const field = new Map(c.fields.map((f) => [f.id, f]));
  const factor = new Map(c.factors.map((f) => [f.id, f]));
  const options = new Map(c.treatment.options.map((o) => [o.id, o.label]));
  const live = (r) => (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');
  const round = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : '');

  // ----- columns -----
  const F = (id, width = 16) => field.has(id) && { label: field.get(id).label, width, get: (r) => r.data?.[id] ?? '' };
  /** The rating of a factor; `short` for tables that use the letters everyone knows. */
  const R = (id, which = 'inherent', short = '') => factor.has(id) && { label: short || factor.get(id).label, width: short ? 4 : 8, get: (r) => round(resultOf(r, which)?.values?.[id]) };
  const REF = { label: t('Ref'), width: 6, get: (r) => r.ref };
  const TITLE = { label: t('Risk'), width: 20, get: (r) => r.title };
  const level = (which, label) => ({ label, width: 9, get: (r) => ({ band: resultOf(r, which)?.band ?? null }) });
  const score = (which, label) => ({ label, width: 6, get: (r) => round(resultOf(r, which)?.score) });
  const LEVEL = level('inherent', t('Level'));
  const AFTER = level('residual', t('Residual level'));
  const DECISION = { label: t('Decision'), width: 11, get: (r) => options.get(r.treatment?.option) ?? '' };
  const actions = (label) => ({ label, width: 22, get: (r) => live(r).map((a) => `• ${a.title} (${t(ACTION_STATUS[a.status] ?? a.status)})`).join('\n') });
  const ACTIONS = actions(t('Actions'));
  const OWNER = { label: t('Owner'), width: 10, get: (r) => r.treatment?.owner || r.owner || '' };
  const DUE = { label: t('Due'), width: 9, get: (r) => ({ date: r.treatment?.due || live(r).map((a) => a.due).filter(Boolean).sort().at(-1) || '' }) };
  const FOLLOW = [DECISION, ACTIONS, OWNER, DUE, AFTER];

  const has = (...ids) => ids.every((id) => field.has(id) || factor.has(id));
  const out = [];
  const add = (id, name, title, columns, { note = '', rows = risks, sort = null } = {}) => {
    const cols = columns.filter(Boolean);
    const list = sort ? [...rows].sort((a, b) => sort(b) - sort(a)) : rows;
    out.push({ id, name, title, note, columns: cols.map(({ label, width }) => ({ label, width })), rows: list.map((r) => cols.map((x) => x.get(r))) });
  };
  const highest = (r) => resultOf(r, 'inherent')?.normalized ?? -1;

  if (has('item', 'failure_mode', 'severity', 'occurrence', 'detection')) {
    add('fmea', t('FMEA'), t('FMEA worksheet'), [
      REF, F('item', 12), F('function', 12), F('failure_mode', 13), F('effect', 14), R('severity', 'inherent', 'S'), F('cause', 14), R('occurrence', 'inherent', 'O'), F('prevention_controls', 13), F('detection_controls', 13), R('detection', 'inherent', 'D'), score('inherent', t('RPN')),
      ACTIONS, OWNER, DUE, R('severity', 'residual', 'S’'), R('occurrence', 'residual', 'O’'), R('detection', 'residual', 'D’'), score('residual', t('RPN after')),
    ], { note: t('S: severity, O: occurrence, D: detection. RPN: risk priority number, S × O × D. The columns with ’ are the ratings after the actions. Highest RPN first.'), sort: highest });
  }
  if (has('node', 'guide_word', 'deviation')) {
    add('hazop', t('HAZOP'), t('HAZOP record'), [REF, F('node', 12), F('parameter', 9), F('guide_word', 9), F('deviation', 14), F('cause', 15), F('consequence', 15), F('safeguards', 15), R('severity', 'inherent', 'S'), R('likelihood', 'inherent', 'L'), LEVEL, actions(t('Recommendations')), OWNER, DUE, AFTER], { note: t('S: severity, L: likelihood.') });
  }
  if (has('feared_event', 'strategic_scenario')) {
    const of = (...ids) => ({ rows: risks.filter((r) => ids.some((id) => r.data?.[id])) });
    add('ebios-1', t('EBIOS RM 1'), t('Workshop 1: scope and security baseline'), [REF, F('business_value', 18), F('supporting_assets', 18), F('feared_event', 22), R('gravity'), F('baseline_gaps', 24)], of('business_value', 'supporting_assets', 'feared_event', 'baseline_gaps'));
    add('ebios-2', t('EBIOS RM 2'), t('Workshop 2: risk origins and target objectives'), [REF, F('risk_origin', 18), F('target_objective', 26), F('feared_event', 22), R('gravity')], of('risk_origin', 'target_objective'));
    add('ebios-3', t('EBIOS RM 3'), t('Workshop 3: strategic scenarios'), [REF, F('risk_origin', 14), F('target_objective', 18), F('ecosystem_path', 20), F('strategic_scenario', 28), R('gravity')], of('ecosystem_path', 'strategic_scenario'));
    add('ebios-4', t('EBIOS RM 4'), t('Workshop 4: operational scenarios'), [REF, F('strategic_scenario', 22), F('operational_scenario', 34), F('supporting_assets', 16), R('likelihood')], of('operational_scenario'));
    add('ebios-5', t('EBIOS RM 5'), t('Workshop 5: risk treatment'), [REF, TITLE, R('gravity'), R('likelihood'), LEVEL, ...FOLLOW], { sort: highest });
  }
  if (has('asset', 'threat', 'vulnerability') && factor.get('impact')?.role === 'impact') {
    const monarc = has('threat_probability', 'vulnerability_level');
    const dims = factor.get('impact').dimensions ?? [];
    const impact = dims.length ? dims.map((d) => ({ label: d.label, width: 7, get: (r) => r.inherent?.impact?.[d.id] ?? '' })) : [R('impact')];
    add(monarc ? 'monarc' : 'avt', t('Asset and threat'), monarc ? t('Information risks by asset, threat and vulnerability') : t('ISO/IEC 27005 analysis by asset, threat and vulnerability'), [
      REF, F('primary_asset', 12), F('asset', 13), F('threat', 15), F('vulnerability', 17), F('existing_controls', 16), ...impact, R('likelihood'), R('threat_probability'), R('vulnerability_level'), LEVEL, ...FOLLOW, F('control_reference', 11),
    ], { note: dims.length ? t('The columns before the likelihood are the impact on each criterion.') : '' });
  }
  if (has('top_event', 'threats', 'consequences')) {
    add('bowtie', t('Bow-tie'), t('Bow-tie barriers'), [REF, F('hazard', 13), F('threats', 18), F('preventive_barriers', 18), F('top_event', 15), F('recovery_barriers', 18), F('consequences', 18), F('escalation_factors', 16), LEVEL, ACTIONS, AFTER], { note: t('Read from left to right: threats, the barriers that stop them, the top event, the barriers that limit its consequences.') });
  }
  if (has('processing', 'feared_event_type')) {
    add('pia', t('Privacy'), t('Risks to people’s privacy'), [REF, F('processing', 14), F('personal_data', 14), F('feared_event_type', 12), F('risk_sources', 14), F('threats', 16), F('consequences', 18), F('existing_controls', 18), R('severity'), R('likelihood'), LEVEL, ...FOLLOW]);
  }
  if (has('stride_category')) {
    const order = field.get('stride_category').options ?? [];
    const at = (r) => order.indexOf(r.data?.stride_category);
    add('stride', t('STRIDE'), t('Threats by STRIDE category'), [REF, F('stride_category', 12), F('asset', 13), F('trust_boundary', 12), F('threat_source', 12), F('attack_path', 20), F('vulnerability', 16), F('existing_controls', 16), R('exploitability'), R('impact'), R('control_strength'), LEVEL, ...FOLLOW], { rows: [...risks].sort((a, b) => at(a) - at(b)) });
  }
  if (has('container', 'area_of_concern')) {
    add('allegro', t('OCTAVE Allegro'), t('Information asset risk worksheet'), [REF, F('asset', 13), F('security_requirements', 14), F('container', 13), F('area_of_concern', 17), F('actor', 11), F('means', 14), F('motive', 11), F('outcome', 12), F('consequences', 17), R('probability'), R('impact'), LEVEL, ...FOLLOW]);
  }
  if (has('potentiality', 'dissuasion')) {
    add('mehari', t('MEHARI'), t('MEHARI scenarios: intrinsic and residual seriousness'), [REF, TITLE, F('scenario_ref', 9), F('asset_type', 10), F('criterion', 9), F('event_type', 10), R('potentiality'), R('impact'), LEVEL, F('security_services', 18), ...['dissuasion', 'prevention', 'confinement', 'palliation'].map((id) => R(id, 'residual')), ...FOLLOW]);
  }
  if (isMoneyModel(method)) {
    const currency = currencyOf(method);
    const fair = (r, which, key) => resultOf(r, which)?.fair?.[key];
    const M = (which, key, label) => ({ label, width: 11, get: (r) => ({ money: fair(r, which, key) ?? NaN, currency }) });
    const extreme = risks.some((r) => Number.isFinite(fair(r, 'inherent', 'p999')));
    add('money', t('Loss figures'), t('Losses in money, risk by risk'), [
      REF, TITLE, { label: t('Loss events/yr'), width: 11, get: (r) => round(fair(r, 'inherent', 'lefMean')) },
      M('inherent', 'mean', t('Expected annual loss')), M('inherent', 'p10', 'P10'), M('inherent', 'p50', 'P50'), M('inherent', 'p90', 'P90'), extreme && M('inherent', 'p999', t('1-in-1,000-year loss (99.9%)')),
      LEVEL, DECISION, ACTIONS, M('residual', 'mean', t('Expected annual loss after treatment')), AFTER,
    ], { note: t('P10, P50, P90: the yearly loss stays below this amount in 10, 50 and 90 % of the simulated years. Highest expected loss first.'), sort: (r) => fair(r, 'inherent', 'mean') ?? -1 });
  }
  if (!out.length) {
    const short = c.fields.slice(0, 6).map((f) => F(f.id, f.type === 'textarea' ? 18 : 11));
    add('worksheet', t('Worksheet'), t('Assessment worksheet'), [REF, TITLE, ...short, ...c.factors.map((f) => R(f.id)), LEVEL, ...FOLLOW], { sort: highest });
  }
  return out;
}
