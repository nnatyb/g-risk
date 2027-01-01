// Validates a methodology document, whether built in, imported or composed from parts.
// Errors make a methodology unusable; warnings are shown but don't block saving.

import { FAIR_ROLES, LDA_ROLES, SCORING_MODELS, factorMax, sortedLevels } from './engine.js';
import { makeT } from './i18n.js';
import { isCurrency } from './money.js';

const EN = makeT('en');

export const FIELD_TYPES = ['text', 'textarea', 'select', 'number', 'date'];
export const AGGREGATIONS = ['max', 'min', 'avg', 'weighted_sum'];

const isStr = (s) => typeof s === 'string' && s.trim().length > 0;

function dupes(list) {
  const seen = new Set();
  const out = new Set();
  for (const x of list) (seen.has(x) ? out : seen).add(x);
  return [...out];
}

export function validateMethodology(doc, t = EN) {
  const errors = [];
  const warnings = [];
  const err = (path, msg) => errors.push({ path, msg });
  const warn = (path, msg) => warnings.push({ path, msg });

  if (!doc || typeof doc !== 'object') {
    return { valid: false, errors: [{ path: '', msg: t('Methodology must be an object') }], warnings };
  }
  if (!isStr(doc.name)) err('name', t('A name is required'));
  if (doc.id !== undefined && !/^[a-z0-9][a-z0-9-]{1,63}$/.test(doc.id)) {
    err('id', t('id must be 2–64 lowercase letters, digits or dashes'));
  }
  const c = doc.components;
  if (!c || typeof c !== 'object') {
    err('components', t('components are required'));
    return { valid: false, errors, warnings };
  }

  // Process
  const phases = c.process?.phases;
  if (!Array.isArray(phases) || !phases.length) err('process', t('At least one process phase is required'));
  else {
    phases.forEach((p, i) => {
      if (!isStr(p.id) || !isStr(p.name)) err(`process.phases[${i}]`, t('Each phase needs an id and a name'));
    });
    dupes(phases.map((p) => p.id)).forEach((d) => err('process', t('Duplicate phase id "{id}"', { id: String(d) })));
  }

  // Fields
  const fields = c.fields;
  if (!Array.isArray(fields)) err('fields', t('fields must be a list'));
  else {
    if (!fields.length) warn('fields', t('No identification fields: risks will only have a title'));
    fields.forEach((f, i) => {
      if (!isStr(f.id) || !isStr(f.label)) err(`fields[${i}]`, t('Each field needs an id and a label'));
      if (!FIELD_TYPES.includes(f.type)) err(`fields[${i}]`, t('Field "{id}" has unknown type "{type}"', { id: String(f.id), type: String(f.type) }));
      if (f.type === 'select' && !(Array.isArray(f.options) && f.options.length)) {
        err(`fields[${i}]`, t('Select field "{id}" needs options', { id: String(f.id) }));
      }
      if (f.prompts !== undefined && !(Array.isArray(f.prompts) && f.type === 'select' && f.prompts.length === f.options?.length)) {
        err(`fields[${i}]`, t('The checklist of "{id}" needs one question per option', { id: String(f.id) }));
      }
    });
    for (const f of fields) if (f.same !== undefined && !(f.same !== f.id && fields.some((x) => x.id === f.same && !x.same))) err('fields', t('Field "{id}" is linked to a field that does not exist or is itself linked', { id: String(f.id) }));
    dupes(fields.map((f) => f.id)).forEach((d) => err('fields', t('Duplicate field id "{id}"', { id: String(d) })));
  }

  // Factors
  const factors = Array.isArray(c.factors) ? c.factors : [];
  if (!Array.isArray(c.factors)) err('factors', t('factors must be a list'));
  const scored = factors.filter((f) => f.inScore !== false && f.effect !== 'modifier');
  const modifiers = factors.filter((f) => f.inScore !== false && f.effect === 'modifier');
  if (!scored.length) err('factors', t('At least one factor must count towards the score'));
  dupes(factors.map((f) => f.id)).forEach((d) => err('factors', t('Duplicate factor id "{id}"', { id: String(d) })));
  factors.forEach((f, i) => {
    const p = `factors[${i}]`;
    if (!isStr(f.id) || !isStr(f.label)) err(p, t('Each factor needs an id and a label'));
    const s = f.scale;
    if (!s || !['ordinal', 'range'].includes(s.type)) {
      err(p, t('Factor "{id}" needs a scale of type ordinal or range', { id: String(f.id) }));
      return;
    }
    if (s.type === 'ordinal') {
      if (!Array.isArray(s.levels) || s.levels.length < 2) err(p, t('Factor "{id}" needs at least 2 scale levels', { id: String(f.id) }));
      else {
        if (s.levels.some((l) => !Number.isFinite(l.value) || !isStr(l.label))) {
          err(p, t('Every level of "{id}" needs a numeric value and a label', { id: String(f.id) }));
        }
        dupes(s.levels.map((l) => l.value)).forEach((d) => err(p, t('Factor "{id}" repeats level value {value}', { id: String(f.id), value: d })));
      }
    }
    if (f.dimensions !== undefined) {
      if (!Array.isArray(f.dimensions)) err(p, t('dimensions of "{id}" must be a list', { id: String(f.id) }));
      else {
        dupes(f.dimensions.map((d) => d.id)).forEach((d) => err(p, t('Factor "{id}" repeats dimension "{dimension}"', { id: String(f.id), dimension: String(d) })));
        if (f.aggregation && !AGGREGATIONS.includes(f.aggregation)) {
          err(p, t('Factor "{id}" has unknown aggregation "{aggregation}"', { id: String(f.id), aggregation: f.aggregation }));
        }
      }
    }
  });

  modifiers.forEach((f) => {
    if (f.scale?.type !== 'ordinal' || (f.scale.levels ?? []).some((l) => !(l.multiplier > 0))) {
      err('factors', t('Modifier "{id}" needs an ordinal scale with a positive multiplier on every level', { id: String(f.id) }));
    }
  });

  // Scoring
  const model = c.scoring?.model;
  if (!SCORING_MODELS[model]) err('scoring', t('Unknown scoring model "{model}"', { model: String(model) }));
  const bands = c.levels?.bands;
  const basis = c.levels?.basis ?? 'normalized';

  if (model === 'fair') {
    for (const role of ['tef', 'vulnerability', 'primary_loss']) {
      const f = scored.find((x) => x.role === role);
      if (!f) err('scoring', t('FAIR scoring needs a factor with role "{role}" ({description})', { role, description: t(FAIR_ROLES[role]) }));
      else if (f.scale?.type !== 'range') err('scoring', t('FAIR factor "{id}" must use a range scale', { id: String(f.id) }));
    }
    if (modifiers.length) warn('factors', t('FAIR scoring ignores modifier factors'));
    if (c.scoring.params?.currency !== undefined && !isCurrency(c.scoring.params.currency)) err('scoring', t('Choose a currency from the list'));
    if (basis !== 'currency') err('levels', t('FAIR scoring produces money amounts: risk levels must use the currency basis'));
  } else if (model === 'lda') {
    for (const role of Object.keys(LDA_ROLES)) {
      const f = scored.find((x) => x.role === role);
      if (!f) err('scoring', t('Loss distribution scoring needs a factor with role "{role}" ({description})', { role, description: t(LDA_ROLES[role]) }));
      else if (f.scale?.type !== 'range') err('scoring', t('Loss distribution factor "{id}" must use a range scale', { id: String(f.id) }));
    }
    if (c.scoring.params?.currency !== undefined && !isCurrency(c.scoring.params.currency)) err('scoring', t('Choose a currency from the list'));
    if (basis !== 'currency') err('levels', t('Loss distribution scoring produces money amounts: risk levels must use the currency basis'));
  } else if (model) {
    scored
      .filter((f) => f.scale?.type !== 'ordinal')
      .forEach((f) => err('scoring', t('"{model}" scoring needs ordinal factors, but "{id}" is a range', { model: String(model), id: String(f.id) })));
    if (basis !== 'normalized') {
      err('levels', t('"{model}" scoring produces a 0–1 normalized score: risk levels must use the normalized basis', { model: String(model) }));
    }
    if (!scored.some((f) => f.role === 'likelihood' || f.role === 'occurrence' || f.role === 'probability')) {
      warn('factors', t('No likelihood-type factor: scores will not reflect how probable a risk is'));
    }
  }

  if (model === 'matrix') {
    const lf = scored.find((f) => f.role === 'likelihood');
    const imf = scored.find((f) => f.role === 'impact');
    const matrix = c.scoring.params?.matrix;
    if (!lf || !imf) err('scoring', t('Matrix scoring needs factors with roles "likelihood" and "impact"'));
    else if (scored.length !== 2) err('scoring', t('Matrix scoring works with exactly two scoring factors'));
    else if (!Array.isArray(matrix)) err('scoring', t('Matrix scoring needs params.matrix'));
    else {
      const rows = sortedLevels(lf.scale).length;
      const ranges = c.scoring.params.columns;
      if (ranges !== undefined && !(Array.isArray(ranges) && ranges[0] === 0 && ranges.every((x, i) => Number.isFinite(x) && (!i || x > ranges[i - 1])) && ranges.at(-1) < factorMax(imf))) {
        err('scoring', t('The score ranges of the matrix (params.columns) must start at 0, rise, and stay under the highest impact score'));
      }
      const cols = Array.isArray(ranges) ? ranges.length : sortedLevels(imf.scale).length;
      if (matrix.length !== rows || matrix.some((r) => !Array.isArray(r) || r.length !== cols)) {
        err('scoring', t('The matrix must be {rows} × {cols} to match the likelihood and impact scales. Switch to "product" scoring or edit the matrix.', { rows, cols }));
      } else if (Array.isArray(bands)) {
        const ids = new Set(bands.map((b) => b.id));
        const bad = [...new Set(matrix.flat().filter((x) => !ids.has(x)))];
        if (bad.length) err('scoring', t("The matrix uses risk levels that don't exist: {levels}", { levels: bad.join(', ') }));
      }
    }
  }
  if (model === 'weighted_sum') {
    scored.filter((f) => f.weight !== undefined && !(f.weight > 0)).forEach((f) => err('factors', t('Weight of "{id}" must be positive', { id: String(f.id) })));
  }

  // Levels
  if (!Array.isArray(bands) || bands.length < 2) err('levels', t('At least two risk levels are required'));
  else {
    dupes(bands.map((b) => b.id)).forEach((d) => err('levels', t('Duplicate risk level id "{id}"', { id: String(d) })));
    bands.forEach((b, i) => {
      if (!isStr(b.id) || !isStr(b.label) || !Number.isFinite(b.min)) {
        err(`levels.bands[${i}]`, t('Each risk level needs an id, a label and a numeric minimum'));
      }
      if (basis === 'normalized' && (b.min < 0 || b.min > 1)) {
        err(`levels.bands[${i}]`, t('Risk level "{label}" minimum must be between 0 and 1', { label: String(b.label) }));
      }
    });
    const mins = bands.map((b) => b.min);
    if (Math.min(...mins) > 0) warn('levels', t('The lowest risk level does not start at 0; lower scores will fall into it anyway'));
    if (mins.some((m, i) => i > 0 && m <= mins[i - 1])) warn('levels', t('Risk levels are not listed in ascending order'));
    if (c.levels.appetite && !bands.some((b) => b.id === c.levels.appetite)) {
      warn('levels', t('Risk appetite refers to unknown level "{level}"', { level: c.levels.appetite }));
    }
    for (const r of c.levels.escalations ?? []) {
      if ([r, ...(r.and ?? [])].some((x) => !factors.some((f) => f.id === x.factor)) || !bands.some((b) => b.id === r.minBand)) {
        warn('levels', t('Escalation rule on "{factor}" → "{level}" refers to a missing factor or level and will be ignored', { factor: String(r.factor), level: String(r.minBand) }));
      }
    }
  }

  // Treatment
  const opts = c.treatment?.options;
  if (!Array.isArray(opts) || !opts.length) err('treatment', t('At least one treatment option is required'));
  else dupes(opts.map((o) => o.id)).forEach((d) => err('treatment', t('Duplicate treatment option "{id}"', { id: String(d) })));

  return { valid: errors.length === 0, errors, warnings };
}
