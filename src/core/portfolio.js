// The dashboard: widget catalog and layouts, and the figures behind the widgets. Every widget reads the same
// rows (one per risk, across the registers a person can see), so a choice made in one widget can filter the
// others. Shared by the server (layouts) and the browser (figures).
import { makeT, N_ } from './i18n.js';
import { bandsOf, currentResult, byScore } from './stats.js';
import { CATEGORIES, controlById } from './kb/index.js';
import { commonOf, commonLevels, exposureOf, DEFAULT_COMPARISON } from './money.js';
import { byTier, contractState } from './suppliers.js';
import { SEVERITIES } from './questionnaire.js';
import { recentIncidents, sharedAmong } from './supplierlife.js';
import { threatsOf, keyLabel } from './kb/analysis.js';

const EN = makeT('en');

// ---------- widgets and layouts ----------
export const SIZES = { s: N_('Small'), m: N_('Medium'), l: N_('Large'), xl: N_('Full width') };
export const METRICS = {
  risks: N_('Open risks'),
  above: N_('Above risk appetite'),
  unassessed: N_('Not assessed yet'),
  untreated: N_('Above appetite without a decision'),
  lateActions: N_('Overdue actions'),
  overdueReviews: N_('Reviews overdue'),
  newVulns: N_('New vulnerabilities to review'),
  mine: N_('Risks waiting on you'),
  registers: N_('Registers'),
  doneActions: N_('Actions completed'),
  exposure: N_('Expected yearly loss'),
  suppliers: N_('Critical suppliers'),
  suppliersLate: N_('Suppliers with something late or missing'),
  contracts: N_('Supplier contracts to decide'),
  findings: N_('Open supplier findings'),
  decisions: N_('Suppliers waiting for a decision'),
  incidents: N_('Supplier incidents going on'),
  reassess: N_('Suppliers to assess again'),
};

/** Widget types. `opts` lists the settings a widget has besides its title, size and register. */
export const WIDGETS = {
  metrics: { label: N_('Key figures'), help: N_('Headline numbers, each one opening its risks'), size: 'xl', icon: '🔢', opts: ['metrics'] },
  heatmap: { label: N_('Heat map'), help: N_('Likelihood by impact for one register; click a cell to filter'), size: 'm', icon: '▦', opts: ['which'] },
  levels: { label: N_('Risks by level'), help: N_('How many risks sit at each level'), size: 'm', icon: '▤', opts: ['which'] },
  common: { label: N_('Risks on the common scale'), help: N_('Every register on one five-level scale, whatever its method'), size: 'm', icon: '⚖', opts: [] },
  exposure: { label: N_('Yearly loss exposure'), help: N_('Expected yearly loss of the risks rated in money, in one currency'), size: 'm', icon: '💰', opts: ['count'] },
  trend: { label: N_('Trend'), help: N_('Open risks and risks above appetite, day by day'), size: 'm', icon: '📈', opts: ['days'] },
  categories: { label: N_('Risks by category'), help: N_('Where risks concentrate'), size: 'm', icon: '🗂', opts: [] },
  threats: { label: N_('Top threats'), help: N_('Threats that appear in the most risks, from the analysis maps and the library'), size: 'm', icon: '⚡', opts: ['count'] },
  top: { label: N_('Highest risks'), help: N_('The risks with the highest current level'), size: 'm', icon: '🔺', opts: ['count'] },
  mywork: { label: N_('My work'), help: N_('Risks and actions waiting on you'), size: 'm', icon: '✅', opts: ['count'] },
  actions: { label: N_('Treatment actions'), help: N_('Progress of the actions, and the next ones to finish, updated in place'), size: 'm', icon: '🛠', opts: ['count'] },
  reviews: { label: N_('Upcoming reviews'), help: N_('Overdue and coming risk reviews'), size: 's', icon: '📅', opts: ['count'] },
  owners: { label: N_('Workload by owner'), help: N_('Open risks per owner, and how many are above appetite'), size: 'm', icon: '👥', opts: ['count'] },
  assets: { label: N_('Most exposed assets'), help: N_('Assets affected by the most and the highest risks'), size: 'm', icon: '🖥', opts: ['count'] },
  controls: { label: N_('Shared controls'), help: N_('Controls that treat several risks at once'), size: 'm', icon: '🛡', opts: ['count'] },
  vulns: { label: N_('Vulnerabilities to review'), help: N_('Risks whose assets have new vulnerabilities'), size: 's', icon: '🐞', opts: ['count'] },
  sources: { label: N_('Asset platforms'), help: N_('The platforms that fill your asset registers: last synchronization, assets gone'), size: 's', icon: '🔗', opts: [] },
  events: { label: N_('Security events'), help: N_('Sign-in failures, deletions and other events to look at, for administrators'), size: 'm', icon: '📜', opts: ['count'] },
  indicators: { label: N_('Indicators'), help: N_('Key risk indicators that need a look, with their last values'), size: 'm', icon: '📟', opts: ['count'] },
  compliance: { label: N_('Compliance'), help: N_('How much of each framework is in place, register by register'), size: 'm', icon: '☑️', opts: [] },
  suppliers: { label: N_('Suppliers to look at'), help: N_('The most critical suppliers, and what is late or missing for each'), size: 'm', icon: '🤝', opts: ['count'] },
  dependence: { label: N_('Dependence on suppliers'), help: N_('How many of your services and data rely on each supplier; click one to see its risks everywhere'), size: 'm', icon: '🪢', opts: ['count'] },
  contracts: { label: N_('Supplier contracts'), help: N_('The next dates to renew, renegotiate or give notice'), size: 'm', icon: '📑', opts: ['count'] },
  findings: { label: N_('Supplier findings'), help: N_('What suppliers still have to fix, the late and most serious points first'), size: 'm', icon: '🔧', opts: ['count'] },
  incidents: { label: N_('Supplier incidents'), help: N_('What went wrong at suppliers in the last 12 months, and the ones to assess again'), size: 'm', icon: '🚨', opts: ['count'] },
  shared: { label: N_('Hidden dependencies'), help: N_('Companies and countries that several suppliers depend on'), size: 'm', icon: '🕸', opts: ['count'] },
  registers: { label: N_('Registers'), help: N_('Each register with its levels and progress'), size: 'm', icon: '📒', opts: [] },
  activity: { label: N_('Recent activity'), help: N_('What colleagues changed lately'), size: 's', icon: '🕑', opts: ['count'] },
  map: { label: N_('Portfolio mind map'), help: N_('Every register, its method and open tasks'), size: 'l', icon: '🧠', opts: [] },
  note: { label: N_('Note'), help: N_('Your own text: goals, links, reminders'), size: 's', icon: '📝', opts: ['text'] },
};

