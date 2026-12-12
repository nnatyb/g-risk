// Mind maps for every workspace. Each builder turns live data into a tree whose nodes carry a task
// status, so users can see every activity involved in the step they are working on and what is left.
// Every builder takes an optional translator `t` (English by default). Node ids never depend on it.

import { SCORING_MODELS, sortedLevels } from './engine.js';
import { bandsOf, currentResult, resultOf, formatScore } from './stats.js';
import { SLOTS } from './compose.js';
import { makeT } from './i18n.js';

const EN = makeT('en');

const today = () => new Date().toISOString().slice(0, 10);
const riskHref = (reg, r) => `#/registers/${reg.id}/risks/${r.id}`;
const short = (s, n = 60) => {
  const str = String(s ?? '').replace(/\s+/g, ' ').trim();
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
};
// Dates in notes and labels: ISO in English (as before), the reader's format otherwise.
const day = (t, iso) => (t.lang === 'en' ? iso : t.date(iso));

function prefixIds(node, prefix) {
  return { ...node, id: prefix + node.id, children: node.children?.map((k) => prefixIds(k, prefix)) };
}

// ---------- per-risk tasks (shared by maps and lists) ----------
export function riskTasks(risk, method, t = EN) {
  const c = method.components;
  const tasks = [];
  const missingRequired = c.fields.filter((f) => f.required && !String(risk.data?.[f.id] ?? '').trim());
  tasks.push({ id: 'describe', label: t('Describe the risk'), status: missingRequired.length ? 'warn' : 'done', note: missingRequired.length ? t('Missing: {fields}', { fields: missingRequired.map((f) => f.label).join(', ') }) : '' });
  tasks.push({ id: 'owner', label: t('Assign a risk owner'), status: risk.owner || risk.owner_id ? 'done' : 'warn' });
  const ih = resultOf(risk, 'inherent');
  tasks.push({ id: 'inherent', label: t('Assess inherent risk'), status: ih ? 'done' : 'todo' });
  const bands = bandsOf(method);
  const appetite = bands.findIndex((b) => b.id === c.levels.appetite);
  const above = ih?.band && appetite >= 0 && bands.findIndex((b) => b.id === ih.band.id) > appetite;
  tasks.push({ id: 'treatment', label: t('Decide treatment'), status: risk.treatment?.option ? 'done' : above ? 'alert' : ih ? 'todo' : 'todo', note: above && !risk.treatment?.option ? t('Above risk appetite') : '' });
  if (risk.treatment?.option) {
    const overdue = risk.treatment.due && risk.treatment.due < today() && risk.status !== 'closed';
    const acts = (risk.treatment.actions ?? []).filter((a) => a.status !== 'cancelled');
    const lateActs = acts.filter((a) => a.status !== 'done' && a.due && a.due < today());
    const planned = risk.treatment.plan || acts.length;
    const late = overdue || lateActs.length;
    tasks.push({
      id: 'plan',
      label: t('Plan treatment actions'),
      status: planned ? (late ? 'alert' : 'done') : 'todo',
      note: lateActs.length ? t.n(lateActs.length, '{n} action overdue', '{n} actions overdue') : overdue ? t('Due {date}', { date: day(t, risk.treatment.due) }) : acts.length ? t('{done} of {n} done', { done: acts.filter((a) => a.status === 'done').length, n: acts.length }) : '',
    });
    tasks.push({ id: 'residual', label: t('Assess residual risk'), status: resultOf(risk, 'residual') ? 'done' : 'todo' });
  }
  const overdueReview = risk.review_date && risk.review_date < today() && risk.status !== 'closed';
  tasks.push({
    id: 'review',
    label: t('Schedule next review'),
    status: !risk.review_date ? 'todo' : overdueReview ? 'alert' : 'done',
    note: overdueReview ? t('Overdue since {date}', { date: day(t, risk.review_date) }) : risk.review_date ? t('Next: {date}', { date: day(t, risk.review_date) }) : '',
  });
  return tasks;
}

