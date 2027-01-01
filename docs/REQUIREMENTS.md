# What CYPHER-Risk needs, and every connection it makes

This page is for the people who approve software: IT, security, privacy and procurement.

## Software

| Component | Version | Why |
|---|---|---|
| Node.js | 26.15.1 LTS in the [installers](INSTALL.md), unchanged from nodejs.org. By hand: 22.13 or newer | Runs CYPHER-Risk. Its built-in SQLite module stores the data, so there is no separate database to install. |
| Third-party packages | **None** | CYPHER-Risk uses only modules built into Node.js. There is no `node_modules` folder, so you have no dependency supply chain to audit. |
| Web browser | Current Edge, Chrome, Firefox, Safari | The interface. It loads no fonts, scripts or images from the internet. |

## Hardware

| Use | CPU | Memory | Disk |
|---|---|---|---|
| One person | Any | 256 MB | 100 MB + data |
| Shared, up to ~200 people | 2 cores | 1 GB | 1 GB + data |

FAIR simulations run 5,000 iterations per assessment and take milliseconds.

## Files CYPHER-Risk writes

Only inside its data folder (`./data` by default, set with `CYPHER_RISK_DATA`):

- `cypher-risk.db`, plus `-wal` and `-shm` companion files: the database.
- `backups/`: the daily copies of the database.
- `events/`: the event log as a file, only if an administrator chose *File on this server*.

Back up the whole folder while CYPHER-Risk is stopped, or use *Administration → System & requirements → Download backup* while it runs.

## Network: inbound

| Port | Default | Who connects |
|---|---|---|
| TCP 4380 (`CYPHER_RISK_PORT`) | Listens on 127.0.0.1 only | Browsers. Set `CYPHER_RISK_HOST=0.0.0.0` to let other computers connect. |

## Network: outbound

**By default CYPHER-Risk makes no outbound connections at all.** It has no telemetry, update checks, license checks or CDNs.

Connections are made only when an administrator enables one of these features:

| Feature | Destination | When | What is sent |
|---|---|---|---|
| AI assistant | The one or two endpoints the administrator configures (e.g. `http://localhost:11434/v1` for Ollama, `https://api.anthropic.com`) | Only when someone clicks an AI action, asks the assistant or starts an agent | See "AI" below. |
| LDAP / Active Directory sign-in | The directory URL configured (e.g. `ldaps://dc01.corp.local:636`) | At each directory sign-in, and on *Test* | Service-account bind, user search, then a bind with the user's password to verify it. |
| OpenID Connect sign-in | The issuer configured (e.g. `https://adfs.corp.local/adfs`, `https://login.microsoftonline.com/<tenant>/v2.0`) | At each SSO sign-in | Discovery document and signing keys (cached 1 hour), then the authorization code exchange. The user's browser is redirected to the provider to sign in. |
| Asset platform (CMDB, ITSM) | The platform configured (e.g. `https://glpi.corp.local`); for Jira Assets, also `https://api.atlassian.com` | On the schedule chosen, and on *Synchronize now* or *Test* | The account or token, and requests that read. Nothing is written to the platform; some open a session or a search with a POST request. |
| Log server (SIEM) | The address configured (e.g. `siem.corp.local:6514`) | When an event is recorded, and on *Send a test event* | The events: names, network addresses, titles of risks and assets, values that changed. No passwords or keys. |
| GRC Hub | The address configured (e.g. `https://hub.example.com`) | When someone chooses *Send to GRC Hub*, once a day to check the connection, and on *Test* | The version sent of the registers an administrator ticked: titles, levels, statuses, decisions and dates of the risks, and their owners' names and email addresses. See [GRC Hub](grc-hub.md). |

The *System & requirements* page in CYPHER-Risk lists the outbound connections of your current configuration.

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
- **Directory:** people find only those who share a register or a group with them, and only the custom methodologies they may use. Sharing with someone else takes an exact address or name, and repeated misses are slowed down. Administrators can open the directory to everyone.
- **Access tokens:** 256 bits of randomness, shown once; only a SHA-256 hash is stored, and they are not in backup files. They expire within a year, reach only the operations in [api.md](api.md), and stop with the account.
- **Acceptance of high risks:** whoever asks cannot approve, unless nobody else can; the record then says so.
- **Event log:** sign-ins, failures, changes, shares, exports, reports and AI calls are recorded with who, what, when, from where, and the values before and after. Events are chained by fingerprints, so a change in the database shows. See [integrations.md](integrations.md#2-the-event-log) for what this proves and what it does not.
- **Secrets:** the AI key and the secrets of the directory, SSO, mail server, asset platforms, log servers and the GRC Hub are stored in the database. They are never sent back to the browser, and are masked in previews and logs.

## AI: what is sent

Only when someone clicks an AI action, asks the assistant or starts an agent, and only the data that needs:

| Action | Data sent |
|---|---|
| Suggest risks | Register name, description and scope; methodology fields and options; titles of existing risks; optional focus text. |
| Improve a risk | Register name and description; methodology fields and treatment options; the risk's title and field values. |
| Executive summary | Register name and scope; methodology name; counts per level; the top 8 risks' reference, title, level and treatment option. |
| The assistant and its agents, on a register | The question; the register's name, description, scope and figures; its methodology; the titles, levels, decisions and dates of its risks; the person's own due items in it. The assistant can then read any risk of that register in full. |
| The same, on a risk | The question; the risk's fields, ratings, treatment and actions; the register's name and scope. The assistant can then read the other risks of that register. |
| The same, on a supplier | The question; the supplier's name, tier, contracts, findings, incidents and subcontractors, and the titles of the linked risks and assets. |
| Interview agent | The same as on a register, and your answers. |
| Vulnerability triage, or a question about vulnerabilities | The same as on a register or a risk, and for each asset concerned: its reference, name, value, product and version; the vulnerabilities found on it, the risks linked to it and the decisions taken. |
| Incident learner | The same as on a register or a supplier, and what you write about the incident. |
| The same, on any other page | The question and, if the answer needs it, the list of what is due for the person asking. |
| Test connection | A fixed sentence. |

CYPHER-Risk never sends user names, comments or passwords, unless someone wrote a name in a text. It sends data from other registers and suppliers only if an administrator chooses *Every register and supplier the person can open*, and then only what the person asking may open. Administrators can preview the exact request (with the key masked) before enabling the assistant, and everyone can with *See what is sent*. The log keeps every request.

Agents cannot change anything. They prepare proposals; a person ticks what to keep, and it is saved with that person's rights. Administrators can turn off each agent. See [the assistant](assistant.md). Choose a local model to keep everything on your network.

## Data protection

CYPHER-Risk stores names, usernames and email addresses of its users, and whatever people write in risks and comments. All of it stays in the data folder on your server. Deleting a user removes their account; their past comments remain, attributed to "former user".