const W = (id, type, size, settings = {}) => ({ id, type, size, title: '', register: '', settings });
export const DEFAULT_LAYOUT = [
  W('w-metrics', 'metrics', 'xl', { metrics: ['risks', 'above', 'lateActions', 'overdueReviews', 'newVulns', 'mine'] }),
  W('w-mywork', 'mywork', 'm'),
  W('w-common', 'common', 'm'),
  W('w-levels', 'levels', 'm'),
  W('w-heatmap', 'heatmap', 'm'),
  W('w-actions', 'actions', 'm'),
  W('w-top', 'top', 'm'),
  W('w-categories', 'categories', 'm'),
  W('w-trend', 'trend', 'm'),
  W('w-exposure', 'exposure', 'm'),
  W('w-threats', 'threats', 'm'),
  W('w-suppliers', 'suppliers', 'm'),
  W('w-dependence', 'dependence', 'm'),
  W('w-map', 'map', 'xl'),
  W('w-registers', 'registers', 'm'),
  W('w-activity', 'activity', 'm'),
];

/** Ready-made dashboards to start from. Titles stay empty, so that they follow the reader's language. */
export const LAYOUTS = {
  overview: { label: N_('General'), help: N_('A bit of everything: your work, levels, trend and registers'), widgets: DEFAULT_LAYOUT },
  board: {
    label: N_('Board and management'),
    help: N_('The few figures a management meeting needs: appetite, losses, trend, compliance'),
    widgets: [
      W('b-metrics', 'metrics', 'xl', { metrics: ['risks', 'above', 'untreated', 'exposure', 'lateActions', 'suppliers'] }),
      W('b-common', 'common', 'm'),
      W('b-top', 'top', 'm', { count: 5 }),
      W('b-trend', 'trend', 'm', { days: 365 }),
      W('b-exposure', 'exposure', 'm'),
      W('b-suppliers', 'suppliers', 'm', { count: 5 }),
      W('b-compliance', 'compliance', 'm'),
      W('b-indicators', 'indicators', 'm', { count: 5 }),
      W('b-registers', 'registers', 'xl'),
    ],
  },
  thirdparty: {
    label: N_('Third parties'),
    help: N_('Suppliers: dependence, contracts to decide, and the risks tied to them'),
    widgets: [
      W('t-metrics', 'metrics', 'xl', { metrics: ['suppliers', 'suppliersLate', 'reassess', 'incidents', 'decisions', 'findings', 'contracts', 'above'] }),
      W('t-suppliers', 'suppliers', 'm', { count: 10 }),
      W('t-dependence', 'dependence', 'm', { count: 10 }),
      W('t-shared', 'shared', 'm', { count: 8 }),
      W('t-incidents', 'incidents', 'm', { count: 8 }),
      W('t-findings', 'findings', 'm', { count: 10 }),
      W('t-contracts', 'contracts', 'm', { count: 10 }),
      W('t-top', 'top', 'm', { count: 10 }),
      W('t-levels', 'levels', 'm'),
      W('t-actions', 'actions', 'm'),
    ],
  },
  practitioner: {
    label: N_('Day-to-day work'),
    help: N_('What to do next: your work, late actions, reviews, vulnerabilities, indicators'),
    widgets: [
      W('p-metrics', 'metrics', 'xl', { metrics: ['mine', 'unassessed', 'untreated', 'lateActions', 'overdueReviews', 'newVulns'] }),
      W('p-mywork', 'mywork', 'm', { count: 12 }),
      W('p-actions', 'actions', 'm', { count: 10 }),
      W('p-heatmap', 'heatmap', 'm'),
      W('p-indicators', 'indicators', 'm'),
      W('p-reviews', 'reviews', 's'),
      W('p-vulns', 'vulns', 's'),
      W('p-activity', 'activity', 's'),
      W('p-owners', 'owners', 'm'),
      W('p-controls', 'controls', 'm'),
    ],
  },
};

