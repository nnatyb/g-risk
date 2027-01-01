// Live events, presence, notifications and the people directory.
import { HttpError } from '../http.js';

export function collabRoutes(router, ctx) {
  const { store, events } = ctx;

  // Long-lived Server-Sent Events stream. The handler takes over the response.
  router.get('/api/events', ({ req, res, auth }) => {
    events.connect(req, res, auth.user, auth.tokenHash);
    return { __handled: true };
  });

  router.post('/api/presence', async ({ auth, body }) => {
    const b = await body();
    const path = String(b.path ?? '');
    // Only announce presence on registers the user may see.
    const m = path.match(/^#\/(?:registers|assets)\/([0-9a-f-]{36})/);
    if (m && !ctx.iam.registerRole(auth.user, m[1])) throw new HttpError(403, 'No access');
    if (b.editing !== undefined) events.setEditing(b.clientId, auth.user.id, b.editing);
    else events.setPath(b.clientId, auth.user.id, path);
    return { ok: true };
  });

  router.get('/api/notifications', ({ req, auth }) => ({ items: store.listNotifications(auth.user.id, 50, ctx.lang(req, auth)), unread: store.unreadCount(auth.user.id) }));
  router.post('/api/notifications/read', async ({ auth, body }) => {
    const b = await body();
    store.markRead(auth.user.id, b.id ?? null);
    return { unread: store.unreadCount(auth.user.id) };
  });

  // People picker for owners, mentions and sharing.
  router.get('/api/directory', ({ auth }) => {
    const d = ctx.visibility.directory(auth.user);
    const seen = new Set(d.users.map((u) => u.id));
    return { ...d, online: events.onlineUserIds().filter((id) => seen.has(id)) };
  });
}
