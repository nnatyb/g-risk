// Reminders: once a day, each person gets one message about what is due soon or late on their side. A subject
// already mentioned is only repeated after `every` days.
import crypto from 'node:crypto';
import { L } from '../core/i18n.js';
import { contractState } from '../core/suppliers.js';
import { approvalOf, isOpenFinding } from '../core/questionnaire.js';

const DAY = 86400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

export function cleanReminders(s = {}) {
  const n = (v, def, max) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.max(1, Math.min(max, Math.round(Number(v)))) : def);
  return { enabled: s.enabled !== false, days: n(s.days, 7, 60), every: n(s.every, 7, 60) };
}

export class Reminders {
  constructor({ store, notifier, suppliers = null }) {
    this.store = store;
    this.suppliers = suppliers;
    this.notifier = notifier;
  }

  /** Everything due: Map(user id -> [{ key, ref, title, link, late, what }]). */
  due(days, now = Date.now()) {
    const { store } = this;
    const today = iso(now);
    const soon = iso(now + days * DAY);
    const out = new Map();
    for (const { id } of store.listRegisters()) {
      const reg = store.getRegister(id);
      const allowed = new Set(store.registerUserIds(id));
      const add = (userId, x) => allowed.has(userId) && (out.get(userId) ?? out.set(userId, []).get(userId)).push({ ...x, late: x.day < today, register: reg.name });
      for (const r of store.listRisks(id)) {
        if (r.status === 'closed') continue;
        const link = `#/registers/${id}/risks/${r.id}`;
        for (const a of r.treatment?.actions ?? []) if (a.due && a.due <= soon && !['done', 'cancelled'].includes(a.status)) add(a.owner_id ?? r.treatment.owner_id ?? r.owner_id, { key: `action:${r.id}:${a.id}:${a.due}`, day: a.due, text: `${r.ref} ${a.title}`, link });
        if (r.review_date && r.review_date <= soon) add(r.owner_id, { key: `review:${r.id}:${r.review_date}`, day: r.review_date, text: L('review of {ref}', { ref: r.ref }), link });
        const acc = r.acceptance;
        if (acc?.state === 'approved' && acc.until <= iso(now + Math.max(days, 14) * DAY)) add(r.owner_id, { key: `accept:${r.id}:${acc.until}`, day: acc.until, text: L('acceptance of {ref}', { ref: r.ref }), link: `${link}?at=acceptance` });
      }
      for (const ind of store.listIndicators(id, { values: 1 })) {
        const next = ind.every && iso(Date.parse(ind.values.at(-1)?.day ?? ind.created_at.slice(0, 10)) + ind.every * DAY);
        if (next && next < today) add(ind.owner_id, { key: `indicator:${ind.id}:${next}`, day: next, text: L('value of "{name}"', { name: ind.name }), link: `#/registers/${id}?view=indicators` });
      }
    }
    // Suppliers: the review, and the last day to give notice on a contract, for the person responsible.
    const reasons = new Map((this.suppliers?.list(null, 'en') ?? []).map((s) => [s.id, s.reassess]));
    for (const s of store.listSuppliers()) {
      if (s.status === 'ended') continue;
      const add = (x, userId = s.owner_id) => {
        const user = userId && store.getUser(userId);
        if (user && !user.disabled) (out.get(userId) ?? out.set(userId, []).get(userId)).push({ link: `#/suppliers/${s.id}`, ...x, late: x.day < today, register: s.name });
      };
      for (const a of store.listAssessments(s.id)) if (a.status === 'sent' && a.due && a.due < today) add({ key: `answers:${a.id}:${a.due}`, day: a.due, text: L('answers of {name} to the questionnaire', { name: s.name }), link: `#/supplier-assessments/${a.id}` });
      for (const f of store.listFindings(s.id)) if (isOpenFinding(f) && f.due && f.due <= soon) add({ key: `finding:${f.id}:${f.due}`, day: f.due, text: L('{name}: {finding}', { name: s.name, finding: f.text }) }, f.owner_id ?? s.owner_id);
      if (s.status === 'candidate') continue;
      // Something happened that calls for a new assessment: once per set of reasons.
      const why = reasons.get(s.id) ?? [];
      if (why.length) add({ key: `reassess:${s.id}:${crypto.createHash('sha256').update(why.map((x) => x.key).join()).digest('hex').slice(0, 16)}`, day: today, text: L('{name}: assess this supplier again', { name: s.name }) });
      if (s.status === 'exiting') for (const x of s.exit_tasks ?? []) if (x.status === 'todo' && x.due && x.due <= soon) add({ key: `exit:${x.id}:${x.due}`, day: x.due, text: L('{name}: {finding}', { name: s.name, finding: x.text }) }, x.owner_id ?? s.owner_id);
      const month = iso(now + Math.max(days, 30) * DAY);
      const { state: approval, d } = approvalOf(s, today);
      if (d?.until && d.until <= month && ['approved', 'conditional', 'expired'].includes(approval)) add({ key: `approval:${d.id}`, day: d.until, text: L('approval of the supplier {name}', { name: s.name }) });
      for (const x of s.documents ?? []) if (x.until && x.until <= month) add({ key: `document:${x.id}:${x.until}`, day: x.until, text: L('{document} of {name}', { document: x.name, name: s.name }) });
      if (s.review_date && s.review_date <= soon) add({ key: `supplier:${s.id}:${s.review_date}`, day: s.review_date, text: L('review of the supplier {name}', { name: s.name }) });
      for (const c of store.listContracts(s.id)) {
        const { state, decide } = contractState(c, { now: today, days: Math.max(days, 30) });
        if (['soon', 'late'].includes(state)) add({ key: `contract:${c.id}:${decide}`, day: decide, text: L('contract "{title}" with {name}: renew or end it', { title: c.title, name: s.name }) });
      }
    }
    return out;
  }

