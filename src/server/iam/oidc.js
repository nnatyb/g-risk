// OpenID Connect (authorization code flow + PKCE) with ID-token signature validation, using only
// node:crypto and the built-in fetch. Works with Microsoft Entra ID (Microsoft 365), ADFS, Keycloak,
// Okta, Authentik, Google Workspace and any standards-compliant provider.
import crypto from 'node:crypto';
import { newToken, sha256b64url } from './crypto.js';
import { L, N_ } from '../../core/i18n.js';
import { request } from '../outbound.js';

// An error whose message is shown to people: `m` is English text or L(key, params), kept in e.msg for translation.
const userError = (m) => Object.assign(new Error(String(m)), { msg: m });

export const OIDC_PRESETS = {
  entra: {
    label: 'Microsoft Entra ID (Microsoft 365)',
    issuer: 'https://login.microsoftonline.com/<tenant-id>/v2.0',
    scopes: 'openid profile email',
    claims: { username: 'preferred_username', email: 'email', name: 'name', groups: 'groups' },
    note: N_('Register an app in Entra ID → App registrations. Redirect URI: the callback URL shown below (type "Web"). Add a "groups" claim under Token configuration to map security groups (their Object IDs). Sign-in goes through login.microsoftonline.com, so users and this server need to reach it.'),
  },
  adfs: {
    label: N_('Active Directory Federation Services (on-premises)'),
    issuer: 'https://adfs.corp.example.com/adfs',
    scopes: 'openid profile email allatclaims',
    claims: { username: 'upn', email: 'email', name: 'unique_name', groups: 'group' },
    note: N_('Create an Application Group (server application) in ADFS 2016 or later. Fully on-premises: no internet needed.'),
  },
  keycloak: {
    label: 'Keycloak',
    issuer: 'https://keycloak.corp.example.com/realms/<realm>',
    scopes: 'openid profile email',
    claims: { username: 'preferred_username', email: 'email', name: 'name', groups: 'groups' },
    note: N_('Create a confidential client. Add a "Group Membership" mapper to emit a "groups" claim. Can run fully on-premises.'),
  },
  okta: {
    label: 'Okta',
    issuer: 'https://<your-org>.okta.com/oauth2/default',
    scopes: 'openid profile email groups',
    claims: { username: 'preferred_username', email: 'email', name: 'name', groups: 'groups' },
    note: N_('Create an OIDC Web Application. Add a groups claim to the authorization server.'),
  },
  google: {
    label: 'Google Workspace',
    issuer: 'https://accounts.google.com',
    scopes: 'openid profile email',
    claims: { username: 'email', email: 'email', name: 'name', groups: '' },
    note: N_('Create an OAuth client (Web application) in Google Cloud Console. Google does not send group membership.'),
  },
  generic: {
    label: N_('Other OpenID Connect provider'),
    issuer: 'https://idp.example.com',
    scopes: 'openid profile email',
    claims: { username: 'preferred_username', email: 'email', name: 'name', groups: 'groups' },
    note: '',
  },
};

const discoveryCache = new Map();
const jwksCache = new Map();

// `cert`: the certificate an administrator approved for this service alone, when computers do not trust it by themselves.
async function getJson(url, init, cert = null) {
  if (cert) return (await request(url, { ...init, body: init?.body ? String(init.body) : null, cert, timeout: 15000 })).json;
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (!res.ok) throw userError(L('{host} answered HTTP {status}: {text}', { host: new URL(url).host, status: res.status, text: text.slice(0, 300) }));
  return JSON.parse(text);
}

export async function discover(issuer, cert = null) {
  const key = issuer.replace(/\/+$/, '');
  const hit = discoveryCache.get(key);
  if (hit && hit.at > Date.now() - 3600_000) return hit.doc;
  const doc = await getJson(`${key}/.well-known/openid-configuration`, undefined, cert);
  if (doc.issuer?.replace(/\/+$/, '') !== key) throw userError(L('Issuer mismatch: the provider calls itself "{issuer}"', { issuer: doc.issuer }));
  discoveryCache.set(key, { doc, at: Date.now() });
  return doc;
}

async function getKey(jwksUri, kid, force = false, cert = null) {
  let entry = jwksCache.get(jwksUri);
  if (!entry || force || entry.at < Date.now() - 3600_000) {
    entry = { keys: (await getJson(jwksUri, undefined, cert)).keys ?? [], at: Date.now() };
    jwksCache.set(jwksUri, entry);
  }
  return entry.keys.find((k) => k.kid === kid) ?? (kid ? null : entry.keys[0]);
}

const ALGS = {
  RS256: { hash: 'sha256' },
  RS384: { hash: 'sha384' },
  RS512: { hash: 'sha512' },
  PS256: { hash: 'sha256', pss: true },
  PS384: { hash: 'sha384', pss: true },
  ES256: { hash: 'sha256', ec: true },
  ES384: { hash: 'sha384', ec: true },
};

