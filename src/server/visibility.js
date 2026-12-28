// Who may see whom, and which custom methodologies. Several clients or departments can use one installation:
// by default a person only finds the people, groups and methodologies of the registers and groups they are in.

export const DIRECTORY_MODES = ['shared', 'everyone'];
const MISSES_PER_HOUR = 30;

export class Visibility {
  constructor(store, iam) {
    this.store = store;
    this.iam = iam;
    this.misses = new Map(); // user id -> times of the searches that found nobody
  }

  /** Administrators and auditors see everything; so does everybody when the organization chose so. */
  all(user) {
    return this.iam.security().directory === 'everyone' || ['admin', 'auditor'].includes(user.role);
  }

  /** Ids of the groups a person sees: their own, and those with access to the same registers. null = all. */
  groupIds(user) {
    if (this.all(user)) return null;
    return new Set([
      ...this.store.userGroupIds(user.id),
      ...this.store.db
        .prepare(
          `WITH mine AS (
             SELECT register_id FROM register_members WHERE principal_type = 'user' AND principal_id = ?1
             UNION SELECT m.register_id FROM register_members m JOIN group_members g ON g.group_id = m.principal_id WHERE m.principal_type = 'group' AND g.user_id = ?1)
           SELECT DISTINCT principal_id AS id FROM register_members WHERE principal_type = 'group' AND register_id IN (SELECT register_id FROM mine)`,
        )
        .all(user.id)
        .map((r) => r.id),
    ]);
  }

  /** Ids of the people a person sees. null = all. */
  userIds(user) {
    const groups = this.groupIds(user);
    if (!groups) return null;
    const out = new Set([user.id]);
    for (const g of groups) for (const m of this.store.groupMembers(g)) out.add(m.id);
    const direct = this.store.db.prepare("SELECT principal_id AS id FROM register_members WHERE principal_type = 'user' AND register_id = ?");
    for (const id of this.iam.accessibleRegisterIds(user)) for (const r of direct.all(id)) out.add(r.id);
    return out;
  }

  /** A test for one person after another: may `user` know about them? */
  seer(user) {
    let ids;
    return (id) => {
      if (ids === undefined) ids = this.userIds(user);
      return !ids || ids.has(id);
    };
  }

  directory(user) {
    const people = this.userIds(user);
    const groups = this.groupIds(user);
    return {
      limited: people !== null,
      users: this.store.directory().filter((u) => !people || people.has(u.id)),
      groups: this.store.listGroups().filter((g) => !groups || groups.has(g.id)).map((g) => ({ id: g.id, name: g.name, member_count: g.member_count })),
    };
  }

  /**
   * Someone outside the directory of `user`, found by their exact user name, email address or group name: what an
   * owner needs to share a register for the first time. Returns { type, target }, null, or 'wait' after too many misses.
   */
  find(user, text) {
    const q = String(text ?? '').trim().toLowerCase();
    const hourAgo = Date.now() - 3600_000;
    const misses = (this.misses.get(user.id) ?? []).filter((x) => x > hourAgo);
    if (misses.length >= MISSES_PER_HOUR) return 'wait';
    const people = q ? this.store.directory().filter((x) => x.username.toLowerCase() === q || x.email?.toLowerCase() === q) : [];
    const group = q ? this.store.listGroups().find((g) => g.name.toLowerCase() === q) : null;
    // Two accounts with one address: nobody can tell which one is meant.
    if (people.length === 1) return { type: 'user', target: people[0] };
    if (!people.length && group) return { type: 'group', target: group };
    this.misses.set(user.id, [...misses, Date.now()]);
    return null;
  }

  /** Custom methodologies a person sees: their own, those offered to everyone, and those of their registers. */
  methodologies(user) {
    const meta = this.store.methodologyMeta();
    if (this.all(user)) return new Set(meta.map((m) => m.id));
    const ids = this.iam.accessibleRegisterIds(user);
    const used = new Set(this.store.listRegisters().filter((r) => ids.has(r.id)).map((r) => r.methodology_id));
    return new Set(meta.filter((m) => m.created_by === user.id || m.shared || used.has(m.id)).map((m) => m.id));
  }

  /** Changing a custom methodology: any risk manager where everybody sees everything, else its author. */
  canManageMethodology(user, id) {
    if (!this.iam.isGlobal(user, 'admin', 'manager')) return false;
    return user.role === 'admin' || this.all(user) || this.store.methodologyMeta(id)[0]?.created_by === user.id;
  }
}