// ---------- methodology ----------
export function methodologyMap(m, { provenance = false, library = [], t = EN } = {}) {
  const c = m.components;
  const sourceName = (slot, itemId) => {
    if (!provenance || !m.provenance) return '';
    const id = itemId ? m.provenance[slot]?.[itemId] : m.provenance[slot];
    return library.find((x) => x.id === id)?.name ?? id ?? '';
  };
  const from = (slot, itemId) => {
    const name = sourceName(slot, itemId);
    return name ? t('from {name}', { name }) : '';
  };
  const label = (slot) => t(SLOTS[slot].label) + (provenance && SLOTS[slot].kind === 'whole' && sourceName(slot) ? ` · ${short(sourceName(slot), 22)}` : '');
  return {
    id: 'm',
    label: m.name,
    note: m.summary,
    children: [
      { id: 'process', label: label('process'), note: from('process'), children: c.process.phases.map((p, i) => ({ id: `ph-${p.id}`, label: `${i + 1}. ${p.name}`, note: p.description })) },
      { id: 'fields', label: t(SLOTS.fields.label), children: c.fields.map((f) => ({ id: `f-${f.id}`, label: f.label + (f.required ? ' *' : ''), note: [f.help, from('fields', f.id)].filter(Boolean).join(' — ') })) },
      {
        id: 'factors',
        label: t(SLOTS.factors.label),
        children: c.factors.map((f) => ({
          id: `fa-${f.id}`,
          label: f.inScore === false ? t('{label} (info)', { label: f.label }) : f.label,
          note: [f.help, from('factors', f.id)].filter(Boolean).join(' — '),
          collapsed: true,
          children: [
            ...(f.dimensions ?? []).map((d) => ({ id: `fa-${f.id}-d-${d.id}`, label: t('Area: {label}', { label: d.label }) + (d.weight ? ` ×${d.weight}` : '') })),
            ...(f.scale.type === 'ordinal'
              ? sortedLevels(f.scale).map((l) => ({ id: `fa-${f.id}-l-${l.value}`, label: `${l.value} — ${l.label}`, note: l.description }))
              : [{ id: `fa-${f.id}-range`, label: t('Range estimate ({unit})', { unit: String(f.scale.unit) }) }]),
          ],
        })),
      },
      { id: 'scoring', label: label('scoring'), note: from('scoring'), children: [{ id: 'sc-model', label: short(SCORING_MODELS[c.scoring.model] ? t(SCORING_MODELS[c.scoring.model]) : undefined, 48), note: c.scoring.params?.note }] },
      { id: 'levels', label: label('levels'), note: from('levels'), children: bandsOf(m).map((b) => ({ id: `lv-${b.id}`, label: b.id === c.levels.appetite ? t('{label} (appetite)', { label: b.label }) : b.label, note: b.action, color: b.color })) },
      { id: 'treatment', label: label('treatment'), note: from('treatment'), children: c.treatment.options.map((o) => ({ id: `tr-${o.id}`, label: o.label, note: o.description })) },
      { id: 'monitoring', label: label('monitoring'), note: from('monitoring'), children: (c.monitoring?.practices ?? []).map((p, i) => ({ id: `mo-${i}`, label: short(p, 44), note: p })) },
    ],
  };
}

// ---------- register ----------
const UNASSIGNED = '\u0000unassigned';