/** A safe layout from what was sent: known widgets and settings only, at most 40 widgets. */
export function cleanLayout(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const w of list.slice(0, 40)) {
    if (!WIDGETS[w?.type]) continue;
    const id = /^[\w-]{1,40}$/.test(w.id ?? '') && !seen.has(w.id) ? w.id : `w-${out.length}-${Math.random().toString(36).slice(2, 8)}`;
    seen.add(id);
    const s = w.settings ?? {};
    const opts = WIDGETS[w.type].opts;
    const settings = {};
    if (opts.includes('metrics') && Array.isArray(s.metrics)) settings.metrics = [...new Set(s.metrics)].filter((m) => METRICS[m]).slice(0, 10);
    if (opts.includes('which') && ['inherent', 'residual', 'current'].includes(s.which)) settings.which = s.which;
    if (opts.includes('days') && [30, 90, 180, 365].includes(Number(s.days))) settings.days = Number(s.days);
    if (opts.includes('count') && Number(s.count) >= 3 && Number(s.count) <= 30) settings.count = Math.round(Number(s.count));
    if (opts.includes('text')) settings.text = String(s.text ?? '').slice(0, 4000);
    out.push({ id, type: w.type, size: SIZES[w.size] ? w.size : WIDGETS[w.type].size, title: String(w.title ?? '').slice(0, 80), register: /^[\w-]{0,40}$/.test(w.register ?? '') ? (w.register ?? '') : '', settings });
  }
  return out;
}

// ---------- rows ----------
const isOpen = (r) => r.status !== 'closed';
const live = (r) => (r.treatment?.actions ?? []).filter((a) => a.status !== 'cancelled');

/** A level of one methodology as the dashboard compares it: its position from lowest (0) to highest (1). */
export function levelOf(method, res) {
  if (!res?.band) return null;
  const bands = bandsOf(method);
  const i = bands.findIndex((b) => b.id === res.band.id);
  const appetite = bands.findIndex((b) => b.id === method.components.levels?.appetite);
  // The same word can be another level elsewhere: "High" is the top of three levels in one method, the third of four in another.
  return { id: `${res.band.label} ${i + 1}/${bands.length}`, rank: i + 1, of: bands.length, label: res.band.label, color: res.band.color, pos: bands.length > 1 ? i / (bands.length - 1) : 1, above: appetite >= 0 && i > appetite };
}

