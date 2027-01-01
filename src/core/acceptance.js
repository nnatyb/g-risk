// Accepting a risk above the risk appetite: who asked, why, until when, and who approved. Used by the server,
// which enforces it, and by the pages and reports, which show it.
import { bandsOf, currentResult } from './stats.js';
import { N_ } from './i18n.js';

export const MIN_REASON = 15; // characters
export const MAX_DAYS = 366; // an acceptance is looked at again at least once a year
export const SOON_DAYS = 30;

export const ACCEPTANCE_STATES = { requested: N_('Waiting for approval'), approved: N_('Approved'), refused: N_('Refused'), ended: N_('Ended') };
export const END_REASONS = { level: N_('the risk level changed'), expired: N_('the date was reached'), revoked: N_('the approval was withdrawn'), withdrawn: N_('the request was withdrawn') };

const day = (offset = 0) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);
export const latestDate = () => day(MAX_DAYS);
export const rankOf = (method, res) => bandsOf(method).findIndex((b) => b.id === res?.band?.id);

export function aboveAppetite(method, res) {
  const appetite = bandsOf(method).findIndex((b) => b.id === method.components.levels?.appetite);
  return Boolean(res?.band) && appetite >= 0 && rankOf(method, res) > appetite;
}

/**
 * Where the acceptance of a risk stands. `strategy` is the kind of its treatment decision ('accept', 'reduce'…).
 *   needed: it is (or should be) accepted while above appetite      valid: approved, and not past its date
 *   state: '' | 'requested' | 'approved' | 'refused' | 'ended'      missing: needed, without a valid approval
 */
export function acceptanceOf(risk, method, { strategy = null, now = day() } = {}) {
  const a = risk.acceptance?.state ? risk.acceptance : {};
  const above = aboveAppetite(method, currentResult(risk));
  const valid = a.state === 'approved' && a.until >= now;
  const needed = above && risk.status !== 'closed' && (strategy === 'accept' || risk.status === 'accepted');
  return { state: a.state ?? '', above, needed, valid, missing: needed && !valid, soon: valid && a.until <= new Date(Date.parse(now) + SOON_DAYS * 86400_000).toISOString().slice(0, 10) };
}
