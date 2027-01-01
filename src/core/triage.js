// The order in which to look at known vulnerabilities: how serious the flaw is, whether it is used in attacks, how
// sure the match with the asset is, and how much the asset matters. Worked out here, without AI.
import { makeT } from './i18n.js';

const EN = makeT('en');
const BASE = { critical: 9.5, high: 8, medium: 5.5, low: 3 };
const SURE = { version: 1, product: 0.75, likely: 0.4 };

/**
 * @param v { severity, cvss, kev, ransomware, confidence } a vulnerability found on an asset
 * @param value how much the asset matters, from 0 to 1; null when it was not valued
 * @returns {{ points: number, why: string[] }}
 */
export function urgency(v, value = null, t = EN) {
  const why = [];
  if (v.kev) why.push(t('used in real attacks'));
  if (v.ransomware) why.push(t('used by ransomware'));
  if (value !== null && value >= 0.75) why.push(t('on an important asset'));
  why.push(v.confidence === 'version' ? t('the version in use is affected') : v.confidence === 'product' ? t('the version in use is to check') : t('the product was guessed from the name'));
  const flaw = (v.cvss || BASE[v.severity] || 1) + (v.kev ? 6 : 0) + (v.ransomware ? 2 : 0);
  return { points: Math.round(10 * flaw * (SURE[v.confidence] ?? 0.4) * (0.7 + 0.6 * (value ?? 0.5))) / 10, why };
}

export const byUrgency = (a, b) => b.points - a.points || a.id.localeCompare(b.id);
