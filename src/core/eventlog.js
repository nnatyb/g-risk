// The event log: what each recorded action means (category, severity, outcome), in words for the page and in
// the fixed terms log servers expect; and the log servers events can be sent to. Shared by server and browser.
import { N_ } from './i18n.js';

export const EVENT_CATEGORIES = {
  authentication: { label: N_('Sign-in'), icon: '🔑' },
  access: { label: N_('People & access'), icon: '👥' },
  risk: { label: N_('Risks'), icon: '⚠' },
  asset: { label: N_('Assets'), icon: '◫' },
  data: { label: N_('Exports & backups'), icon: '⇩' },
  integration: { label: N_('Integrations'), icon: '⇄' },
  configuration: { label: N_('Settings'), icon: '⚙' },
};
/** From least to most serious. `syslog` and `cef` are the numbers of those formats. */
export const SEVERITIES = {
  info: { label: N_('Information'), rank: 0, syslog: 6, cef: 2 },
  notice: { label: N_('Notable'), rank: 1, syslog: 5, cef: 4 },
  warning: { label: N_('Warning'), rank: 2, syslog: 4, cef: 6 },
  error: { label: N_('Serious'), rank: 3, syslog: 3, cef: 8 },
};

export const EVENT_ACTIONS = {
  create: N_('Created'), review: N_('Reviewed'), decide: N_('Decision'), update: N_('Changed'), delete: N_('Deleted'), export: N_('Exported'), report: N_('Report'), import: N_('Imported'), share: N_('Shared'), unshare: N_('Access removed'), translate: N_('Texts in another language saved'), comment: N_('Comment'), 'comment-edited': N_('Comment edited'), 'comment-deleted': N_('Comment deleted'), analysis: N_('Analysis'), weaknesses: N_('Weaknesses reviewed'), 'accept-request': N_('Acceptance requested'), 'accept-approve': N_('Acceptance approved'), 'accept-refuse': N_('Acceptance refused'), 'accept-end': N_('Acceptance ended'), 'action-checked': N_('Action checked'), 'action-returned': N_('Action sent back'), vulnerabilities: N_('New vulnerabilities found'),
  backup: N_('Backup downloaded'), restore: N_('Backup restored'), test: N_('Test'), setup: N_('First setup'), login: N_('Sign-in'), 'login-failed': N_('Sign-in failed'), 'login-password-ok': N_('Password accepted'), 'login-mfa': N_('Two-step code accepted'), 'mfa-failed': N_('Two-step code refused'), 'mfa-enabled': N_('Two-step sign-in on'), 'mfa-disabled': N_('Two-step sign-in off'), 'sso-failed': N_('Single sign-on failed'), logout: N_('Sign-out'), 'logout-everywhere': N_('Signed out everywhere'),
  'password-changed': N_('Password changed'), 'password-reset': N_('Password reset'), provisioned: N_('Account created at sign-in'), 'add-member': N_('Member added'), 'remove-member': N_('Member removed'), 'ai-run': N_('AI used'),
  sync: N_('Synchronized'), 'sync-failed': N_('Synchronization failed'), 'forward-failed': N_('Forwarding interrupted'), 'forward-restored': N_('Forwarding restored'), purge: N_('Old events deleted'), send: N_('Sent'), verify: N_('Integrity checked'), 'verify-failed': N_('Integrity check failed'),
};
export const EVENT_ENTITIES = {
  register: N_('Risk register'), risk: N_('Risk'), compliance: N_('Compliance'), evidence: N_('Evidence'), indicator: N_('Risk indicator'), version: N_('Frozen version'), workshop: N_('Workshop'), comment: N_('Discussion'), member: N_('Access'), 'asset-register': N_('Asset register'), asset: N_('Asset'), supplier: N_('Supplier'), methodology: N_('Methodology'), user: N_('Person'), group: N_('Group'), token: N_('Access token'), auth: N_('Sign-in'), 'identity-provider': N_('Sign-in source'), settings: N_('Settings'), system: N_('System'), vulnerabilities: N_('Vulnerability database'), 'asset-source': N_('Asset platform'), 'log-target': N_('Log server'), 'event-log': N_('Event log'), 'grc-hub': N_('GRC Hub'),
};

