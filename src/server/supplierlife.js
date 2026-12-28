// Incidents, subcontractors, service levels and exit steps of a supplier: what is stored. They are kept with the
// supplier itself, and come back with it from a backup.
import crypto from 'node:crypto';
import { HttpError } from './http.js';
import { SEVERITIES } from '../core/questionnaire.js';
import { EXIT_RESULTS, INCIDENT_KINDS, INCIDENT_STATES, LEVEL_DIRECTIONS, STEP_STATES } from '../core/supplierlife.js';

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(v)) ? v : '');
const pick = (v, map, def) => (Object.hasOwn(map, String(v)) ? String(v) : def);
const yes = (v) => v === true || v === 'true';
const today = () => new Date().toISOString().slice(0, 10);
const now = () => new Date().toISOString();
const id = (x) => x?.id ?? crypto.randomUUID();

export function cleanIncident(b, old = null, user = null) {
  const v = (k) => b[k] ?? old?.[k];
  const title = str(v('title'), 300);
  if (!title) throw new HttpError(400, 'Say what happened');
  const date = day(v('date')) || today();
  if (date > today()) throw new HttpError(400, 'An incident cannot start in the future');
  const told = day(v('told'));
  const status = pick(v('status'), INCIDENT_STATES, 'open');
  const end = status === 'closed' ? day(v('end')) || today() : '';
  if ((told && told < date) || (end && end < date)) throw new HttpError(400, 'The dates of the incident are not in order');
  const severity = pick(v('severity'), SEVERITIES, 'medium');
  // An incident that turns out worse calls for a new look, like a new one.
  const rank = Object.keys(SEVERITIES);
  const worse = old && rank.indexOf(severity) < rank.indexOf(old.severity);
  return {
    id: id(old), title, kind: pick(v('kind'), INCIDENT_KINDS, 'other'), severity, status, date, told, end, effect: str(v('effect'), 4000), cause: str(v('cause'), 4000),
    at: old?.at && !worse ? old.at : now(), by: old?.by ?? user?.display_name ?? '', finding: old?.finding ?? '',
  };
}

export function cleanSubcontractor(b, old = null) {
  const v = (k) => b[k] ?? old?.[k];
  const name = str(v('name'), 200);
  if (!name) throw new HttpError(400, 'Give the name of the subcontractor');
  const key = yes(v('key'));
  return { id: id(old), name, service: str(v('service'), 300), country: str(v('country'), 100), key, data: yes(v('data')), note: str(v('note'), 2000), at: old?.at && !(key && !old.key) ? old.at : now() };
}

const number = (x) => (x === '' || x === null || x === undefined || !Number.isFinite(Number(x)) || Math.abs(Number(x)) > 1e12 ? null : Number(x));
export function cleanLevel(b, old = null) {
  const v = (k) => b[k] ?? old?.[k];
  const name = str(v('name'), 200);
  if (!name) throw new HttpError(400, 'Give this service level a name');
  const target = number(v('target'));
  if (target === null) throw new HttpError(400, 'Enter the value that was agreed');
  return { id: id(old), name, unit: str(v('unit'), 30), direction: pick(v('direction'), LEVEL_DIRECTIONS, 'min'), target, note: str(v('note'), 1000), values: old?.values ?? [] };
}
/** The level with one more value; a second value for the same day replaces the first. */
export function withValue(level, b) {
  const value = number(b.value);
  const on = day(b.day) || today();
  if (value === null) throw new HttpError(400, 'Enter a number');
  if (on > today()) throw new HttpError(400, 'A value cannot be dated in the future');
  return { ...level, values: [...level.values.filter((x) => x.day !== on), { day: on, value, at: now() }].sort((x, y) => x.day.localeCompare(y.day)).slice(-60) };
}

export function cleanStep(b, old = null, user = null) {
  const v = (k) => b[k] ?? old?.[k];
  const text = str(v('text'), 500);
  if (!text) throw new HttpError(400, 'Describe the step');
  const status = pick(v('status'), STEP_STATES, 'todo');
  const same = old?.status === status;
  return {
    id: id(old), text, status, due: day(v('due')), owner_id: v('owner_id') || null, note: str(v('note'), 2000),
    done_at: status === 'todo' ? '' : same ? old.done_at ?? '' : now(), done_by: status === 'todo' ? '' : same ? old.done_by ?? '' : user?.display_name ?? '',
  };
}
export function cleanExitTest(b, user = null) {
  const result = pick(b.result, EXIT_RESULTS, '');
  if (!result) throw new HttpError(400, 'Say how the test went');
  const at = day(b.at) || today();
  if (at > today()) throw new HttpError(400, 'A test cannot be dated in the future');
  return { at, result, note: str(b.note, 4000), by: user?.display_name ?? '' };
}

export const LIFE = { incidents: 300, subcontractors: 200, levels: 50, exit_tasks: 100, exit_tests: 30 };

/** The same parts from a backup: checked like what people enter, and dropped one by one when they make no sense. */
export function restoredLife(s, known) {
  const ID = /^[\w-]{1,80}$/;
  const text = (v, n) => String(v ?? '').slice(0, n);
  const each = (key, fn) =>
    (Array.isArray(s[key]) ? s[key].slice(0, LIFE[key]) : []).flatMap((x) => {
      if (!x || typeof x !== 'object' || (key !== 'exit_tests' && !ID.test(x.id ?? ''))) return [];
      try {
        return [fn(x)];
      } catch {
        return [];
      }
    });
  return {
    incidents: each('incidents', (x) => cleanIncident(x, { id: x.id, at: text(x.at, 40), severity: x.severity, by: text(x.by, 200), finding: ID.test(x.finding ?? '') ? x.finding : '' })),
    subcontractors: each('subcontractors', (x) => cleanSubcontractor(x, { id: x.id, key: yes(x.key), at: text(x.at, 40) })),
    levels: each('levels', (x) => cleanLevel(x, { id: x.id, values: (Array.isArray(x.values) ? x.values : []).slice(-60).filter((v) => day(v?.day) && Number.isFinite(v.value)).map((v) => ({ day: v.day, value: v.value, at: text(v.at, 40) })) })),
    exit_tasks: each('exit_tasks', (x) => ({ ...cleanStep(x, { id: x.id, status: x.status, done_at: text(x.done_at, 40), done_by: text(x.done_by, 200) }), owner_id: known(x.owner_id) })),
    exit_tests: each('exit_tests', (x) => ({ ...cleanExitTest(x), by: text(x.by, 200) })),
    exit_date: day(s.exit_date),
  };
}
