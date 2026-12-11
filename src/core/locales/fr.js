// French translations, split by area so they are easier to maintain. Keys are the English texts used in the code.
import shell from './fr/shell.js';
import workspace from './fr/workspace.js';
import admin from './fr/admin.js';
import server from './fr/server.js';
import core from './fr/core.js';
import assets from './fr/assets.js';

export const parts = { shell, workspace, admin, server, core, assets };
export default Object.assign({}, core, server, admin, workspace, assets, shell);