const CATEGORY = { auth: 'authentication', user: 'access', group: 'access', member: 'access', token: 'access', risk: 'risk', register: 'risk', comment: 'risk', compliance: 'risk', evidence: 'risk', indicator: 'risk', version: 'risk', workshop: 'risk', asset: 'asset', supplier: 'risk', 'asset-register': 'asset', vulnerabilities: 'asset', 'asset-source': 'integration', 'log-target': 'integration', 'grc-hub': 'integration' };
const WARNING = new Set(['login-failed', 'mfa-failed', 'sso-failed', 'mfa-disabled', 'password-reset', 'restore', 'sync-failed', 'forward-failed', 'purge', 'accept-approve']);
const NOTICE = new Set(['delete', 'send', 'share', 'unshare', 'add-member', 'remove-member', 'backup', 'export', 'setup', 'provisioned', 'password-changed', 'mfa-enabled', 'logout-everywhere', 'vulnerabilities', 'accept-request', 'accept-refuse', 'accept-end', 'decide']);
const FAILURES = new Set(['login-failed', 'mfa-failed', 'sso-failed', 'sync-failed', 'forward-failed', 'verify-failed']);
const ADMIN = new Set(['user', 'group', 'identity-provider', 'settings', 'log-target', 'asset-source', 'event-log', 'grc-hub']);
const SIGN_IN = new Set(['mfa-enabled', 'mfa-disabled', 'password-changed', 'setup']);
const DATA = new Set(['export', 'report', 'backup', 'restore']);

/** { category, severity, outcome } of an action. */
export function classify(entity, action) {
  const category = DATA.has(action) ? 'data' : SIGN_IN.has(action) ? 'authentication' : CATEGORY[entity] ?? 'configuration';
  let severity = 'info';
  if (NOTICE.has(action) || (ADMIN.has(entity) && ['create', 'update'].includes(action))) severity = 'notice';
  // Removing a whole register, a way to sign in or a log server matters more than removing one risk.
  if (WARNING.has(action) || (action === 'delete' && ['register', 'asset-register', 'identity-provider', 'user', 'log-target', 'grc-hub'].includes(entity))) severity = 'warning';
  if (action === 'verify-failed') severity = 'error';
  return { category, severity, outcome: FAILURES.has(action) ? 'failure' : 'success' };
}

/** Names of the fields shown in "what changed". Fields of a methodology show their own name. */
export const CHANGE_LABELS = {
  title: N_('Title'), reason: N_('Reason for the change'), name: N_('Name'), status: N_('Status'), owner: N_('Owner'), stage: N_('Stage'), review_date: N_('Review date'), type: N_('Type'), category: N_('Category'), description: N_('Description'), custodian: N_('Custodian'), location: N_('Location'), classification: N_('Classification'), tags: N_('Tags'), ref: N_('Reference'),
  inherent_level: N_('Inherent level'), residual_level: N_('Residual level'), 'treatment.option': N_('Treatment decision'), 'treatment.plan': N_('Treatment plan'), 'treatment.owner': N_('Treatment owner'), 'treatment.due': N_('Due date'), 'treatment.cost': N_('Cost'), 'treatment.actions': N_('Treatment actions'),
};

const short = (v) => {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 160 ? `${s.slice(0, 157)}…` : s;
};
const PLAIN = ['ref', 'title', 'name', 'status', 'owner', 'stage', 'review_date', 'type', 'category', 'description', 'custodian', 'location', 'classification', 'tags'];

