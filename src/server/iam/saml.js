// SAML 2.0 sign-in (service provider), using only node:crypto. Sign-in starts here with a redirect to the identity
// provider, which answers with a signed response posted by the browser.
// On purpose, little is accepted: one assertion, RSA signatures with SHA-2, exclusive canonicalization, the
// certificates entered by the administrator (never the one inside the message), and only answers to a request made here.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { newToken, sha256b64url } from './crypto.js';
import { L, N_ } from '../../core/i18n.js';

const userError = (m) => Object.assign(new Error(String(m)), { msg: m });

const NS = {
  p: 'urn:oasis:names:tc:SAML:2.0:protocol',
  a: 'urn:oasis:names:tc:SAML:2.0:assertion',
  md: 'urn:oasis:names:tc:SAML:2.0:metadata',
  ds: 'http://www.w3.org/2000/09/xmldsig#',
  ec: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  xml: 'http://www.w3.org/XML/1998/namespace',
};
const C14N = NS.ec;
const ENVELOPED = `${NS.ds}enveloped-signature`;
const SIGNATURES = { 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256': 'sha256', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384': 'sha384', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512': 'sha512' };
const DIGESTS = { 'http://www.w3.org/2001/04/xmlenc#sha256': 'sha256', 'http://www.w3.org/2001/04/xmldsig-more#sha384': 'sha384', 'http://www.w3.org/2001/04/xmlenc#sha512': 'sha512' };
const POST = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST';
const REDIRECT = 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect';
const SKEW = 120_000;

const MS = 'http://schemas.microsoft.com/ws/2008/06/identity/claims';
const WS = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims';
export const SAML_PRESETS = {
  entra: {
    label: 'Microsoft Entra ID (Microsoft 365)',
    claims: { username: `${WS}/name`, email: `${WS}/emailaddress`, name: 'http://schemas.microsoft.com/identity/claims/displayname', groups: `${MS}/groups` },
    note: N_('Create an enterprise application without gallery, then choose SAML. Identifier and reply URL: the two addresses shown below. Add a group claim to map groups; groups arrive as object IDs.'),
  },
  adfs: {
    label: N_('Active Directory Federation Services (on-premises)'),
    claims: { username: `${WS}/upn`, email: `${WS}/emailaddress`, name: `${WS}/name`, groups: 'http://schemas.xmlsoap.org/claims/Group' },
    note: N_('Add a relying party trust from the metadata address shown below, then issue the UPN, email, name and group claims, and a persistent Name ID. Do not encrypt the assertion.'),
  },
  keycloak: {
    label: 'Keycloak',
    claims: { username: 'username', email: 'email', name: 'name', groups: 'groups' },
    note: N_('Create a SAML client whose ID is the identifier shown below, sign the assertions, and add mappers for username, email, name and groups.'),
  },
  okta: {
    label: 'Okta',
    claims: { username: 'username', email: 'email', name: 'name', groups: 'groups' },
    note: N_('Create a SAML 2.0 application, then add the attribute statements username, email and name, and a group attribute statement named groups.'),
  },
  generic: { label: N_('Other SAML 2.0 provider'), claims: { username: 'uid', email: 'mail', name: 'displayName', groups: 'groups' }, note: '' },
};

// ---------- XML: the subset SAML needs, with namespaces; document types, processing instructions and CDATA are refused ----------
const NAME = '[A-Za-z_][\\w.-]*';
const QNAME = new RegExp(`^(?:(${NAME}):)?(${NAME})$`);
const bad = () => userError(L('The answer of the sign-in service is not valid XML'));

function decode(s) {
  return s.replace(/&([^;&]*);?/g, (all, name) => {
    if (!all.endsWith(';')) throw bad();
    const known = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name];
    if (known) return known;
    const m = name.match(/^#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}))$/);
    const code = m ? parseInt(m[1] ?? m[2], m[1] ? 16 : 10) : 0;
    if (!code || code > 0x10ffff || (code < 32 && ![9, 10, 13].includes(code))) throw bad();
    return String.fromCodePoint(code);
  });
}

export function parseXml(source) {
  const s = String(source).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  if (s.length > 1_000_000 || /[\0-\x08\x0b\x0c\x0e-\x1f]/.test(s)) throw bad();
  let i = s.match(/^<\?xml\s[^<>]*\?>/)?.[0].length ?? 0;
  let root = null;
  const open = [];
  const TAG = new RegExp(`(${NAME}(?::${NAME})?)((?:\\s+${NAME}(?::${NAME})?\\s*=\\s*(?:"[^"<]*"|'[^'<]*'))*)\\s*(/?)>`, 'y');
  const text = (raw) => {
    if (!raw) return;
    if (open.length) {
      if (raw.includes(']]>')) throw bad();
      const list = open.at(-1).children;
      const v = decode(raw);
      // Around a comment, the text stays one text: nothing after the comment can be lost.
      if (typeof list.at(-1) === 'string') list[list.length - 1] += v;
      else list.push(v);
    } else if (raw.trim()) throw bad();
  };
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    text(s.slice(i, lt < 0 ? s.length : lt));
    if (lt < 0) break;
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('--', lt + 4);
      if (end < 0 || s[end + 2] !== '>') throw bad();
      i = end + 3;
    } else if (s.startsWith('</', lt)) {
      const end = s.indexOf('>', lt);
      const el = open.pop();
      if (end < 0 || !el || s.slice(lt + 2, end).trimEnd() !== el.name) throw bad();
      i = end + 1;
    } else {
      TAG.lastIndex = lt + 1;
      const m = TAG.exec(s);
      if (!m || (root && !open.length) || open.length > 60) throw bad();
      const parent = open.at(-1) ?? null;
      const scope = new Map(parent?.scope ?? [['', ''], ['xml', NS.xml]]);
      const attrs = [];
      const seen = new Set();
      for (const a of m[2].matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const [, name, v1, v2] = a;
        if (seen.has(name)) throw bad();
        seen.add(name);
        const value = decode((v1 ?? v2).replace(/[\t\n]/g, ' '));
        if (name === 'xmlns') scope.set('', value);
        else if (name.startsWith('xmlns:')) {
          if (!value || ['xml', 'xmlns'].includes(name.slice(6))) throw bad();
          scope.set(name.slice(6), value);
        } else {
          const q = name.match(QNAME);
          if (!q) throw bad();
          attrs.push({ name, prefix: q[1] ?? '', local: q[2], value });
        }
      }
      const q = m[1].match(QNAME);
      const el = { name: m[1], prefix: q[1] ?? '', local: q[2], attrs, scope, children: [], parent };
      const uri = (prefix) => {
        if (!scope.has(prefix)) throw bad();
        return scope.get(prefix);
      };
      el.ns = uri(el.prefix);
      for (const a of attrs) a.ns = a.prefix ? uri(a.prefix) : '';
      if (new Set(attrs.map((a) => `${a.ns} ${a.local}`)).size !== attrs.length) throw bad();
      if (parent) parent.children.push(el);
      else root = el;
      if (!m[3]) open.push(el);
      i = TAG.lastIndex;
    }
  }
  if (!root || open.length) throw bad();
  return root;
}

