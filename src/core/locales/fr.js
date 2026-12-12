// French translations, split by area so they are easier to maintain. Keys are the English texts used in the code.
import shell from './fr/shell.js';
import workspace from './fr/workspace.js';
import admin from './fr/admin.js';
import server from './fr/server.js';
import core from './fr/core.js';
import assets from './fr/assets.js';
import kbTaxonomy from './fr/kb-taxonomy.js';
import kbControls from './fr/kb-controls.js';
import kbScenariosIt from './fr/kb-scenarios-it.js';
import kbScenariosEnterprise from './fr/kb-scenarios-enterprise.js';
import kbScenariosOperations from './fr/kb-scenarios-operations.js';
import kbUi from './fr/kb-ui.js';

export const parts = { shell, workspace, admin, server, core, assets, kbTaxonomy, kbControls, kbScenariosIt, kbScenariosEnterprise, kbScenariosOperations, kbUi };
export default Object.assign({}, kbTaxonomy, kbControls, kbScenariosIt, kbScenariosEnterprise, kbScenariosOperations, kbUi, core, server, admin, workspace, assets, shell);