export function registerMap(reg, risks, t = EN) {
  const m = reg.methodology;
  const c = m.components;
  const bands = bandsOf(m);
  const node = (r) => ({ id: `r-${r.id}`, label: `${r.ref} ${short(r.title, 36)}`, href: riskHref(reg, r), note: currentResult(r)?.band?.label ?? t('Not assessed') });

  const allTasks = risks.map((r) => ({ r, tasks: riskTasks(r, m, t) }));
  const group = (id, label, taskId, statuses) => {
    const hits = allTasks.filter(({ tasks }) => tasks.some((task) => task.id === taskId && statuses.includes(task.status)));
    const worst = hits.some(({ tasks }) => tasks.some((task) => task.id === taskId && task.status === 'alert')) ? 'alert' : statuses.includes('warn') ? 'warn' : 'todo';
    return {
      id: `t-${id}`,
      label: hits.length ? `${label} (${hits.length})` : t('{label}: all done', { label }),
      status: hits.length ? worst : 'done',
      collapsed: hits.length > 6,
      children: hits.map(({ r, tasks }) => ({ ...node(r), id: `t-${id}-${r.id}`, status: tasks.find((task) => task.id === taskId).status, note: tasks.find((task) => task.id === taskId).note || undefined })),
    };
  };

  const stageIds = new Set(c.process.phases.map((p) => p.id));
  const unplaced = risks.filter((r) => !stageIds.has(r.stage));
  const process = {
    id: 'process',
    label: t('Process'),
    children: [
      ...c.process.phases.map((p, i) => {
        const here = risks.filter((r) => r.stage === p.id);
        return { id: `ph-${p.id}`, label: `${i + 1}. ${p.name}${here.length ? ` (${here.length})` : ''}`, note: p.description, collapsed: here.length > 5, children: here.map(node) };
      }),
      ...(unplaced.length ? [{ id: 'ph-none', label: t('Not placed in a phase ({n})', { n: unplaced.length }), status: 'warn', collapsed: unplaced.length > 5, children: unplaced.map(node) }] : []),
    ],
  };

  const today0 = today();
  const reviews = risks.filter((r) => r.review_date && r.status !== 'closed').sort((a, b) => a.review_date.localeCompare(b.review_date)).slice(0, 8);

  // Grouped by owner name; risks without one go under a fixed key so node ids don't depend on the language.
  const owners = {};
  for (const r of risks.filter((x) => x.treatment?.option)) (owners[r.treatment.owner || r.owner || UNASSIGNED] ??= []).push(r);
  const ownerId = (owner) => (owner === UNASSIGNED ? 'Unassigned' : owner);
  const ownerLabel = (owner) => (owner === UNASSIGNED ? t('Unassigned') : owner);
  const treatLabels = Object.fromEntries(c.treatment.options.map((o) => [o.id, o.label]));

  return {
    id: 'reg',
    label: reg.name,
    note: reg.description,
    children: [
      {
        id: 'tasks',
        label: t('Open tasks'),
        children: [
          group('describe', t('Complete risk descriptions'), 'describe', ['warn']),
          group('owner', t('Assign owners'), 'owner', ['warn']),
          group('inherent', t('Assess inherent risk'), 'inherent', ['todo']),
          group('treatment', t('Decide treatment'), 'treatment', ['todo', 'alert']),
          group('plan', t('Plan treatment actions'), 'plan', ['todo', 'alert']),
          group('residual', t('Assess residual risk'), 'residual', ['todo']),
          group('review', t('Reviews to schedule or overdue'), 'review', ['todo', 'alert']),
        ],
      },
      process,
      {
        id: 'levels',
        label: t('Risks by current level'),
        children: [
          ...bands
            .slice()
            .reverse()
            .map((b) => {
              const here = risks.filter((r) => currentResult(r)?.band?.id === b.id);
              return { id: `lv-${b.id}`, label: `${b.label} (${here.length})`, color: b.color, note: b.action, collapsed: here.length > 6, children: here.map(node) };
            }),
          ...(risks.some((r) => !currentResult(r)) ? [{ id: 'lv-none', label: t('Not assessed ({n})', { n: risks.filter((r) => !currentResult(r)).length }), status: 'todo', collapsed: true, children: risks.filter((r) => !currentResult(r)).map(node) }] : []),
        ],
      },
      {
        id: 'treat',
        label: t('Treatment actions'),
        children: Object.entries(owners).map(([owner, rs]) => ({
          id: `ow-${ownerId(owner)}`,
          label: `${ownerLabel(owner)} (${rs.length})`,
          collapsed: rs.length > 6,
          children: rs.map((r) => ({
            ...node(r),
            id: `ow-${ownerId(owner)}-${r.id}`,
            label: t('{ref} {option}: {title}', { ref: String(r.ref), option: treatLabels[r.treatment.option] ?? r.treatment.option, title: short(r.title, 28) }),
            status: r.treatment.due && r.treatment.due < today0 && r.status !== 'closed' ? 'alert' : r.treatment.plan ? 'done' : 'todo',
            note: [r.treatment.plan, r.treatment.due ? t('Due {date}', { date: day(t, r.treatment.due) }) : ''].filter(Boolean).join(' — '),
          })),
        })),
      },
      {
        id: 'monitor',
        label: t('Monitoring & review'),
        children: [
          ...reviews.map((r) => ({ ...node(r), id: `rv-${r.id}`, label: `${day(t, r.review_date)} · ${r.ref} ${short(r.title, 26)}`, status: r.review_date < today0 ? 'alert' : 'info' })),
          ...(c.monitoring?.practices ?? []).map((p, i) => ({ id: `mp-${i}`, label: short(p, 44), note: p })),
        ],
      },
      { id: 'method', label: t('Method: {name}', { name: short(m.name, 30) }), href: `#/methodologies/${m.id}`, collapsed: true, children: methodologyMap(m, { t }).children.map((n) => prefixIds(n, 'mm-')) },
    ],
  };
}