const elements = (el) => el.children.filter((c) => typeof c !== 'string');
const kids = (el, ns, local) => (el ? elements(el).filter((c) => c.ns === ns && c.local === local) : []);
const kid = (el, ns, local) => kids(el, ns, local)[0] ?? null;
const attr = (el, local) => el?.attrs.find((a) => !a.prefix && a.local === local)?.value ?? '';
const textOf = (el) => (el ? el.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('').trim() : '');
const all = (el) => [el, ...elements(el).flatMap(all)];

// ---------- exclusive canonicalization (without comments) ----------
const escText = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escAttr = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function canonicalize(el, { skip = null, inclusive = [] } = {}, rendered = new Map([['', '']])) {
  const used = new Set([el.prefix, ...el.attrs.map((a) => a.prefix).filter(Boolean), ...inclusive.filter((p) => el.scope.has(p))]);
  used.delete('xml');
  const now = new Map(rendered);
  let out = `<${el.name}`;
  for (const p of [...used].sort(order)) {
    const uri = el.scope.get(p);
    if (now.get(p) === uri) continue;
    now.set(p, uri);
    out += ` xmlns${p ? `:${p}` : ''}="${escAttr(uri)}"`;
  }
  for (const a of [...el.attrs].sort((x, y) => order(x.ns, y.ns) || order(x.local, y.local))) out += ` ${a.name}="${escAttr(a.value)}"`;
  out += '>';
  for (const c of el.children) if (c !== skip) out += typeof c === 'string' ? escText(c) : canonicalize(c, { skip, inclusive }, now);
  return `${out}</${el.name}>`;
}

// ---------- signature ----------
const inclusiveOf = (el) => {
  const list = kid(el, NS.ec, 'InclusiveNamespaces');
  return list ? attr(list, 'PrefixList').split(/\s+/).filter(Boolean).map((p) => (p === '#default' ? '' : p)) : [];
};