/** What differs between two versions of a risk or an asset: [{ field, from, to }], at most 40. */
export function changesBetween(before, after) {
  const out = [];
  const push = (field, a, b) => {
    const [from, to] = [a ?? '', b ?? ''];
    if (JSON.stringify(from) !== JSON.stringify(to)) out.push({ field, from: short(from), to: short(to) });
  };
  const inside = (prefix, a, b) => {
    for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) push(`${prefix}.${k}`, a?.[k], b?.[k]);
  };
  for (const k of PLAIN) if (after[k] !== undefined) push(k, before[k], after[k]);
  for (const k of ['inherent', 'residual']) {
    if (after[k] === undefined) continue;
    push(`${k}_level`, before[`${k}_result`]?.band?.label, after[`${k}_result`]?.band?.label);
    inside(k, before[k], after[k]);
  }
  if (after.reason) out.push({ field: 'reason', from: '', to: after.reason.slice(0, 1000) });
  if (after.treatment) {
    for (const k of ['option', 'plan', 'owner', 'due', 'cost']) push(`treatment.${k}`, before.treatment?.[k], after.treatment[k]);
    const actions = (x) => (x.treatment?.actions ?? []).map((a) => `${a.title} [${[a.status, a.owner, a.due].filter(Boolean).join(', ')}]`).join('; ');
    push('treatment.actions', actions(before), actions(after));
  }
  for (const k of ['data', 'tech', 'valuation']) if (after[k]) inside(k, before[k], after[k]);
  return out.slice(0, 40);
}

// ---------- log servers ----------
const syslog = (port, protocol, format) => [
  { id: 'host', label: N_('Server'), type: 'text', required: true, placeholder: 'siem.corp.local' },
  { id: 'port', label: N_('Port'), type: 'number', value: port, required: true },
  { id: 'protocol', label: N_('Transport'), type: 'select', value: protocol, options: [['udp', N_('UDP (no confirmation)')], ['tcp', 'TCP'], ['tls', N_('TCP encrypted with TLS')]] },
  { id: 'format', label: N_('Format'), type: 'select', value: format, options: [['json', 'JSON'], ['cef', 'CEF'], ['leef', 'LEEF'], ['text', N_('Plain text')]] },
  { id: 'header', label: N_('Syslog header'), type: 'select', value: 'rfc3164', options: [['rfc3164', 'RFC 3164 (BSD)'], ['rfc5424', 'RFC 5424']] },
];
const url = (placeholder, help) => ({ id: 'url', label: N_('Address'), type: 'url', required: true, placeholder, help });
const token = (label) => ({ id: 'token', label, type: 'password', secret: true, required: true });