/** One row per open risk: the risk with its register and everything widgets group or filter by. */
export function portfolioRows(registers, comparison = DEFAULT_COMPARISON, suppliers = []) {
  const tied = new Map();
  for (const s of suppliers) for (const id of s.risks) (tied.get(id) ?? tied.set(id, []).get(id)).push(s.id);
  return registers.flatMap((reg) =>
    reg.risks.filter(isOpen).map((r) => ({
      r,
      reg,
      level: levelOf(reg.methodology, currentResult(r)),
      common: commonOf(reg.methodology, currentResult(r), comparison),
      category: r.meta?.category ?? '',
      owner: r.owner_id || (r.owner ? `name:${r.owner}` : ''),
      ownerName: r.owner || '',
      threats: threatsOf(r),
      assets: r.asset_ids ?? [],
      suppliers: tied.get(r.id) ?? [],
      controls: live(r).map((a) => a.control).filter(Boolean),
    })),
  );
}

/** Filters: { register, level, category, owner, threat, asset, control, supplier, cell: { register, refs, label } }. */
export function matches(row, f, except = null) {
  const on = (k) => f[k] && k !== except;
  if (on('register') && row.reg.id !== f.register.value) return false;
  if (on('level') && (row.level?.id ?? '') !== f.level.value) return false;
  if (on('common') && String(row.common ?? '') !== f.common.value) return false;
  if (on('category') && row.category !== f.category.value) return false;
  if (on('owner') && row.owner !== f.owner.value) return false;
  if (on('threat') && !row.threats.includes(f.threat.value)) return false;
  if (on('asset') && !row.assets.includes(f.asset.value)) return false;
  if (on('supplier') && !row.suppliers.includes(f.supplier.value)) return false;
  if (on('control') && !row.controls.includes(f.control.value)) return false;
  if (on('cell') && !(f.cell.register === row.reg.id && f.cell.refs.includes(row.r.ref))) return false;
  return true;
}

// ---------- figures ----------
const count = (rows, keyOf) => {
  const m = new Map();
  for (const row of rows) for (const k of [keyOf(row)].flat()) m.set(k, [...(m.get(k) ?? []), row]);
  return m;
};

export function byLevel(rows, which = 'current') {
  const m = new Map();
  for (const row of rows) {
    const res = which === 'inherent' ? row.r.inherent_result : which === 'residual' ? row.r.residual_result : null;
    const level = which === 'current' ? row.level : levelOf(row.reg.methodology, res?.complete ? res : null);
    const k = level?.id ?? '';
    const e = m.get(k) ?? { id: k, label: level?.label ?? '', color: level?.color ?? '#b8c0cc', pos: level?.pos ?? -1, rank: level?.rank, of: level?.of, n: 0 };
    e.n++;
    m.set(k, e);
  }
  // Levels nobody is at still belong on the chart when there is a single methodology.
  const methods = new Map(rows.map((x) => [x.reg.methodology.id, x.reg.methodology]));
  if (methods.size === 1) {
    for (const band of bandsOf([...methods.values()][0])) {
      const l = levelOf([...methods.values()][0], { band });
      if (!m.has(l.id)) m.set(l.id, { ...l, n: 0 });
    }
  }
  const list = [...m.values()];
  return list.map((x) => ({ ...x, shared: x.rank > 0 && list.some((y) => y !== x && y.label === x.label) })).sort((a, b) => b.pos - a.pos);
}