/** Whether `el` carries its own valid signature by one of the certificates. Anything unusual is refused. */
export function signedBy(el, certificates) {
  const signatures = kids(el, NS.ds, 'Signature');
  if (!signatures.length) return false;
  const refuse = () => userError(L('The signature of the sign-in service is not valid or uses a method CYPHER-Risk does not accept (RSA with SHA-256, SHA-384 or SHA-512 is needed)'));
  if (signatures.length > 1) throw refuse();
  const signature = signatures[0];
  const infos = kids(signature, NS.ds, 'SignedInfo');
  const info = infos[0];
  const references = kids(info, NS.ds, 'Reference');
  const method = kid(info, NS.ds, 'CanonicalizationMethod');
  const hash = SIGNATURES[attr(kid(info, NS.ds, 'SignatureMethod'), 'Algorithm')];
  if (infos.length !== 1 || references.length !== 1 || attr(method, 'Algorithm') !== C14N || !hash) throw refuse();
  const ref = references[0];
  const id = attr(el, 'ID');
  if (!id || attr(ref, 'URI') !== `#${id}`) throw refuse();
  const transforms = kids(kid(ref, NS.ds, 'Transforms'), NS.ds, 'Transform');
  const names = transforms.map((x) => attr(x, 'Algorithm'));
  if (names.length !== 2 || names[0] !== ENVELOPED || names[1] !== C14N) throw refuse();
  const digest = DIGESTS[attr(kid(ref, NS.ds, 'DigestMethod'), 'Algorithm')];
  const expected = Buffer.from(textOf(kid(ref, NS.ds, 'DigestValue')), 'base64');
  const actual = digest ? crypto.createHash(digest).update(canonicalize(el, { skip: signature, inclusive: inclusiveOf(transforms[1]) })).digest() : null;
  if (!actual || expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw refuse();
  const signed = Buffer.from(canonicalize(info, { inclusive: inclusiveOf(method) }));
  const value = Buffer.from(textOf(kid(signature, NS.ds, 'SignatureValue')), 'base64');
  const ok = certificates.some((pem) => {
    const key = new crypto.X509Certificate(pem).publicKey;
    return key.asymmetricKeyType === 'rsa' && crypto.verify(hash, signed, { key, padding: crypto.constants.RSA_PKCS1_PADDING }, value);
  });
  if (!ok) throw refuse();
  return true;
}

// ---------- configuration ----------
/** Certificates from a text: PEM blocks, or the bare base64 found in metadata. Returns PEM; throws on anything else. */
export function readCertificates(text) {
  const s = String(text ?? '').trim();
  if (!s) return [];
  const blocks = s.includes('BEGIN CERTIFICATE') ? [...s.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)].map((m) => m[1]) : s.split(/\n\s*\n/);
  return blocks.map((b) => {
    try {
      const cert = new crypto.X509Certificate(Buffer.from(b.replace(/\s+/g, ''), 'base64'));
      if (cert.publicKey.asymmetricKeyType !== 'rsa') throw new Error();
      return cert.toString().trim();
    } catch {
      throw userError(L('A signing certificate cannot be read: paste an RSA certificate in PEM format'));
    }
  });
}

/** What the metadata file of an identity provider says: { idpEntityId, ssoUrl, certificates }. */
export function readMetadata(text) {
  const root = parseXml(String(text).trim());
  const entity = all(root).filter((e) => e.ns === NS.md && e.local === 'EntityDescriptor').find((e) => kid(e, NS.md, 'IDPSSODescriptor'));
  const idp = kid(entity, NS.md, 'IDPSSODescriptor');
  const sso = kids(idp, NS.md, 'SingleSignOnService').find((x) => attr(x, 'Binding') === REDIRECT);
  if (!idp || !sso) throw userError(L('This is not the metadata of a SAML 2.0 sign-in service that accepts redirects'));
  const certs = kids(idp, NS.md, 'KeyDescriptor').filter((k) => attr(k, 'use') !== 'encryption').flatMap((k) => all(k).filter((e) => e.ns === NS.ds && e.local === 'X509Certificate').map(textOf));
  return { idpEntityId: attr(entity, 'entityID'), ssoUrl: attr(sso, 'Location'), certificates: [...new Set(certs.map((c) => readCertificates(c)[0]))].join('\n') };
}

