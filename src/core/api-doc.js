// The programming interface for other tools. This list is both the documentation people read and the limit the
// server enforces: an access token reaches the operations below and nothing else.
import { N_ } from './i18n.js';
import { APP_NAME } from './app.js';

const E = (method, path, text, more = {}) => ({ method, path, text, ...more });

export const API_SECTIONS = [
  { title: N_('Start'), items: [
    E('GET', '/api/me', N_('The account behind the token: use it to check that the connection works')),
    E('GET', '/api/openapi.json', N_('This list in OpenAPI 3.1 format, for tools such as Postman or code generators')),
    E('GET', '/api/directory', N_('People and groups you can name as owners, with their identifiers')),
    E('GET', '/api/settings/comparison', N_('Currency of the organization, exchange rates and common scale')),
  ] },
  { title: N_('Methodologies'), items: [
    E('GET', '/api/methodologies', N_('The methodologies you can use')),
    E('GET', '/api/methodologies/:id', N_('One methodology: its factors, scales, matrix and levels')),
  ] },
  { title: N_('Risk registers'), items: [
    E('GET', '/api/registers', N_('The risk registers shared with you, with their figures')),
    E('POST', '/api/registers', N_('Create a risk register'), { body: { name: 'Payments platform', methodologyId: 'iso-27005' } }),
    E('GET', '/api/registers/:id', N_('One register with its methodology and all its risks')),
    E('GET', '/api/registers/:id/export', N_('The register as a file'), { query: { format: 'json | csv | xlsx', lang: 'en | fr' } }),
    E('GET', '/api/registers/:id/report', N_('The report, for a browser, Word or Excel. Add ?version= and the identifier of a frozen version to report on that day'), { query: { format: 'html | docx | xlsx', lang: 'en | fr' } }),
    E('GET', '/api/portfolio', N_('Every register and risk you can see, in one answer, for dashboards')),
  ] },
  { title: N_('Risks'), items: [
    E('POST', '/api/registers/:id/risks', N_('Add a risk. The ratings use the factor identifiers of the methodology; the server calculates the level'), { body: { title: 'Supplier portal unavailable', description: '', inherent: { likelihood: 3, impact: { availability: 4 } } } }),
    E('GET', '/api/risks/:id', N_('One risk with its ratings, results, treatment and history')),
    E('PUT', '/api/risks/:id', N_('Change a risk. Send the version you read: the server refuses to overwrite a newer one'), { body: { version: 3, status: 'open', residual: { likelihood: 2, impact: { availability: 4 } } } }),
    E('PUT', '/api/risks/:id/actions/:action', N_('Change the status of a treatment action: planned, in progress, done or cancelled'), { body: { status: 'done' } }),
    E('GET', '/api/risks/:id/weaknesses', N_('Weaknesses and vulnerabilities of the assets linked to a risk')),
    E('GET', '/api/registers/:id/comments', N_('The discussion of a register')),
    E('POST', '/api/registers/:id/comments', N_('Add a comment'), { body: { body: 'Backup test passed this morning' } }),
  ] },
  { title: N_('Follow-up and compliance'), items: [
    E('GET', '/api/registers/:id/compliance', N_('The frameworks a register follows, with the state of each item')),
    E('GET', '/api/registers/:id/compliance/export', N_('The Statement of Applicability, as an Excel workbook'), { query: { lang: 'en | fr' } }),
    E('GET', '/api/registers/:id/indicators', N_('The indicators of a register with their latest values')),
    E('POST', '/api/indicators/:id/values', N_('Add a value to an indicator, for example every night from a monitoring tool'), { body: { day: '2027-01-31', value: 99.95 } }),
    E('GET', '/api/registers/:id/evidence', N_('The evidence attached to risks, actions and controls: names, dates and fingerprints')),
    E('GET', '/api/registers/:id/versions', N_('The frozen versions of a register')),
    E('GET', '/api/versions/:id/compare', N_('What changed between a frozen version and today, or another version given by ?with=')),
  ] },
  { title: N_('Suppliers'), items: [
    E('GET', '/api/suppliers', N_('The suppliers you can see, with their tier, contracts, and what is late or missing')),
    E('GET', '/api/suppliers/:id', N_('One supplier')),
    E('POST', '/api/suppliers', N_('Add a supplier'), { body: { name: 'Example Hosting', kind: 'ict', data: 'confidential', access: 'limited', replace: 'months' } }),
    E('PUT', '/api/suppliers/:id', N_('Change a supplier. Send the version you read'), { body: { version: 1, exit_plan: 'tested' } }),
    E('POST', '/api/suppliers/:id/contracts', N_('Add a contract'), { body: { title: 'Hosting', start: '2027-01-01', end: '2029-12-31', renewal: 'auto', notice_days: 90 } }),
    E('GET', '/api/suppliers/:id/failure', N_('What stops working when the supplier fails')),
    E('POST', '/api/supplier-requests', N_('Ask for a new supplier. A risk manager decides'), { body: { name: 'Example Hosting', kind: 'ict', data: 'confidential', access: 'limited', why: 'Host our application' } }),
    E('POST', '/api/suppliers/:id/assessments', N_('Prepare a questionnaire'), { body: { set: 'full', lang: 'en', due: '2027-03-31' } }),
    E('GET', '/api/supplier-assessments/:id', N_('A questionnaire with its answers, score and proposed findings')),
    E('GET', '/api/supplier-assessments/:id/file', N_('The questionnaire as a file for the supplier'), { query: { format: 'html | xlsx' } }),
    E('POST', '/api/supplier-assessments/:id/answers', N_('Load the file the supplier sent back, in base64'), { body: { content: 'eyJmb3JtYXQiOi…' } }),
    E('POST', '/api/suppliers/:id/findings', N_('Add a finding'), { body: { text: 'No tested backups', severity: 'high', due: '2027-03-31' } }),
    E('PUT', '/api/supplier-findings/:id', N_('Change a finding or its state: open, doing, done, accepted'), { body: { status: 'done' } }),
    E('GET', '/api/suppliers/:id/effects', N_('The risks that count on what the supplier is missing, with their level without it')),
    E('GET', '/api/suppliers/shared', N_('What the suppliers you can see have in common: companies and countries')),
    E('POST', '/api/suppliers/:id/incidents', N_('Record an incident. PUT and DELETE on /incidents/:item change and remove it, and the same goes for the three lists below'), { body: { title: 'Two-hour outage', kind: 'outage', severity: 'medium', date: '2027-02-01', told: '2027-02-01' } }),
    E('POST', '/api/suppliers/:id/subcontractors', N_('Add a subcontractor of the supplier'), { body: { name: 'Example Data Centres Ltd', service: 'Hosting', country: 'Ireland', key: true } }),
    E('POST', '/api/suppliers/:id/levels', N_('Add a service level'), { body: { name: 'Availability', unit: '%', direction: 'min', target: 99.9 } }),
    E('POST', '/api/suppliers/:id/exit-steps', N_('Add a step'), { body: { text: 'Get our data back', due: '2027-06-30' } }),
    E('POST', '/api/suppliers/:id/levels/:item/values', N_('Record the value of a service level, from your monitoring tool for example'), { body: { value: 99.95, day: '2027-01-31' } }),
    E('POST', '/api/suppliers/:id/exit', N_('Start leaving a supplier: prepares the steps with their dates'), { body: { date: '2027-06-30' } }),
    E('POST', '/api/suppliers/:id/exit-tests', N_('Record a test of the exit plan: ok, partial or failed'), { body: { result: 'ok', note: 'Data restored at the other supplier' } }),
    E('GET', '/api/suppliers/export', N_('The list as a CSV file'), { query: { lang: 'en | fr' } }),
  ] },
  { title: N_('Assets and vulnerabilities'), items: [
    E('GET', '/api/asset-registers', N_('The asset registers shared with you')),
    E('GET', '/api/asset-registers/:id', N_('One asset register with all its assets and the risks that use them')),
    E('POST', '/api/asset-registers/:id/assets', N_('Add an asset'), { body: { name: 'srv-web-01', type: 'hardware' } }),
    E('GET', '/api/assets/:id', N_('One asset')),
    E('PUT', '/api/assets/:id', N_('Change an asset. Send the version you read'), { body: { version: 1, name: 'srv-web-01' } }),
    E('GET', '/api/assets/:id/weaknesses', N_('Weaknesses and known vulnerabilities of an asset')),
    E('GET', '/api/vulns', N_('Search the vulnerability database')),
  ] },
];