export function byCategory(rows, t = EN) {
  const m = count(rows, (x) => x.category);
  return [...m].map(([id, list]) => ({ id, label: id ? t(CATEGORIES.find((c) => c.id === id)?.label ?? id) : t('No category'), icon: CATEGORIES.find((c) => c.id === id)?.icon ?? '·', n: list.length, above: list.filter((x) => x.level?.above).length })).sort((a, b) => b.n - a.n);
}
export function byOwner(rows, t = EN) {
  return [...count(rows, (x) => x.owner)].map(([id, list]) => ({ id, label: id ? list[0].ownerName : t('Unassigned'), n: list.length, above: list.filter((x) => x.level?.above).length })).sort((a, b) => b.n - a.n);
}
export function byThreat(rows, t = EN) {
  return [...count(rows, (x) => x.threats)].map(([id, list]) => ({ id, label: keyLabel(`th:${id}`, null, t), n: list.length, above: list.filter((x) => x.level?.above).length })).sort((a, b) => b.n - a.n || b.above - a.above);
}
export function byControl(rows, t = EN) {
  return [...count(rows, (x) => [...new Set(x.controls)])]
    .map(([id, list]) => {
      const acts = list.flatMap((x) => live(x.r).filter((a) => a.control === id));
      return { id, label: t(controlById.get(id)?.name ?? id), n: list.length, done: acts.filter((a) => a.status === 'done').length, total: acts.length, refs: list.map((x) => x.r.ref) };
    })
    .sort((a, b) => b.n - a.n || b.total - a.total);
}
export function byAsset(rows) {
  const info = new Map();
  for (const x of rows) for (const a of x.reg.assetRegister?.assets ?? []) info.set(a.id, { ...a, register: x.reg.assetRegister.id });
  return [...count(rows, (x) => x.assets)]
    .filter(([id]) => info.has(id))
    .map(([id, list]) => ({ id, label: `${info.get(id).ref} ${info.get(id).name}`, register: info.get(id).register, n: list.length, above: list.filter((x) => x.level?.above).length, worst: list.map((x) => x.level).filter(Boolean).sort((a, b) => b.pos - a.pos)[0] ?? null }))
    .sort((a, b) => b.above - a.above || b.n - a.n);
}
/** Suppliers in the scope of a widget: all of them, or those tied to one of the risks shown when it is narrowed. */
export const suppliersIn = (suppliers, rows, narrowed) => (narrowed ? suppliers.filter((s) => rows.some((x) => x.suppliers.includes(s.id))) : [...suppliers]).sort(byTier);
/** [{ f, s, late }]: open findings, late ones first, then by severity and date. */
export function findingRows(suppliers, now = new Date().toISOString().slice(0, 10)) {
  const rank = Object.keys(SEVERITIES);
  return suppliers
    .flatMap((s) => (s.findings ?? []).map((f) => ({ f, s, late: Boolean(f.due) && f.due < now })))
    .sort((a, b) => Number(b.late) - Number(a.late) || rank.indexOf(a.f.severity) - rank.indexOf(b.f.severity) || (a.f.due || '9').localeCompare(b.f.due || '9'));
}

/** Contracts with a date to decide, the nearest first: { c, s, state, decide }. */
export function contractRows(suppliers, now) {
  return suppliers
    .flatMap((s) => s.contracts.map((c) => ({ c, s, ...contractState(c, { now }) })))
    .filter((x) => ['running', 'soon', 'late', 'renewed'].includes(x.state))
    .sort((a, b) => a.decide.localeCompare(b.decide));
}
/** [{ x, s }]: incidents going on, then the others of the last 12 months, the most recent first. */
export const incidentRows = (suppliers, now) =>
  suppliers.flatMap((s) => recentIncidents(s, now).map((x) => ({ x, s }))).sort((a, b) => Number(b.x.status === 'open') - Number(a.x.status === 'open') || b.x.date.localeCompare(a.x.date));
/** What the suppliers have in common; a country only counts when it concerns an important supplier. */
export const sharedRows = (suppliers, t = EN) => sharedAmong(suppliers, t).filter((g) => g.kind === 'company' || g.suppliers.some((s) => s.tier === 1 || s.tier === 2));
export function topRows(rows) {
  return rows.filter((x) => x.level).sort((a, b) => (b.common ?? 0) - (a.common ?? 0) || b.level.pos - a.level.pos || byScore(a.r, b.r));
}

/** Every live action with its risk: { a, row, late, state: 'done'|'late'|'in progress'|'planned' }. */
export function actionRows(rows, now = new Date().toISOString().slice(0, 10)) {
  return rows.flatMap((row) =>
    live(row.r).map((a) => {
      const late = a.status !== 'done' && Boolean(a.due) && a.due < now;
      return { a, row, late, state: a.status === 'done' ? 'done' : late ? 'late' : a.status };
    }),
  );
}
export function reviewRows(rows, now = new Date().toISOString().slice(0, 10)) {
  return rows.filter((x) => x.r.review_date).map((row) => ({ row, date: row.r.review_date, late: row.r.review_date < now })).sort((a, b) => a.date.localeCompare(b.date));
}

/** What waits on one person: risks they own with something open, and their own actions not done. */
export function waitingOn(rows, userId, tasksOf) {
  const out = [];
  for (const row of rows) {
    const acts = actionRows([row]).filter((x) => x.a.owner_id === userId && x.state !== 'done');
    const owns = row.r.owner_id === userId;
    const treats = row.r.treatment?.owner_id === userId;
    if (!owns && !treats && !acts.length) continue;
    const open = owns || treats ? tasksOf(row).filter((x) => x.status !== 'done') : [];
    if (!open.length && !acts.length && !treats) continue;
    out.push({ row, open, acts, urgent: open.some((x) => x.status === 'alert') || acts.some((x) => x.late) });
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (b.row.level?.pos ?? -1) - (a.row.level?.pos ?? -1));
}