const xml = (s) => escAttr(String(s)).replace(/>/g, '&gt;');
export const entityIdOf = (cfg, base) => cfg.spEntityId || `${base}/metadata`;
/** The file that describes CYPHER-Risk to the identity provider. `base`: address of this sign-in source. */
export const spMetadata = (cfg, base) => `<?xml version="1.0" encoding="UTF-8"?>
<md:EntityDescriptor xmlns:md="${NS.md}" entityID="${xml(entityIdOf(cfg, base))}"><md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="${NS.p}"><md:AssertionConsumerService Binding="${POST}" Location="${xml(`${base}/acs`)}" index="0" isDefault="true"/></md:SPSSODescriptor></md:EntityDescriptor>
`;

// ---------- sign-in ----------
const flows = new Map(); // relay state -> { providerId, requestId, returnTo, browser, at }
const tickets = new Map(); // ticket -> { providerId, profile, returnTo, browser, at }
function sweep() {
  const now = Date.now();
  for (const [k, v] of flows) if (v.at < now - 10 * 60_000) flows.delete(k);
  for (const [k, v] of tickets) if (v.at < now - 60_000) tickets.delete(k);
  while (flows.size > 5000) flows.delete(flows.keys().next().value);
}

/** The address to send the browser to. `browser`: a random value kept in a cookie, see takeTicket. */
export function startSaml(provider, base, returnTo, browser) {
  sweep();
  const cfg = provider.config;
  const requestId = `_${crypto.randomBytes(20).toString('hex')}`;
  const state = newToken();
  flows.set(state, { providerId: provider.id, requestId, returnTo, browser: sha256b64url(browser), at: Date.now() });
  const request = `<samlp:AuthnRequest xmlns:samlp="${NS.p}" xmlns:saml="${NS.a}" ID="${requestId}" Version="2.0" IssueInstant="${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}" Destination="${xml(cfg.ssoUrl)}" ProtocolBinding="${POST}" AssertionConsumerServiceURL="${xml(`${base}/acs`)}"><saml:Issuer>${xml(entityIdOf(cfg, base))}</saml:Issuer></samlp:AuthnRequest>`;
  const url = new URL(cfg.ssoUrl);
  url.searchParams.set('SAMLRequest', zlib.deflateRawSync(request).toString('base64'));
  url.searchParams.set('RelayState', state);
  return url.toString();
}

