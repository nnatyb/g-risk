// Live collaboration over Server-Sent Events: change notifications and presence ("who is here").
import crypto from 'node:crypto';

export class EventHub {
  /** `visible(user)`: ids of the people a person may see, null for everyone. `alive(sessionHash)`: whether a session may still receive events (signed in, not expired, not disabled). */
  constructor({ alive = () => true, visible = () => null } = {}) {
    this.alive = alive;
    this.visible = visible;
    this.clients = new Map(); // clientId -> { id, user, session, res, path, at }
    this.heartbeat = setInterval(() => {
      for (const c of this.clients.values()) if (this.#check(c)) c.res.write(': ping\n\n');
    }, 25000);
    this.heartbeat.unref();
  }

  connect(req, res, user, session = null) {
    const id = crypto.randomUUID();
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const client = { id, user: { id: user.id, name: user.display_name, role: user.role }, session, res, path: '', at: Date.now() };
    this.clients.set(id, client);
    this.#write(client, 'hello', { clientId: id });
    req.on('close', () => {
      const path = client.path;
      this.clients.delete(id);
      if (path) this.#presence(path);
    });
    return id;
  }

  // A stream stays open for hours, so the session behind it is checked again before anything is sent.
  #check(client) {
    if (client.session === null || this.alive(client.session)) return true;
    this.clients.delete(client.id);
    client.res.end();
    return false;
  }

  /** Close the streams whose session has ended: sign-out, password reset, account disabled. */
  sweep() {
    for (const c of this.clients.values()) this.#check(c);
  }

  #write(client, type, data) {
    if (!this.#check(client)) return;
    client.res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  // Send to every connected user in `userIds` (null = everyone).
  publish(type, data, userIds = null) {
    const allow = userIds ? new Set(userIds) : null;
    for (const c of this.clients.values()) if (!allow || allow.has(c.user.id)) this.#write(c, type, data);
  }

  setPath(clientId, userId, path) {
    const c = this.clients.get(clientId);
    if (!c || c.user.id !== userId) return false;
    const old = c.path;
    c.path = String(path ?? '').slice(0, 300);
    c.editing = false;
    if (old && old !== c.path) this.#presence(old);
    if (c.path) this.#presence(c.path);
    return true;
  }

  setEditing(clientId, userId, editing) {
    const c = this.clients.get(clientId);
    if (!c || c.user.id !== userId) return;
    c.editing = Boolean(editing);
    if (c.path) this.#presence(c.path);
  }

  #presence(path) {
    const here = [...this.clients.values()].filter((c) => c.path === path);
    const people = [];
    const seen = new Set();
    for (const c of here) {
      if (seen.has(c.user.id)) {
        if (c.editing) people.find((p) => p.id === c.user.id).editing = true;
        continue;
      }
      seen.add(c.user.id);
      people.push({ id: c.user.id, name: c.user.name, editing: Boolean(c.editing) });
    }
    // Everyone on a register has access to it. Elsewhere, people only see those they may know about.
    const shared = /^#\/(registers|assets)\/[0-9a-f-]{36}/.test(path);
    for (const c of here) {
      const ids = shared ? null : this.visible(c.user);
      this.#write(c, 'presence', { path, people: ids ? people.filter((p) => ids.has(p.id)) : people });
    }
  }

  onlineUserIds() {
    return [...new Set([...this.clients.values()].map((c) => c.user.id))];
  }
}
