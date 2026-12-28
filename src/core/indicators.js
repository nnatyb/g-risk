// Key risk indicators: a figure followed over time, with a warning and an alert threshold.
import { N_ } from './i18n.js';

export const INDICATOR_STATES = {
  alert: { label: N_('Alert'), color: '#c0392b', rank: 3 },
  warn: { label: N_('To watch'), color: '#d08a1d', rank: 2 },
  ok: { label: N_('Normal'), color: '#2e7d4f', rank: 1 },
  none: { label: N_('No value yet'), color: '#9aa3af', rank: 0 },
};
/** 'up': the higher, the worse; 'down': the lower, the worse. */
export const DIRECTIONS = { up: N_('The higher, the worse'), down: N_('The lower, the worse') };

export function levelOfValue(ind, value) {
  if (!Number.isFinite(value)) return 'none';
  const past = (limit) => Number.isFinite(limit) && (ind.direction === 'down' ? value <= limit : value >= limit);
  return past(ind.alert) ? 'alert' : past(ind.warn) ? 'warn' : 'ok';
}

/** { state, last, late }: late when no value came within the number of days it is expected. */
export function indicatorState(ind, now = new Date().toISOString().slice(0, 10)) {
  const last = ind.values?.at(-1) ?? null;
  const limit = last && ind.every ? new Date(Date.parse(last.day) + ind.every * 86400000).toISOString().slice(0, 10) : null;
  return { state: last ? levelOfValue(ind, last.value) : 'none', last, late: Boolean(limit && limit < now) };
}