export const API_ENDPOINTS = API_SECTIONS.flatMap((s) => s.items.map((x) => ({ ...x, section: s.title })));
const ALLOWED = new Set(API_ENDPOINTS.map((x) => `${x.method} ${x.path}`));
export const apiAllows = (method, pattern) => ALLOWED.has(`${method} ${pattern}`);

export const TOKEN_SCOPES = { read: N_('Read only'), write: N_('Read and write') };
export const TOKEN_MODES = { off: N_('Nobody: the programming interface is off'), managers: N_('Administrators and risk managers'), everyone: N_('Everyone who can sign in') };
export const TOKEN_PREFIX = 'cypher_risk_';
export const TOKEN_DAYS = [30, 90, 180, 365];
export const TOKENS_PER_PERSON = 20;

export function openApi({ t, version, url = '' }) {
  const paths = {};
  for (const e of API_ENDPOINTS) {
    const names = [...e.path.matchAll(/:(\w+)/g)].map((m) => m[1]);
    const path = e.path.replace(/:(\w+)/g, '{$1}');
    const write = e.method !== 'GET';
    (paths[path] ??= {})[e.method.toLowerCase()] = {
      summary: t(e.text),
      tags: [t(e.section)],
      parameters: [
        ...names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
        ...Object.entries(e.query ?? {}).map(([name, v]) => ({ name, in: 'query', required: false, schema: { type: 'string', enum: v.split(' | ') } })),
      ],
      ...(e.body ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' }, example: e.body } } } } : {}),
      responses: {
        200: { description: t('Success') },
        ...(write ? { 400: { description: t('Something in the request is missing or wrong: "error" says what') } } : {}),
        401: { description: t('The token is missing, expired or revoked') },
        403: { description: t('The token or your role does not allow it') },
        ...(names.length ? { 404: { description: t('Not found, or not shared with you') } } : {}),
        429: { description: t('Too many requests: wait a minute') },
      },
    };
  }
  return {
    openapi: '3.1.0',
    info: { title: APP_NAME, version, license: { name: 'GPL-3.0', identifier: 'GPL-3.0-only' } },
    servers: [{ url: url || '/' }],
    components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
    security: [{ token: [] }],
    paths,
  };
}