// ---------- single risk ----------
export function riskMap(risk, reg, others = [], t = EN) {
  const m = reg.methodology;
  const c = m.components;
  const tasks = Object.fromEntries(riskTasks(risk, m, t).map((task) => [task.id, task]));
  const phaseIndex = c.process.phases.findIndex((p) => p.id === risk.stage);
  const today0 = today();
  const kv = (label, value) => t('{label}: {value}', { label, value });

  const assessment = (which) => {
    const res = resultOf(risk, which);
    const inputs = (which === 'residual' ? risk.residual : risk.inherent) ?? {};
    const kids = c.factors.map((f) => {
      const v = res?.values?.[f.id];
      const has = v !== null && v !== undefined;
      let text = t('not rated');
      if (has && typeof v === 'object') text = `${v.min} – ${v.likely} – ${v.max}`;
      else if (has) text = f.scale.levels?.find((l) => l.value === v)?.label ?? (t.lang === 'en' ? Number(v).toFixed(1) : t.num(Number(v), { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
      else if (inputs[f.id] && typeof inputs[f.id] === 'object') text = t('partly rated');
      return { id: `${which}-${f.id}`, label: kv(f.label, text), status: has ? 'done' : f.inScore === false ? undefined : 'todo' };
    });
    if (res) kids.unshift({ id: `${which}-result`, label: `${res.band?.label ?? '—'} · ${formatScore(m, res, t)}`, color: res.band?.color, status: 'info' });
    return kids;
  };

  const related = others
    .filter((o) => o.id !== risk.id)
    .map((o) => {
      const shared = c.fields.filter((f) => {
        const a = String(risk.data?.[f.id] ?? '').trim().toLowerCase();
        return a && a.length <= 80 && a === String(o.data?.[f.id] ?? '').trim().toLowerCase();
      });
      return { o, shared };
    })
    .filter((x) => x.shared.length)
    .sort((a, b) => b.shared.length - a.shared.length)
    .slice(0, 8);

  const cadenceBand = currentResult(risk)?.band;

  return {
    id: 'risk',
    label: risk.ref ? `${risk.ref} ${short(risk.title, 30)}` : short(risk.title || t('New risk'), 34),
    note: risk.title,
    children: [
      {
        id: 'stage',
        label: t('Process stage'),
        children: c.process.phases.map((p, i) => ({
          id: `st-${p.id}`,
          label: `${i + 1}. ${p.name}`,
          note: p.description,
          status: phaseIndex < 0 ? undefined : i < phaseIndex ? 'done' : i === phaseIndex ? 'info' : 'todo',
        })),
      },
      {
        id: 'ident',
        label: t('Identification'),
        status: tasks.describe.status,
        children: c.fields.map((f) => {
          const v = String(risk.data?.[f.id] ?? '').trim();
          return { id: `fd-${f.id}`, label: v ? kv(f.label, short(v, 34)) : f.label, note: v || f.help, status: v ? 'done' : f.required ? 'warn' : 'todo' };
        }),
      },
      { id: 'inherent', label: t('Inherent assessment'), status: tasks.inherent.status, children: assessment('inherent') },
      {
        id: 'treatment',
        label: t('Treatment'),
        status: tasks.treatment.status,
        children: [
          {
            id: 'tr-option',
            label: risk.treatment?.option ? t('Decision: {option}', { option: c.treatment.options.find((o) => o.id === risk.treatment.option)?.label ?? risk.treatment.option }) : t('Choose a treatment option'),
            status: tasks.treatment.status,
            note: tasks.treatment.note,
          },
          ...(risk.treatment?.option
            ? [
                { id: 'tr-plan', label: risk.treatment.plan ? t('Actions: {plan}', { plan: short(risk.treatment.plan, 34) }) : t('Describe the actions'), note: risk.treatment.plan, status: risk.treatment.plan ? 'done' : 'todo' },
                { id: 'tr-owner', label: t('Action owner: {name}', { name: risk.treatment.owner || risk.owner || '—' }), status: risk.treatment.owner || risk.owner ? 'done' : 'warn' },
                { id: 'tr-due', label: risk.treatment.due ? t('Due {date}', { date: day(t, risk.treatment.due) }) : t('Set a due date'), status: !risk.treatment.due ? 'todo' : risk.treatment.due < today0 && risk.status !== 'closed' ? 'alert' : 'done' },
              ]
            : c.treatment.options.map((o) => ({ id: `tro-${o.id}`, label: o.label, note: o.description }))),
        ],
      },
      ...(risk.treatment?.option ? [{ id: 'residual', label: t('Residual assessment'), status: tasks.residual?.status, children: assessment('residual') }] : []),
      {
        id: 'monitor',
        label: t('Monitoring'),
        status: tasks.review.status,
        children: [
          { id: 'mo-owner', label: risk.owner ? t('Risk owner: {name}', { name: risk.owner }) : t('Risk owner: not assigned'), status: tasks.owner.status },
          { id: 'mo-review', label: risk.review_date ? t('Next review: {date}', { date: day(t, risk.review_date) }) : t('Schedule the next review'), status: tasks.review.status, note: tasks.review.note },
          ...(cadenceBand?.reviewDays
            ? [{ id: 'mo-cadence', label: t.n(cadenceBand.reviewDays, 'Review every {n} day', 'Review every {n} days'), status: 'info', note: t('Cadence for {level}', { level: cadenceBand.label }) }]
            : []),
          ...(c.monitoring?.practices ?? []).slice(0, 4).map((p, i) => ({ id: `mo-p${i}`, label: short(p, 40), note: p })),
        ],
      },
      ...(related.length
        ? [{
            id: 'related',
            label: t('Related risks ({n})', { n: related.length }),
            children: related.map(({ o, shared }) => ({ id: `rel-${o.id}`, label: `${o.ref} ${short(o.title, 30)}`, href: riskHref(reg, o), note: t('Shares {fields}', { fields: shared.map((f) => f.label).join(', ') }), status: 'info' })),
          }]
        : []),
    ],
  };
}

// ---------- portfolio (dashboard) ----------
export function portfolioMap(orgName, items, t = EN) {
  return {
    id: 'portfolio',
    label: t('{org} risk portfolio', { org: orgName || t('Organization') }),
    children: items.map(({ reg, risks }) => {
      const m = reg.methodology;
      const bands = bandsOf(m);
      const allTasks = risks.flatMap((r) => riskTasks(r, m, t));
      const open = allTasks.filter((task) => task.status !== 'done').length;
      const urgent = allTasks.filter((task) => task.status === 'alert').length;
      return {
        id: `reg-${reg.id}`,
        label: `${short(reg.name, 30)} (${risks.length})`,
        href: `#/registers/${reg.id}`,
        status: urgent ? 'alert' : open ? 'todo' : risks.length ? 'done' : 'todo',
        note: `${m.name} — ${urgent ? t.n(open, '{n} open task, {urgent} urgent', '{n} open tasks, {urgent} urgent', { urgent }) : t.n(open, '{n} open task', '{n} open tasks')}`,
        collapsed: items.length > 4,
        children: [
          { id: `reg-${reg.id}-m`, label: t('Method: {name}', { name: short(m.name, 28) }), href: `#/methodologies/${m.id}` },
          {
            id: `reg-${reg.id}-t`,
            label: urgent ? t.n(open, '{n} open task · {urgent} urgent', '{n} open tasks · {urgent} urgent', { urgent }) : t.n(open, '{n} open task', '{n} open tasks'),
            status: urgent ? 'alert' : open ? 'todo' : 'done',
            href: `#/registers/${reg.id}?view=map`,
          },
          ...bands
            .slice()
            .reverse()
            .map((b) => ({ b, n: risks.filter((r) => currentResult(r)?.band?.id === b.id).length }))
            .filter((x) => x.n)
            .map(({ b, n }) => ({ id: `reg-${reg.id}-b-${b.id}`, label: t('{label}: {n}', { label: b.label, n }), color: b.color })),
        ],
      };
    }),
  };
}
