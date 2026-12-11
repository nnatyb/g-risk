# What G-Risk needs, and every connection it makes

This page is for the people who approve software: IT, security, privacy and procurement.

## Software

| Component | Version | Why |
|---|---|---|
| Node.js | 22.13 or newer (LTS recommended) | Runs G-Risk. Its built-in SQLite module stores the data, so there is no separate database to install. |
| Third-party packages | **None** | G-Risk uses only modules built into Node.js. There is no `node_modules` folder, so you have no dependency supply chain to audit. |
| Web browser | Current Edge, Chrome, Firefox, Safari | The interface. It loads no fonts, scripts or images from the internet. |

## Hardware

| Use | CPU | Memory | Disk |
|---|---|---|---|
| One person | Any | 256 MB | 100 MB + data |
| Shared, up to ~200 people | 2 cores | 1 GB | 1 GB + data |

FAIR simulations run 5,000 iterations per assessment and take milliseconds.

## Files G-Risk writes

Only inside its data folder (`./data` by default, set with `GRISK_DATA`):

- `g-risk.db`, plus `-wal` and `-shm` companion files: the database.

Back up the whole folder while G-Risk is stopped, or use *Administration → System & requirements → Download backup* while it runs.

## Network: inbound

| Port | Default | Who connects |
|---|---|---|
| TCP 4380 (`GRISK_PORT`) | Listens on 127.0.0.1 only | Browsers. Set `GRISK_HOST=0.0.0.0` to let other computers connect. |

## Network: outbound

**By default G-Risk makes no outbound connections at all.** It has no telemetry, update checks, license checks or CDNs.

Connections are made only when an administrator enables one of these features:

| Feature | Destination | When | What is sent |
|---|---|---|---|
| AI assistant | The endpoint the administrator configures (e.g. `http://localhost:11434/v1` for Ollama, `https://api.anthropic.com`) | Only when someone clicks an AI action | See "AI" below. |
| LDAP / Active Directory sign-in | The directory URL configured (e.g. `ldaps://dc01.corp.local:636`) | At each directory sign-in, and on *Test* | Service-account bind, user search, then a bind with the user's password to verify it. |
| OpenID Connect sign-in | The issuer configured (e.g. `https://adfs.corp.local/adfs`, `https://login.microsoftonline.com/<tenant>/v2.0`) | At each SSO sign-in | Discovery document and signing keys (cached 1 hour), then the authorization code exchange. The user's browser is redirected to the provider to sign in. |

The *System & requirements* page in G-Risk lists the outbound connections of your current configuration.

## Security design

- **Passwords:** hashed with scrypt (N=32768, r=8, p=1, random salt). The policy requires 12+ characters with three character classes, or a 20+ character passphrase.
- **Two-factor authentication:** TOTP (RFC 6238), compatible with Microsoft Authenticator, Google Authenticator, FreeOTP and password managers. Can be required for every local account.
- **Sessions:**
  - The session ID is 256 bits of randomness held in an HttpOnly, SameSite=Lax cookie, marked Secure under HTTPS.
  - Only a SHA-256 hash of it is stored.
  - Sessions end after inactivity and after an absolute lifetime. Both are configurable.
- **Brute-force protection:** temporary lockout of a username from a source address after repeated failures (thresholds configurable).
- **Web protections:**
  - Write requests must carry a custom header, which blocks cross-site request forgery.
  - Unexpected `Host` headers are refused, which blocks DNS rebinding.
  - A strict Content-Security-Policy is applied, and every value shown in the interface is escaped.
  - Spreadsheet exports neutralize formula injection.
- **LDAP:**
  - Connections can use LDAPS or StartTLS, with certificate verification and an optional internal CA.
  - User input in search filters is escaped (RFC 4515).
  - Empty passwords are rejected, so an anonymous bind can never count as a successful sign-in.
- **OpenID Connect:**
  - Uses the authorization code flow with PKCE (S256), plus state and nonce.
  - ID token signatures (RS/PS/ES 256–512) are verified against the provider's published keys.
  - Issuer, audience, expiry and nonce are checked.
- **Authorization:** checked on the server for every request. People only see the registers shared with them, directly or through a group.
- **Audit:** sign-ins, failures, changes, shares, exports, reports and AI calls are recorded with who, what and when.
- **Secrets:** the AI key and directory and SSO secrets are stored in the database. They are never sent back to the browser, and are masked in previews and logs.

## AI: what is sent

Only when someone clicks an AI action, and only the data that action needs:

| Action | Data sent |
|---|---|
| Suggest risks | Register name, description and scope; methodology fields and options; titles of existing risks; optional focus text. |
| Improve a risk | Register name and description; methodology fields and treatment options; the risk's title and field values. |
| Executive summary | Register name and scope; methodology name; counts per level; the top 8 risks' reference, title, level and treatment option. |
| Test connection | A fixed sentence. |

G-Risk never sends user names, comments, passwords or data from other registers. Administrators can preview the exact request (with the key masked) before enabling the assistant. Choose a local model to keep everything on your network.

## Data protection

G-Risk stores names, usernames and email addresses of its users, and whatever people write in risks and comments. All of it stays in the data folder on your server. Deleting a user removes their account; their past comments remain, attributed to "former user".
