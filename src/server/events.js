// Live collaboration over Server-Sent Events: change notifications and presence ("who is here").
import crypto from 'node:crypto';

export class EventHub {
  constructor() {
    this.clients = new Map(); // clientId -> { id, user, res, path, at }
    this.heartbeat = setInterval(() => {
      for (const c of this.clients.values()) c.res.write(': ping\n\n');
    }, 25000);
    this.heartbeat.unref();
  }

  connect(req, res, user) {
    const id = crypto.randomUUID();
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const client = { id, user: { id: user.id, name: user.display_name }, res, path: '', at: Date.now() };
    this.clients.set(id, client);
    this.#write(client, 'hello', { clientId: id });
    req.on('close', () => {
      const path = client.path;
      this.clients.delete(id);
      if (path) this.#presence(path);
    });
    return id;
  }

  #write(client, type, data) {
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
    for (const c of here) this.#write(c, 'presence', { path, people });
  }

  onlineUserIds() {
    return [...new Set([...this.clients.values()].map((c) => c.user.id))];
  }
}