export async function verifyIdToken(idToken, { jwksUri, issuer, clientId, nonce, skewSec = 120, cert = null }) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw userError(L('Malformed ID token'));
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  const alg = ALGS[header.alg];
  if (!alg) throw userError(L('Unsupported token algorithm {alg}', { alg: header.alg }));
  let jwk = await getKey(jwksUri, header.kid, false, cert);
  if (!jwk) jwk = await getKey(jwksUri, header.kid, true, cert); // keys may have rotated
  if (!jwk) throw userError(L('Signing key not found at the provider'));
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const opts = { key };
  if (alg.pss) Object.assign(opts, { padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST });
  if (alg.ec) opts.dsaEncoding = 'ieee-p1363';
  const ok = crypto.verify(alg.hash, Buffer.from(`${parts[0]}.${parts[1]}`), opts, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw userError(L('ID token signature is invalid'));
  const now = Math.floor(Date.now() / 1000);
  if (claims.iss?.replace(/\/+$/, '') !== issuer.replace(/\/+$/, '')) throw userError(L('ID token issuer does not match'));
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw userError(L('ID token was not issued for this application'));
  if (!(claims.exp > now - skewSec)) throw userError(L('ID token has expired'));
  if (claims.nbf && claims.nbf > now + skewSec) throw userError(L('ID token is not valid yet'));
  if (nonce && claims.nonce !== nonce) throw userError(L('ID token nonce does not match'));
  return claims;
}

// Login attempts in flight: state -> { providerId, nonce, verifier, returnTo, at }
const flows = new Map();
function sweep() {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [k, v] of flows) if (v.at < cutoff) flows.delete(k);
}

/** `browser` is a random value kept in a cookie: only the browser that starts a sign-in can finish it. */
export async function startLogin(provider, redirectUri, returnTo = '/', browser = '') {
  sweep();
  const cfg = provider.config;
  const meta = await discover(cfg.issuer, cfg.cert);
  const state = newToken();
  const nonce = newToken();
  const verifier = newToken();
  flows.set(state, { providerId: provider.id, nonce, verifier, returnTo, browser: sha256b64url(browser), at: Date.now() });
  if (flows.size > 5000) flows.delete(flows.keys().next().value);
  const url = new URL(meta.authorization_endpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    scope: cfg.scopes || 'openid profile email',
    state,
    nonce,
    code_challenge: sha256b64url(verifier),
    code_challenge_method: 'S256',
    ...(cfg.prompt ? { prompt: cfg.prompt } : {}),
    ...(cfg.domainHint ? { domain_hint: cfg.domainHint } : {}),
  }).toString();
  return url.toString();
}

export function takeFlow(state, browser = '') {
  sweep();
  const f = flows.get(state);
  if (!f || f.browser !== sha256b64url(browser)) return null;
  flows.delete(state);
  return f;
}

export async function finishLogin(provider, flow, code, redirectUri) {
  const cfg = provider.config;
  const meta = await discover(cfg.issuer, cfg.cert);
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: flow.verifier, client_id: cfg.clientId });
  const headers = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
  if (cfg.tokenAuthMethod === 'client_secret_basic') {
    headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret ?? '')}`).toString('base64')}`;
  } else if (cfg.clientSecret) {
    form.set('client_secret', cfg.clientSecret);
  }
  const tokens = await getJson(meta.token_endpoint, { method: 'POST', headers, body: form }, cfg.cert);
  if (!tokens.id_token) throw userError(L('The provider did not return an ID token'));
  const claims = await verifyIdToken(tokens.id_token, { jwksUri: meta.jwks_uri, issuer: meta.issuer, clientId: cfg.clientId, nonce: flow.nonce, cert: cfg.cert });
  const c = { username: 'preferred_username', email: 'email', name: 'name', groups: 'groups', ...(cfg.claims ?? {}) };
  const pick = (k) => (c[k] ? claims[c[k]] : undefined);
  let groups = pick('groups') ?? [];
  if (!Array.isArray(groups)) groups = [groups];
  if (Array.isArray(claims.roles)) groups = [...groups, ...claims.roles.map((r) => `role:${r}`)];
  const username = String(pick('username') ?? claims.email ?? claims.sub);
  return {
    externalId: `${claims.iss}|${claims.oid ?? claims.sub}`,
    username,
    email: String(pick('email') ?? (username.includes('@') ? username : '')),
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    displayName: String(pick('name') ?? username),
    groups: groups.map(String),
    groupsOverage: Boolean(claims._claim_names?.groups),
  };
}

export async function oidcTest(cfg) {
  const meta = await discover(cfg.issuer, cfg.cert);
  return { ok: true, message: L('Discovered {issuer}. Sign-in endpoint: {host}', { issuer: meta.issuer, host: new URL(meta.authorization_endpoint).host }) };
}