/** The risks behind each headline number. */
export function metricRows(id, rows, { userId, tasksOf, newVulns = {}, suppliers = [] } = {}) {
  switch (id) {
    case 'above':
      return rows.filter((x) => x.level?.above);
    case 'unassessed':
      return rows.filter((x) => !x.level);
    case 'untreated':
      return rows.filter((x) => x.level?.above && !x.r.treatment?.option);
    case 'lateActions':
      return actionRows(rows).filter((x) => x.late);
    case 'doneActions':
      return actionRows(rows).filter((x) => x.state === 'done');
    case 'overdueReviews':
      return reviewRows(rows).filter((x) => x.late);
    case 'newVulns':
      return rows.filter((x) => newVulns[x.r.id]);
    case 'exposure':
      return rows.filter((x) => currentResult(x.r)?.fair).sort((a, b) => currentResult(b.r).fair.mean - currentResult(a.r).fair.mean);
    case 'mine':
      return waitingOn(rows, userId, tasksOf);
    case 'suppliers':
      return suppliers.filter((s) => s.tier === 1 && s.status !== 'candidate');
    case 'suppliersLate':
      return suppliers.filter((s) => s.gaps.some((g) => g.level === 'alert'));
    case 'contracts':
      return contractRows(suppliers).filter((x) => ['soon', 'late'].includes(x.state));
    case 'findings':
      return findingRows(suppliers);
    case 'decisions':
      return suppliers.filter((s) => s.approval === 'requested');
    case 'incidents':
      return incidentRows(suppliers).filter(({ x }) => x.status === 'open');
    case 'reassess':
      return suppliers.filter((s) => s.reassess?.length);
    case 'registers':
      return [...new Set(rows.map((x) => x.reg))];
    default:
      return rows;
  }
}
export function metricValue(id, rows, ctx) {
  const list = metricRows(id, rows, ctx);
  return id === 'newVulns' ? list.reduce((s, x) => s + ctx.newVulns[x.r.id], 0) : list.length;
}

/** Open risks per step of the common scale, highest first, with the registers they come from. */
export function byCommon(rows) {
  const registers = (list) => [...count(list, (x) => x.reg.id)].map(([id, l]) => ({ id, name: l[0].reg.name, n: l.length })).sort((a, b) => b.n - a.n);
  const steps = [5, 4, 3, 2, 1].map((n) => ({ n, rows: rows.filter((x) => x.common === n) }));
  const none = rows.filter((x) => !x.common);
  return [...steps, ...(none.length ? [{ n: null, rows: none }] : [])].map((s) => ({ step: s.n, n: s.rows.length, above: s.rows.filter((x) => x.level?.above).length, registers: registers(s.rows) }));
}
export { commonLevels, exposureOf };

/** Counts of a register kept once a day for the trend. */
export function dailyCounts(method, risks) {
  const rows = portfolioRows([{ id: '', methodology: method, risks }]);
  const acts = actionRows(rows);
  return { open: rows.length, above: rows.filter((x) => x.level?.above).length, actions: acts.length, done: acts.filter((x) => x.state === 'done').length, late: acts.filter((x) => x.late).length };
}

/** Sum of the registers for each day; a register keeps its last known counts on days without a record. */
export function trendSeries(records, registerIds, days, now = new Date().toISOString().slice(0, 10)) {
  const ids = new Set(registerIds);
  const mine = records.filter((x) => ids.has(x.register_id)).sort((a, b) => a.day.localeCompare(b.day));
  if (!mine.length) return [];
  const from = new Date(Date.parse(now) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const last = new Map();
  for (const x of mine) if (x.day < from) last.set(x.register_id, x);
  const start = last.size ? from : mine.find((x) => x.day >= from)?.day ?? now;
  const out = [];
  for (let d = start; d <= now; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) {
    for (const x of mine) if (x.day === d) last.set(x.register_id, x);
    const sum = (k) => [...last.values()].reduce((s, x) => s + (x[k] ?? 0), 0);
    out.push({ day: d, open: sum('open'), above: sum('above') });
  }
  return out;
}
