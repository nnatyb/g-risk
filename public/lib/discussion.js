// Threaded discussion with @mentions, used on registers and on individual risks. Updates live.
import { api } from './api.js';
import { html, mount, $, on, toast, confirmBox } from './dom.js';
import { state, avatar, renderMentions, timeAgo, liveScoped, getDirectory, can } from './shell.js';
import { t } from './i18n.js';

export async function mountDiscussion(host, { registerId, riskId = null, role, members }) {
  const dir = await getDirectory();
  // Only people who can open this register can be mentioned (and notified).
  const allowed = memberUserIds(members, dir);
  const people = dir.users.filter((u) => allowed === null || allowed.has(u.id));

  async function load() {
    const list = await api.get(`/api/registers/${registerId}/comments${riskId ? `?riskId=${riskId}` : ''}`);
    mount($('.comments', host), list.length
      ? list.map((c) => html`<div class="comment" data-id="${c.id}">${avatar(c.user_name ?? t('Former user'), c.user_id)}
          <div class="bubble"><div class="head"><b>${c.user_name ?? t('Former user')}</b><span class="muted">${c.edited_at ? t('{time} · edited', { time: timeAgo(c.created_at) }) : timeAgo(c.created_at)}</span>
            <span class="tools">${c.user_id === state.user.id ? html`<button data-edit="${c.id}">${t('Edit')}</button>` : ''}${c.user_id === state.user.id || can(role, 'owner') ? html`<button data-del="${c.id}">${t('Delete')}</button>` : ''}</span></div>
          <div class="body">${renderMentions(c.body)}</div></div></div>`)
      : html`<div class="muted small">${t('No comments yet. Ask a question, record a decision, or type @ to bring a colleague in.')}</div>`);
    host._comments = list;
  }

  mount(host, html`
    <div class="comments"></div>
    <form class="composer">
      <textarea name="body" rows="3" aria-label="${t('Comment')}" placeholder="${t('Write a comment… type @ to mention someone')}"></textarea>
      <div class="inline" style="justify-content:space-between;margin-top:6px"><span class="small muted">${t('Mentioned people get a notification. Ctrl+Enter to send.')}</span><button class="btn primary flex-none">${t('Comment')}</button></div>
    </form>`);
  const form = $('.composer', host);
  const ta = form.body;
  attachMentionPicker(ta, people);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    await api.post(`/api/registers/${registerId}/comments`, { riskId, body });
    ta.value = '';
    load();
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) form.requestSubmit();
  });
  on(host, 'click', '[data-del]', async (e, b) => {
    if (!(await confirmBox(t('Delete this comment?'), { okLabel: t('Delete'), danger: true }))) return;
    await api.del(`/api/comments/${b.dataset.del}`);
    load();
  });
  on(host, 'click', '[data-edit]', (e, b) => {
    const c = host._comments.find((x) => x.id === b.dataset.edit);
    const bodyEl = b.closest('.bubble').querySelector('.body');
    mount(bodyEl, html`<textarea rows="3">${c.body}</textarea><div class="inline" style="justify-content:flex-end;margin-top:6px"><button class="btn btn-sm flex-none" data-cancel>${t('Cancel')}</button><button class="btn btn-sm primary flex-none" data-save>${t('Save')}</button></div>`);
    attachMentionPicker(bodyEl.querySelector('textarea'), people);
    bodyEl.querySelector('[data-cancel]').onclick = load;
    bodyEl.querySelector('[data-save]').onclick = async () => {
      await api.put(`/api/comments/${c.id}`, { body: bodyEl.querySelector('textarea').value });
      load();
    };
  });
  liveScoped('comment', (d) => {
    if (d.registerId !== registerId || (d.riskId ?? null) !== riskId || d.byId === state.user.id) return;
    load();
    toast(t('{name} commented', { name: d.by }), 'info');
  });
  await load();
}

function memberUserIds(members, dir) {
  if (!members) return null;
  const ids = new Set(members.filter((m) => m.principal_type === 'user').map((m) => m.principal_id));
  // Group members cannot be resolved here without extra calls; allow everyone if a group is shared.
  if (members.some((m) => m.principal_type === 'group')) return null;
  void dir;
  return ids;
}

// Typing "@jo" opens a list of people; choosing one inserts "@[Name](id)".
export function attachMentionPicker(ta, people) {
  const wrap = ta.parentElement;
  wrap.style.position = 'relative';
  let box = null;
  let items = [];
  let idx = 0;
  const close = () => {
    box?.remove();
    box = null;
  };
  function query() {
    const before = ta.value.slice(0, ta.selectionStart);
    const m = before.match(/(^|\s)@([^\s@[\]()]{0,30})$/);
    return m ? { q: m[2].toLowerCase(), start: ta.selectionStart - m[2].length - 1 } : null;
  }
  function render() {
    const q = query();
    if (!q) return close();
    items = people.filter((p) => p.display_name.toLowerCase().includes(q.q) || p.username.toLowerCase().includes(q.q)).slice(0, 8);
    if (!items.length) return close();
    idx = Math.min(idx, items.length - 1);
    if (!box) {
      box = document.createElement('div');
      box.className = 'picker';
      box.style.left = '0';
      box.style.top = `${ta.offsetTop + ta.offsetHeight + 2}px`;
      wrap.append(box);
      box.addEventListener('mousedown', (e) => {
        const el = e.target.closest('[data-i]');
        if (el) {
          e.preventDefault();
          pick(Number(el.dataset.i));
        }
      });
    }
    box.innerHTML = String(html`${items.map((p, i) => html`<div data-i="${i}" class="${i === idx ? 'on' : ''}">${avatar(p.display_name, p.id, 'sm')}<span>${p.display_name} <span class="muted small">${p.username}</span></span></div>`)}`);
  }
  function pick(i) {
    const q = query();
    const p = items[i];
    if (!q || !p) return;
    const token = `@[${p.display_name.replace(/[[\]()]/g, '')}](${p.id}) `;
    ta.value = ta.value.slice(0, q.start) + token + ta.value.slice(ta.selectionStart);
    const pos = q.start + token.length;
    ta.setSelectionRange(pos, pos);
    close();
    ta.focus();
  }
  ta.addEventListener('input', () => {
    idx = 0;
    render();
  });
  ta.addEventListener('blur', () => setTimeout(close, 150));
  ta.addEventListener('keydown', (e) => {
    if (!box) return;
    if (e.key === 'ArrowDown') idx = (idx + 1) % items.length;
    else if (e.key === 'ArrowUp') idx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Enter' || e.key === 'Tab') pick(idx);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    if (box) render();
  });
}