/** Same shape as the asset platforms: fields to enter (`secret` ones never go back to the browser), what to prepare. */
export const LOG_TARGETS = [
  {
    id: 'wazuh', label: 'Wazuh', color: '#1f5f99', transport: 'syslog', rules: true,
    fields: syslog(514, 'tcp', 'json'),
    setup: [N_('On the Wazuh manager, add a <remote> block with <connection>syslog</connection>, the same port and protocol, and the address of this server in <allowed-ips>.'), N_('Add the rules file offered below to /var/ossec/etc/rules, then restart the manager.')],
  },
  {
    id: 'splunk', label: 'Splunk', color: '#33691e', transport: 'hec', scheme: 'Splunk',
    fields: [url('https://splunk.corp.local:8088', N_('The address of the HTTP Event Collector.')), token(N_('HEC token')), { id: 'index', label: N_('Index'), type: 'text', placeholder: 'main', help: N_('Leave empty to use the index of the token.') }, { id: 'sourcetype', label: N_('Source type'), type: 'text', value: 'cypher_risk:event' }],
    setup: [N_('In Splunk: Settings → Data inputs → HTTP Event Collector → New token. Leave “indexer acknowledgment” off.')],
  },
  {
    id: 'elastic', label: 'Elasticsearch / OpenSearch', color: '#07605a', transport: 'bulk',
    fields: [
      url('https://elastic.corp.local:9200'),
      { id: 'auth', label: N_('Sign-in'), type: 'select', value: 'apikey', options: [['apikey', N_('API key')], ['basic', N_('User name and password')], ['none', N_('None')]] },
      { id: 'username', label: N_('User name'), type: 'text', when: { auth: ['basic'] } },
      { ...token(N_('API key or password')), when: { auth: ['apikey', 'basic'] } },
      { id: 'index', label: N_('Index or data stream'), type: 'text', value: 'logs-cypher_risk-default', required: true },
    ],
    setup: [N_('Create an API key (encoded form) allowed to create documents in that index.'), N_('Events follow the Elastic Common Schema, so the Security app understands them.')],
  },
  {
    id: 'crowdstrike', label: 'CrowdStrike Falcon Next-Gen SIEM', color: '#a11212', transport: 'hec', scheme: 'Bearer',
    fields: [url('https://….ingest.us-1.crowdstrike.com/services/collector', N_('Copied from the data connector page in Falcon.')), token(N_('API key of the connector')), { id: 'sourcetype', label: N_('Source type'), type: 'text', value: 'cypher_risk' }],
    setup: [N_('In Falcon: Next-Gen SIEM → Data connectors → HEC / HTTP Event Connector, with a JSON parser.'), N_('Copy the address and the key: the key is shown once.')],
  },
  {
    id: 'logrhythm', label: 'LogRhythm', color: '#0d4f8b', transport: 'syslog', fields: syslog(514, 'udp', 'cef'),
    setup: [N_('Turn on the syslog server of a System Monitor agent, then accept this server as a log source that sends CEF.')],
  },
  {
    id: 'manageengine', label: 'ManageEngine Log360 / EventLog Analyzer', color: '#8a2433', transport: 'syslog', fields: syslog(514, 'udp', 'cef'),
    setup: [N_('Add this server as a syslog device, and check that the port below is one it listens on.')],
  },
  {
    id: 'sentinel', label: 'Microsoft Sentinel', color: '#0b5394', transport: 'syslog', fields: syslog(514, 'tcp', 'cef'),
    setup: [N_('Send to a Linux log forwarder with the Azure Monitor Agent and the “Common Event Format via AMA” connector.')],
  },
  {
    id: 'qradar', label: 'IBM QRadar', color: '#16489e', transport: 'syslog', fields: syslog(514, 'tcp', 'leef'),
    setup: [N_('Add a log source of type Universal LEEF, with the name of this server as identifier.')],
  },
  {
    id: 'arcsight', label: 'OpenText ArcSight', color: '#0b5d7a', transport: 'syslog', fields: syslog(514, 'tcp', 'cef'),
    setup: [N_('Point it to a Syslog NG Daemon SmartConnector.')],
  },
  { id: 'syslog', label: N_('Other syslog server (Graylog, rsyslog, FortiSIEM…)'), color: '#4a5568', transport: 'syslog', fields: syslog(514, 'udp', 'json'), setup: [] },
  {
    id: 'webhook', label: N_('Webhook (SOAR, automation)'), color: '#5a3d8a', transport: 'webhook',
    fields: [url('https://automation.corp.local/hooks/cypher-risk'), { ...token(N_('Signing secret')), required: false, help: N_('Optional. Each call then carries X-Cypher-Risk-Signature: the HMAC-SHA256 of its body.') }],
    setup: [N_('Each call sends { "events": [ … ] } in JSON. Answer with a 2xx status, or CYPHER-Risk sends them again.')],
  },
  {
    id: 'file', label: N_('File on this server, for an agent'), color: '#5b4a1f', transport: 'file', fields: [],
    setup: [N_('One JSON event per line, for the agent you already have: Wazuh agent, Splunk Universal Forwarder, Elastic Agent, Filebeat…')],
  },
];
export const logTargetById = new Map(LOG_TARGETS.map((x) => [x.id, x]));
