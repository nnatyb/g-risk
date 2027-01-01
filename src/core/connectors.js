// The platforms an asset register can be filled from: what to enter to connect, and what can be brought in.
// Shared by the server (checks, calls) and the browser (setup dialog). The calls are in src/server/connectors.js.
import { N_ } from './i18n.js';

const URL_HELP = N_('The address you open in your browser, without the page.');
const url = (placeholder, help = URL_HELP) => ({ id: 'url', label: N_('Address'), type: 'url', required: true, placeholder, help });
const user = (required = true) => ({ id: 'username', label: N_('User name'), type: 'text', required });
const pass = (required = true) => ({ id: 'password', label: N_('Password'), type: 'password', secret: true, required });
const token = (label = N_('API token'), help) => ({ id: 'token', label, type: 'password', secret: true, required: true, help });
const cls = (id, label, type, on = true) => ({ id, label, type, on });

/**
 * id, label, group, fields (connection; `secret` ones never go back to the browser), classes (kinds of items:
 * id, label, type in the asset register, ticked at first), filter (an optional condition in the platform's own
 * language), setup (what to prepare on the platform, in order), note.
 */
export const CONNECTORS = [
  {
    id: 'glpi',
    label: 'GLPI',
    group: 'itsm',
    color: '#2f3f64',
    fields: [url('https://glpi.corp.local'), { id: 'appToken', label: N_('Application token'), type: 'password', secret: true, help: N_('Setup → General → API: create an API client for the address of this server.') }, token(N_('User token'), N_('On the page of a read-only GLPI user: Remote access keys → API token.'))],
    classes: [cls('Computer', N_('Computers'), 'hardware'), cls('NetworkEquipment', N_('Network equipment'), 'network'), cls('Appliance', N_('Applications (appliances)'), 'application'), cls('Software', N_('Software'), 'application', false), cls('Cluster', N_('Clusters'), 'hardware', false), cls('Phone', N_('Phones'), 'hardware', false), cls('Printer', N_('Printers'), 'hardware', false), cls('Peripheral', N_('Peripherals'), 'hardware', false), cls('Supplier', N_('Suppliers'), 'supplier', false)],
    setup: [N_('In GLPI, turn on the REST API (Setup → General → API).'), N_('Create an API client that accepts the address of this server, and copy its application token.'), N_('Use a user with read-only rights on the inventory, and copy its API token.')],
  },
  {
    id: 'servicenow',
    label: 'ServiceNow',
    group: 'itsm',
    color: '#1d5b43',
    fields: [url('https://company.service-now.com'), { ...user(false), help: N_('Leave empty to use an access token.') }, { ...pass(), label: N_('Password or access token') }],
    classes: [cls('cmdb_ci_server', N_('Servers'), 'hardware'), cls('cmdb_ci_computer', N_('Computers'), 'hardware', false), cls('cmdb_ci_netgear', N_('Network equipment'), 'network'), cls('cmdb_ci_business_app', N_('Business applications'), 'application'), cls('cmdb_ci_appl', N_('Installed applications'), 'application', false), cls('cmdb_ci_db_instance', N_('Databases'), 'application', false), cls('cmdb_ci_service', N_('Services'), 'process'), cls('cmdb_ci_vm_instance', N_('Virtual machines'), 'hardware', false)],
    filter: { label: N_('Condition (encoded query)'), placeholder: 'operational_status=1^company.name=ACME' },
    setup: [N_('Create a user for web services only, with the itil or cmdb_read role (read access to the CMDB).'), N_('In a list of the CMDB, you can copy a filter with “Copy query” and paste it as the condition.')],
  },
  {
    id: 'bmc',
    label: 'BMC Helix ITSM / Remedy',
    group: 'itsm',
    color: '#a33a12',
    fields: [url('https://helix-restapi.corp.local:8443', N_('The address of the AR System REST API, often on port 8443 (8008 without HTTPS).')), user(), pass(), { id: 'dataset', label: N_('Dataset'), type: 'text', value: 'BMC.ASSET', help: N_('BMC.ASSET is the reconciled, “golden” dataset.') }],
    classes: [cls('BMC.CORE:BMC_ComputerSystem', N_('Computer systems'), 'hardware'), cls('BMC.CORE:BMC_BusinessService', N_('Business services'), 'process'), cls('BMC.CORE:BMC_Application', N_('Applications'), 'application'), cls('BMC.CORE:BMC_ApplicationSystem', N_('Software servers (databases, web servers…)'), 'application', false), cls('BMC.CORE:BMC_Product', N_('Software products'), 'application', false)],
    filter: { label: N_('Condition (AR System qualification)'), placeholder: "'Region' = \"EMEA\"" },
    setup: [N_('Use an account with read access to the CMDB (CMDB Data View All role).'), N_('Make sure this server can reach the REST API of the AR System server.')],
  },
  {
    id: 'ucmdb',
    label: 'OpenText / HP (Micro Focus) UCMDB',
    group: 'cmdb',
    color: '#0b5d7a',
    fields: [url('https://ucmdb.corp.local:8443'), user(), pass()],
    classes: [cls('node', N_('Servers, computers and network equipment (nodes)'), 'hardware'), cls('business_application', N_('Business applications'), 'application'), cls('business_service', N_('Business services'), 'process'), cls('running_software', N_('Running software'), 'application', false), cls('cluster', N_('Clusters'), 'hardware', false)],
    setup: [N_('Create an integration user whose role allows the REST API and reading the topology.'), N_('For a large UCMDB, bring in one kind of item at a time.')],
  },
  {
    id: 'sdp',
    label: 'ManageEngine ServiceDesk Plus',
    group: 'itsm',
    color: '#8a2433',
    fields: [url('https://servicedesk.corp.local:8443', N_('For the cloud edition, add /app/ and the name of your portal.')), token(N_('API key or OAuth access token'), N_('On-premises: the technician’s API key (Admin → Technicians). Cloud: an OAuth access token.')), { id: 'edition', label: N_('Edition'), type: 'select', value: 'onprem', options: [['onprem', N_('On-premises, build 15100 or later')], ['onprem-old', N_('On-premises, before build 15100')], ['cloud', N_('Cloud')]] }],
    classes: [cls('assets', N_('All assets'), '')],
    setup: [N_('Generate an API key for a technician who can read assets.')],
    note: N_('The cloud access token lasts one hour, so automatic synchronization needs the on-premises edition.'),
  },
  {
    id: 'itop',
    label: 'iTop (Combodo)',
    group: 'cmdb',
    color: '#b4500f',
    fields: [url('https://itop.corp.local'), user(), pass()],
    classes: [cls('Server', N_('Servers'), 'hardware'), cls('VirtualMachine', N_('Virtual machines'), 'hardware'), cls('NetworkDevice', N_('Network equipment'), 'network'), cls('ApplicationSolution', N_('Application solutions'), 'application'), cls('BusinessProcess', N_('Business processes'), 'process'), cls('PC', N_('Computers'), 'hardware', false), cls('DatabaseSchema', N_('Databases'), 'application', false), cls('WebApplication', N_('Web applications'), 'application', false)],
    filter: { label: N_('Condition (OQL, after WHERE)'), placeholder: "status = 'production'" },
    setup: [N_('Give the account the “REST Services User” profile and a profile that can read the configuration items.')],
  },
  {
    id: 'jira',
    label: 'Jira Service Management Assets',
    group: 'itsm',
    color: '#0c4bb0',
    fields: [url('https://company.atlassian.net'), { ...user(), label: N_('Email address of the account') }, token(N_('API token'), N_('Created at id.atlassian.com → Security → API tokens.'))],
    classes: [cls('objects', N_('Objects found by the query below'), '')],
    filter: { label: N_('Query (AQL)'), placeholder: 'objectType IN (Server, Application)', required: true },
    setup: [N_('Use an account that can see the object schemas to import.'), N_('Test your AQL query in Jira first: every object it finds is imported.')],
    note: N_('Atlassian serves these objects from api.atlassian.com: CYPHER-Risk connects to that address too.'),
    extraHosts: ['https://api.atlassian.com'],
  },
  {
    id: 'freshservice',
    label: 'Freshservice',
    group: 'itsm',
    color: '#19704f',
    fields: [url('https://company.freshservice.com'), token(N_('API key'), N_('In Freshservice: your picture → Profile settings.'))],
    classes: [cls('assets', N_('All assets'), '')],
    setup: [N_('Copy the API key of an agent who can read assets.')],
  },
  {
    id: 'snipeit',
    label: 'Snipe-IT',
    group: 'inventory',
    color: '#2c6a94',
    fields: [url('https://snipeit.corp.local'), token()],
    classes: [cls('hardware', N_('Equipment'), 'hardware'), cls('licenses', N_('Software licenses'), 'application', false)],
    setup: [N_('Create a personal API key in Snipe-IT (your name → Manage API keys).')],
  },
  {
    id: 'netbox',
    label: 'NetBox',
    group: 'inventory',
    color: '#14606b',
    fields: [url('https://netbox.corp.local'), token()],
    classes: [cls('dcim/devices', N_('Devices'), 'hardware'), cls('virtualization/virtual-machines', N_('Virtual machines'), 'hardware'), cls('circuits/providers', N_('Circuit providers'), 'supplier', false)],
    filter: { label: N_('Filter (as in the address bar)'), placeholder: 'site=paris&status=active' },
    setup: [N_('Create a read-only API token in NetBox.')],
  },
  {
    id: 'device42',
    label: 'Device42',
    group: 'inventory',
    color: '#5a3d8a',
    fields: [url('https://device42.corp.local'), user(), pass()],
    classes: [cls('devices', N_('Devices'), 'hardware')],
    setup: [N_('Use an account with read access to devices through the API.')],
  },
  {
    id: 'rest',
    label: N_('Another platform (REST / JSON)'),
    group: 'other',
    color: '#4a5568',
    fields: [
      url('https://cmdb.corp.local/api/assets', N_('The full address that returns the list of assets in JSON.')),
      { id: 'auth', label: N_('Sign-in'), type: 'select', value: 'bearer', options: [['none', N_('None')], ['bearer', N_('Token (Authorization: Bearer)')], ['basic', N_('User name and password')], ['header', N_('Token in another header')]] },
      { id: 'header', label: N_('Header name'), type: 'text', placeholder: 'X-Api-Key', when: { auth: ['header'] } },
      { ...user(false), when: { auth: ['basic'] } },
      { ...pass(false), label: N_('Password or token'), when: { auth: ['bearer', 'basic', 'header'] } },
      { id: 'listPath', label: N_('Where the list is in the answer'), type: 'text', placeholder: 'data.items', help: N_('Leave empty if CYPHER-Risk finds it by itself.') },
      { id: 'paging', label: N_('Pages'), type: 'select', value: 'none', options: [['none', N_('Everything in one answer')], ['page', N_('page=1, 2, 3…')], ['offset', N_('offset=0, 100, 200…')]] },
      { id: 'mapping', label: N_('Fields'), type: 'textarea', placeholder: 'name = hostname\nowner = owner.email\nproduct = os.name', help: N_('One per line: CYPHER-Risk field = field of the platform. Fields with usual names are recognized without this.') },
    ],
    classes: [cls('items', N_('All items'), 'hardware')],
    setup: [N_('Any system that returns a JSON list will do: your own inventory, a script, an export.')],
  },
];
export const CONNECTOR_GROUPS = { itsm: N_('Service management (ITSM)'), cmdb: N_('Configuration database (CMDB)'), inventory: N_('Inventory'), other: N_('Other') };
export const connectorById = new Map(CONNECTORS.map((c) => [c.id, c]));

/** How often a source is synchronized, in hours; 0 = only when someone asks. */
export const SCHEDULES = { 0: N_('Only when asked'), 1: N_('Every hour'), 6: N_('Every 6 hours'), 24: N_('Every day'), 168: N_('Every week') };
/** What happens to the assets that are no longer on the platform. */
export const MISSING = { flag: N_('Keep them and mark them as missing'), retire: N_('Set them to “Retired”') };
/** Who wins when an asset was also edited in CYPHER-Risk. */
export const CONFLICT = { keep: N_('Keep what people changed here, update the rest'), replace: N_('Replace it with what the platform says') };

/** Fields a person can point to in the settings of the generic source. */
export const RECORD_FIELDS = ['key', 'name', 'type', 'description', 'owner', 'custodian', 'location', 'status', 'tags', 'vendor', 'product', 'version', 'platform', 'cpe', 'classification', 'serial', 'ip', 'relies_on'];

/** Whether a field of the connection form applies, given the other values. */
export const fieldApplies = (f, values) => !f.when || Object.entries(f.when).every(([k, list]) => list.includes(values[k]));