/** Checks a response against the request it answers and returns the person. Throws when anything does not fit. */
export function readResponse(cfg, encoded, { base, requestId, now = Date.now() }) {
  const root = parseXml(Buffer.from(String(encoded ?? ''), 'base64').toString('utf8'));
  const mismatch = (what) => userError(L('The answer of the sign-in service was refused: {reason}', { reason: what }));
  if (root.ns !== NS.p || root.local !== 'Response' || attr(root, 'Version') !== '2.0') throw mismatch('not a SAML 2.0 response');
  const nodes = all(root);
  const ids = nodes.flatMap((e) => e.attrs.filter((a) => a.local.toLowerCase() === 'id').map((a) => a.value));
  if (new Set(ids).size !== ids.length) throw mismatch('repeated identifiers');
  const status = kid(kid(root, NS.p, 'Status'), NS.p, 'StatusCode');
  if (attr(status, 'Value') !== 'urn:oasis:names:tc:SAML:2.0:status:Success') {
    const why = textOf(kid(kid(root, NS.p, 'Status'), NS.p, 'StatusMessage')) || attr(kid(status, NS.p, 'StatusCode'), 'Value').split(':').at(-1) || attr(status, 'Value').split(':').at(-1);
    throw userError(L('The sign-in service did not sign you in: {reason}', { reason: why.slice(0, 200) }));
  }
  if (nodes.some((e) => e.ns === NS.a && e.local === 'EncryptedAssertion')) throw userError(L('The sign-in service encrypts its assertions. Turn the encryption of the assertion off there: the connection is already protected by HTTPS.'));
  const assertions = nodes.filter((e) => e.ns === NS.a && e.local === 'Assertion');
  const a = assertions[0];
  if (assertions.length !== 1 || a.parent !== root) throw mismatch('one assertion expected');
  const certificates = readCertificates(cfg.certificates);
  // The signature covers the response, which holds the assertion, or the assertion itself. Both are checked when present.
  const whole = signedBy(root, certificates);
  if (!signedBy(a, certificates) && !whole) throw mismatch('no signature');

  const acs = `${base}/acs`;
  const issuer = textOf(kid(a, NS.a, 'Issuer'));
  const outer = kid(root, NS.a, 'Issuer');
  if (issuer !== cfg.idpEntityId || (outer && textOf(outer) !== issuer)) throw mismatch('unexpected issuer');
  if (attr(root, 'Destination') && attr(root, 'Destination') !== acs) throw mismatch('sent to another address');
  if (attr(root, 'InResponseTo') && attr(root, 'InResponseTo') !== requestId) throw mismatch('not the answer to this request');
  const date = (el, name) => {
    const v = attr(el, name);
    if (!v) return null;
    const d = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN;
    if (Number.isNaN(d)) throw mismatch('unreadable date');
    return d;
  };
  const current = (el) => {
    const [from, until] = [date(el, 'NotBefore'), date(el, 'NotOnOrAfter')];
    return (from === null || now + SKEW >= from) && (until === null || now - SKEW < until);
  };
  const subject = kid(a, NS.a, 'Subject');
  const confirmed = kids(subject, NS.a, 'SubjectConfirmation').some((c) => {
    const d = kid(c, NS.a, 'SubjectConfirmationData');
    return attr(c, 'Method') === 'urn:oasis:names:tc:SAML:2.0:cm:bearer' && d && attr(d, 'Recipient') === acs && attr(d, 'InResponseTo') === requestId && date(d, 'NotOnOrAfter') !== null && current(d);
  });
  if (!confirmed) throw mismatch('not meant for this sign-in, or too late');
  const conditions = kids(a, NS.a, 'Conditions');
  if (conditions.length !== 1 || !current(conditions[0])) throw mismatch('not valid at this time: compare the clocks of both servers');
  const audiences = kids(conditions[0], NS.a, 'AudienceRestriction');
  if (!audiences.length || !audiences.every((r) => kids(r, NS.a, 'Audience').some((x) => textOf(x) === entityIdOf(cfg, base)))) throw mismatch('issued for another application');

  const values = new Map();
  for (const x of kids(a, NS.a, 'AttributeStatement').flatMap((s) => kids(s, NS.a, 'Attribute'))) {
    const list = kids(x, NS.a, 'AttributeValue').map(textOf).filter(Boolean);
    for (const name of new Set([attr(x, 'Name'), attr(x, 'FriendlyName')])) if (name) values.set(name, [...(values.get(name) ?? []), ...list]);
  }
  const c = cfg.claims ?? {};
  const pick = (k) => (c[k] ? values.get(c[k]) ?? [] : []);
  const nameId = kid(subject, NS.a, 'NameID');
  const name = textOf(nameId);
  const id = c.id ? pick('id')[0] : attr(nameId, 'Format').endsWith(':transient') ? '' : name;
  if (!id) throw userError(L('The sign-in service sends no lasting identifier: use a persistent Name ID, or set the attribute that identifies a person'));
  const email = pick('email')[0] ?? (name.includes('@') ? name : '');
  const username = pick('username')[0] ?? (email || name || id);
  return { externalId: `${issuer}|${id}`, username, email, emailVerified: false, displayName: pick('name')[0] ?? username, groups: pick('groups') };
}

/** The response posted by the browser: gives a ticket, good for one minute and one use. */
export function acceptResponse(provider, form, base) {
  sweep();
  const state = form.get('RelayState') ?? '';
  const flow = flows.get(state);
  if (!flow || flow.providerId !== provider.id) return null;
  flows.delete(state);
  const profile = readResponse(provider.config, form.get('SAMLResponse'), { base, requestId: flow.requestId });
  const ticket = newToken();
  tickets.set(ticket, { providerId: provider.id, profile, returnTo: flow.returnTo, browser: flow.browser, at: Date.now() });
  return ticket;
}

/**
 * Browsers do not send the cookie with a form posted from another site, so the sign-in ends on a page of CYPHER-Risk:
 * only the browser that started it has the cookie.
 */
export function takeTicket(ticket, browser = '') {
  sweep();
  const x = tickets.get(ticket);
  if (!x || x.browser !== sha256b64url(browser)) return null;
  tickets.delete(ticket);
  return x;
}

export function samlTest(cfg) {
  const certs = readCertificates(cfg.certificates).map((pem) => new crypto.X509Certificate(pem));
  const until = certs.map((c) => new Date(c.validTo)).sort((a, b) => a - b).at(-1);
  if (until < new Date()) return { ok: false, message: L('The signing certificate ended on {date}. Paste the current metadata of the provider.', { date: until.toISOString().slice(0, 10) }) };
  return { ok: true, message: L('The settings are complete. Signing certificate valid until {date}. To test a full sign-in, sign out and use the sign-in button.', { date: until.toISOString().slice(0, 10) }) };
}