  /** Sends what is new or not mentioned for a while; returns how many people were told. */
  run(now = Date.now()) {
    const s = cleanReminders(this.store.getSetting('reminders', {}));
    if (!s.enabled) return 0;
    const again = new Date(now - s.every * DAY + 3600_000).toISOString();
    let people = 0;
    for (const [userId, all] of this.due(s.days, now)) {
      // Once when it comes near, once when it is late, then every so often while it stays late.
      const fresh = all.filter((x) => {
        const at = this.store.remindedAt(userId, `${x.key}:${x.late ? 'late' : 'soon'}`);
        return !at || (x.late && at < again);
      });
      if (!fresh.length) continue;
      fresh.sort((a, b) => a.day.localeCompare(b.day));
      const late = fresh.filter((x) => x.late).length;
      const names = fresh.slice(0, 4).map((x) => x.text);
      const list = names.slice(1).reduce((acc, x) => L('{a}; {b}', { a: acc, b: x }), names[0]);
      const n = fresh.length;
      const params = { n, late, list, more: n > names.length ? L(' and {n} more', { n: n - names.length }) : '' };
      const title = late ? (late === n ? L('Overdue ({n}): {list}{more}', params) : L('To do ({n}, {late} of them overdue): {list}{more}', params)) : L('Due soon ({n}): {list}{more}', params);
      this.notifier.send([userId], { type: 'reminder', title, link: n === 1 ? fresh[0].link : '#/', actorId: null });
      for (const x of fresh) this.store.setReminded(userId, `${x.key}:${x.late ? 'late' : 'soon'}`);
      people++;
    }
    this.store.forgetReminders(new Date(now - 400 * DAY).toISOString());
    return people;
  }

  /** Called every hour: the messages go out once a day, from seven in the morning on this computer's clock. */
  tick(now = new Date()) {
    const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (now.getHours() < 7 || this.store.getSetting('remindersRun', '') === day) return;
    this.store.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('remindersRun', JSON.stringify(day)); // not an event worth logging
    try {
      this.run(now.getTime());
    } catch (e) {
      console.error(`  ! Reminders: ${e.message}`);
    }
  }
}
