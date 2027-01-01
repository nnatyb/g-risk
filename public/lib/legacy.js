// What this browser remembered under the first name of the application (language, folded menus, page sizes, drafts)
// moves to the new one. Runs once, before anything reads it.
import { APP_ID } from '/core/app.js';
import { OLD } from '/core/legacy.js';

for (const name of ['localStorage', 'sessionStorage']) {
  try {
    const store = window[name];
    for (const key of Object.keys(store).filter((k) => k.startsWith(`${OLD.id}:`))) {
      const now = APP_ID + key.slice(OLD.id.length);
      if (store.getItem(now) === null) store.setItem(now, store.getItem(key));
      store.removeItem(key);
    }
  } catch {
    /* storage is off in this browser */
  }
}
