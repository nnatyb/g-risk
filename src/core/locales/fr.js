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
import kbFrameworks from './fr/kb-frameworks.js';
import frameworks from './fr/frameworks.js';
import kbUi from './fr/kb-ui.js';
import kbWeaknesses from './fr/kb-weaknesses.js';
import vulnUi from './fr/vulns.js';
import studio from './fr/studio.js';
import integrations from './fr/integrations.js';
import prelaunch from './fr/prelaunch.js';
import follow from './fr/follow.js';
import suppliers from './fr/suppliers.js';
import assessments from './fr/assessments.js';
import supplierlife from './fr/supplierlife.js';
import learn from './fr/learn.js';
import hub from './fr/hub.js';

export const parts = { shell, workspace, admin, server, core, assets, kbTaxonomy, kbControls, kbScenariosIt, kbScenariosEnterprise, kbScenariosOperations, kbFrameworks, kbUi, kbWeaknesses, vulnUi, studio, frameworks, integrations, prelaunch, follow, suppliers, assessments, supplierlife, learn, hub };
export default Object.assign({}, kbTaxonomy, kbControls, kbScenariosIt, kbScenariosEnterprise, kbScenariosOperations, kbFrameworks, kbUi, kbWeaknesses, vulnUi, studio, frameworks, integrations, prelaunch, follow, suppliers, assessments, supplierlife, learn, hub, core, server, admin, workspace, assets, shell);
