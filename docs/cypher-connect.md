# CYPHER Connect: how CYPHER-Risk and a GRC Hub talk

This page is for developers. To use the connection, see [GRC Hub](grc-hub.md).

CYPHER Connect, version 1, is the open format CYPHER-Risk ("Risk" below) uses to send registers to CYPHER GRC-Hub ("the Hub") and to show its visuals and reports there. They are separate programs that share no code: any program may implement the other side.

- Risks are edited only in Risk. Only what someone sends leaves it. Drafts are never sent.
- Risk's server calls the Hub's server, never the reverse. People's browsers reach both.
- One connection joins one organization of the Hub to one installation of Risk.

## 1. Connecting

1. In the Hub, an organisation's administrator enters Risk's address and chooses **Create connection key**. The Hub shows the key once:

    `cypher-connect-1.<connection id>.<secret>`

    The id uses letters, digits and `-`. The secret is 32 random bytes or more, in base64url. The Hub must be able to read the secret again, so store it encrypted, not hashed.

2. In Risk, an administrator pastes the key and the Hub's address, then chooses the registers that may be sent.

3. Risk sends `connection.test` (section 3). The answer tells Risk what the Hub wants and how to sign people in.

Two keys are derived from the secret. The secret's base64url text is used as it is, as UTF-8 bytes:

```
deliveryKey = HMAC-SHA256(secret, "cypher-connect/v1/delivery")
viewKey     = HMAC-SHA256(secret, "cypher-connect/v1/view")
```

**Addresses.** The Hub keeps the address its administrator typed for Risk. `source.baseUrl`, `redirectUri` and `startUrl` must have that origin, otherwise it answers 400 `invalid`. Both apps require HTTPS, except for `localhost` and `127.0.0.1`. Even there, use HTTPS to try the visuals (section 4).

**Trusting the Hub's certificate.** Every call from Risk to the Hub needs it: deliveries as well as sign-in. If the Hub uses a self-signed certificate, Risk shows its SHA-256 fingerprint to the administrator, who compares it with the Hub's and accepts that one certificate. When the Hub renews it, deliveries wait until the administrator accepts the new one. Show the fingerprint on the Hub's connection page.

**Replacing a key.** Each key has its own connection id. The Hub accepts both keys until the first delivery signed with the new one, then answers 410 to the old one. It signs viewing passes with the key of the last delivery it accepted, and `cid` says which. Risk accepts passes from the old key until 10 minutes after the new one is accepted.

**Binding.** A key belongs to the first `installationId` that uses it. Another installation gets 403 `other_installation`, and needs a new key.

**Reconnecting.** Registers and risks are matched on the organisation and their own ids, so links in the Hub survive. The Hub forgets the last `sequence` of each register when a new key is first used, and takes whatever number comes next. Risk's own numbers keep rising.

**Disconnecting.** The Hub answers 410 from then on, and Risk stops sending.

## 2. Signing a delivery

`POST <hub>/api/connect/risk/v1/deliveries`, over HTTPS, `Content-Type: application/json`, 20 MB at most.

| Header | Content |
| --- | --- |
| `X-Cypher-Connection` | Connection id |
| `X-Cypher-Timestamp` | Unix time in seconds |
| `X-Cypher-Delivery` | UUID of this delivery, the same on every retry |
| `X-Cypher-Signature` | `v1=` + hex HMAC-SHA256 with `deliveryKey` |

The signed text is five lines joined by `\n`, with no line break at the end:

```
POST
/api/connect/risk/v1/deliveries
<timestamp>
<delivery UUID>
<hex SHA-256 of the raw body>
```

If the Hub is served under a path, the second line is the full path, as the Hub receives it.

The Hub must:

- verify the raw bytes before parsing them, and compare signatures in constant time;
- refuse a timestamp more than 5 minutes away from its own clock;
- take the organisation from the connection, never from the body;
- accept it without a browser session, because the signature replaces it.

## 3. Messages

Every body has `format: "cypher-connect/1"` and a `type`. Ignore fields you do not know. Answer 400 `unsupported_format` to another format.

### `connection.test`

Sent when connecting, once a day, and from the **Test** button.

```json
{
  "format": "cypher-connect/1",
  "type": "connection.test",
  "source": {
    "app": "CYPHER-Risk", "version": "0.3.0",
    "installationId": "5f1c…", "baseUrl": "https://risk.example.com",
    "signIn": {
      "redirectUri": "https://risk.example.com/api/auth/oidc/grc-hub/callback",
      "startUrl": "https://risk.example.com/api/auth/oidc/grc-hub/start"
    },
    "visuals": ["heatmap", "levels", "common", "trend", "categories", "top", "actions", "reviews", "owners", "controls", "indicators", "exposure", "compliance", "suppliers"],
    "reports": ["register", "applicability"]
  }
}
```

Answer, 200:

```json
{
  "format": "cypher-connect/1",
  "hub": { "version": "0.3.0", "origin": "https://hub.example.com" },
  "organisation": { "id": "…", "name": "Example SA" },
  "wants": { "riskList": true, "actions": false },
  "signIn": { "issuer": "https://hub.example.com/connect", "clientId": "cypher-risk-org-7f3a" }
}
```

- `hub.origin` is the address of the Hub that its administrator confirmed. Risk allows only this site to frame its visuals, so people must open the Hub at this address.
- `signIn.clientId` belongs to the organisation and stays the same when a key is replaced.
- `wants.riskList`: `false` makes Risk send `risks: []`.
- `source.visuals` and `source.reports` list what this version of Risk can show. Offer only those.
- `wants.actions`: whether the Hub also wants the treatment actions. When an answer to `connection.test` changes `wants`, Risk sends the last version of every register again.
- `signIn` may be `null` while the Hub's sign-in service does not exist. People then sign in to Risk with their Risk account, or with the service both apps trust (section 5).
- `source.signIn.startUrl` is the address to open from the Hub's menu. It is `null` until an administrator has set up a sign-in service in Risk: then open `baseUrl` + `link`. Risk sends `connection.test` again when it changes.

### `register.version`

Sent by **Send to GRC Hub**. It always holds the whole register, so it replaces what the Hub had for that register.

```json
{
  "format": "cypher-connect/1",
  "type": "register.version",
  "source": { "app": "CYPHER-Risk", "version": "0.3.0", "installationId": "5f1c…", "baseUrl": "https://risk.example.com" },
  "sequence": 12,
  "register": {
    "id": "b1c2…", "name": "Information security 2027",
    "method": { "id": "iso-27005", "name": "ISO/IEC 27005" },
    "levels": [
      { "id": "low", "label": "Low", "color": "#4c8c5c", "rank": 1, "common": 1, "aboveAppetite": false },
      { "id": "high", "label": "High", "color": "#b42318", "rank": 3, "common": 5, "aboveAppetite": true }
    ],
    "link": "/#/registers/b1c2…"
  },
  "version": { "id": "9d0e…", "name": "Committee of January", "createdAt": "2027-01-15T09:30:00.000Z", "createdBy": "A. Person" },
  "summary": { "open": 18, "closed": 4, "aboveAppetite": 5, "notAssessed": 1 },
  "risks": [
    {
      "id": "77aa…", "ref": "R-001", "title": "Ransomware on file servers",
      "status": "in_treatment", "level": "high", "initialLevel": "high",
      "owner": { "name": "A. Person", "email": "a.person@example.com" },
      "reviewDate": "2027-06-30",
      "treatment": "reduce",
      "acceptance": null,
      "link": "/#/registers/b1c2…/risks/77aa…",
      "actions": [
        {
          "id": "…", "title": "Test restores", "description": "Once a quarter, on a spare server",
          "status": "in_progress", "owner": null, "due": "2027-03-01", "doneAt": null,
          "controls": [ { "framework": "iso-27001", "ref": "A.8.13" }, { "framework": "pci-dss", "ref": "12.10" } ]
        }
      ]
    }
  ]
}
```

- `sequence` rises by one with each delivery of a register.
- `status`: `open`, `in_treatment`, `monitoring`, `accepted`, `closed`. Action `status`: `planned`, `in_progress`, `done`, `cancelled`.
- `level` is the current level, `initialLevel` the level before treatment. Both are ids from `levels`, or `null` when not assessed.
- `common` places the level on Risk's common scale, 1 to 5. Use it to compare registers that use different methods.
- `treatment`: what was decided, whatever the method calls it: `reduce`, `accept`, `transfer`, `avoid` or `pursue`, or `null` when nothing is decided.
- `acceptance`: `null`, or `{ "until": "2027-12-31", "approvedBy": "A. Person" }` when the risk is above the appetite and someone approved it.
- `reviewDate`, `owner`, `due` and `doneAt` can be `null`. `actions` is absent unless asked for. An action's `id` is unique within its risk only.
- `controls` lists the ISO/IEC 27001:2022 Annex A controls and PCI DSS requirements that the action helps to meet. It can be empty.
- Risk keeps no start date and no percentage for an action. For planning, start today (or on `due` when that is earlier) and count 0, 50 or 100 % from the status.
- `link` is added to `baseUrl`. Never accept a full address here.
- Titles and names are plain text written by people. Escape them.

### `register.withdrawn`

An administrator stopped sharing the register: `{ "format", "type", "source", "sequence", "register": { "id" } }`. The Hub marks its risks closed and stops showing its visuals.

### Applying a delivery

In one database transaction:

1. If this delivery UUID was already applied, answer 200 `duplicate`.
2. If `sequence` is not above the last one applied for this register, answer 200 `stale` and change nothing.
3. Insert or update risks by (organisation, `risk.id`). Never match on `ref`: it is only unique within a register.
4. Mark risks that are no longer in the delivery as closed. Do not delete them, because findings or incidents may refer to them.

Answer: `{ "status": "applied", "sequence": 12, "added": 2, "updated": 16, "closed": 1 }`. `status` is `applied`, `duplicate` or `stale`. `sequence` is always the last one applied for this register. After a `stale` answer, Risk sends its version again with a higher number. This happens after Risk was restored from a backup.

### Errors

Body: `{ "code": "…", "message": "…" }`. Risk shows the message to the administrator.

| Status | Code | What Risk does |
| --- | --- | --- |
| 400 | `invalid`, `unsupported_format` | Stops this delivery and warns |
| 401 | `bad_signature`, `clock` | Pauses the connection and warns |
| 403 | `licence.readOnly` | Keeps the delivery and tries again every hour |
| 403 | `other_installation`, or another code | Pauses the connection and warns |
| 410 | `disconnected` | Turns the connection off |
| 413 | `too_large` | Stops this delivery and warns |
| 429, 5xx, no answer | | Tries again after 1, 5, 15 and 60 minutes, then every hour |

`licence.readOnly` means the Hub's own licence has ended. Viewing keeps working and nothing is lost.

Deliveries wait in Risk's database, survive a restart and go out in order, one at a time per register.

## 4. Visuals and reports

The Hub puts a frame on its page:

```html
<iframe title="Risk heat map" loading="lazy" referrerpolicy="no-referrer"
  sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
  src="https://risk.example.com/embed/v1/heatmap?register=b1c2…&lang=fr&theme=dark#pass=…"></iframe>
```

- `allow-popups-to-escape-sandbox` lets the tab opened by a click work normally. Without it, Risk's forms and downloads are blocked there.
- `register` is optional. Without it, the visual covers every register sent over this connection. `heatmap` needs it, because the grid depends on the register's method.
- `lang`: `en` or `fr`. `theme`: `light` or `dark`.
- With `theme=dark`, also set `style="color-scheme: dark"` on the frame (and `light` with `theme=light`). Otherwise browsers paint an opaque background behind it, which does not match the Hub's cards.
- The visual shows the last version the Hub applied, never the current draft. It is read-only. A click opens Risk in a new tab.
- The pass comes after `#`, so it does not reach server logs.

**Visuals in version 1**

| Name | Shows |
| --- | --- |
| `heatmap` | Likelihood by impact, one register |
| `levels` | Risks by level |
| `common` | Every register on one five-level scale |
| `trend` | Open risks and risks above appetite over time |
| `categories` | Risks by category |
| `top` | Highest risks |
| `actions` | Progress of treatment actions |
| `reviews` | Overdue and coming reviews |
| `owners` | Open risks by owner |
| `controls` | Controls that treat several risks |
| `indicators` | Key risk indicators |
| `exposure` | Expected yearly loss, for registers rated in money |
| `compliance` | How much of each framework is in place |
| `suppliers` | Suppliers to look at |

Risk's personal and administrator widgets, such as "My work" and security events, are not offered.

**Reports** use the same frame, pass and messages, one register at a time:

```html
<iframe title="Risk report" referrerpolicy="no-referrer"
  sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads"
  src="https://risk.example.com/embed/v1/report/register?register=b1c2…&lang=en#pass=…"></iframe>
```

| Name | Shows | Download |
| --- | --- | --- |
| `register` | The full risk report: risks, levels, treatment and acceptance | Word, Excel |
| `applicability` | The Statement of Applicability, when the register follows a framework | Excel |

Reports are made from the last version the Hub applied, and print its name and date. The download buttons are inside the frame, so the Hub stores no report files.

**Viewing pass.** The Hub's server makes one for each page load, after checking that the person may see risks:

```
payload = base64url(JSON)
pass    = payload + "." + base64url(HMAC-SHA256(viewKey, payload))
```

JSON fields: `v` (1), `cid` (connection id), `sub` (Hub user id), `reg` (`"all"` or a list of register ids), `iat` and `exp` (Unix seconds). `exp` is at most 5 minutes after `iat`. Risk refuses an expired pass, a wrong signature, or a register not shared over that connection. When `reg` is a list and the address has no `register`, the visual covers only the registers in the list. To refresh a visual, load the frame again with a new pass.

**Messages from the frame**, sent to `window.parent` with `postMessage`, for `hub.origin` only. Check `event.origin` and `event.source`:

- `{ "type": "cypher-connect:height", "height": 320 }`: set the frame's height. The page may keep the frame hidden until this message. A long report can measure tens of thousands of pixels.
- `{ "type": "cypher-connect:error", "code": "pass_expired" | "pass_invalid" | "not_shared" | "nothing_sent" }`. After `pass_expired`, load the frame again with a new pass. Do not do that for the others.

If no message arrives within 10 seconds, show "CYPHER-Risk cannot be reached" in place of the frame.

**Conditions**

- The `Content-Security-Policy` of the Hub must allow the address of Risk in `frame-src`.
- Risk must be on HTTPS, with a certificate the browser trusts.
- People on other computers need Risk in shared mode. By default it answers only on its own computer.

## 5. Sign-in from the Hub

Two ways, and an administrator chooses in Risk:

- **A service both apps trust**, such as Microsoft Entra ID. Recommended where the company has one: each app is set up with it, the Hub issues nothing, and `signIn` in the Hub's answer is `null`. Risk's `startUrl` then leads to that service, and the person is usually signed in already.
- **The Hub itself**, for companies without such a service. The rest of this section is about this one.

Risk already accepts an OpenID Connect service, using the authorization code flow with PKCE (S256). The Hub becomes one, for Risk only.

The Hub needs the discovery document, and authorize, token and key-set endpoints:

- `<issuer>/.well-known/openid-configuration` must repeat the same `issuer`.
- The client is public: no client secret, PKCE required, and the exact `redirectUri` from `connection.test`.
- Codes work once and last 60 seconds at most.
- ID tokens are signed with RS256 or ES256, last 5 minutes and include the `nonce`.

| Claim | Content |
| --- | --- |
| `sub` | Hub user id. Never reuse one |
| `preferred_username`, `name`, `email` | The person |
| `email_verified` | `true` only if the Hub or its directory checked the address |
| `groups` | One of `cypher-risk:manager`, `cypher-risk:member`, `cypher-risk:auditor` |

- `manager` creates registers and works in those shared with them. `member` works in registers shared with them. `auditor` reads every register, drafts included.
- The Hub never grants Risk's administrator role.
- Refuse people who do not belong to the connection's organisation.

Menu entry: `<startUrl>?returnTo=%2F`. For one risk: `<startUrl>?returnTo=` + the URL-encoded `link`. Open it in a new tab with `rel="noopener"`. When `startUrl` is `null`, open `baseUrl` + `link`.

## 6. Test values

Signature example. The secret is for tests only.

```
secret       c2VjcmV0LWZvci10ZXN0LW9ubHktMzItYnl0ZXMhISE
deliveryKey  8d2f681a36235dc4dd0c4d7dd08f6740e5477d370207098611850c3c9e493f6b
viewKey      9e2a9ff5b8364c0a07540168a366d3eea8d23ff006a2761a5cf75f52b1906718

path         /api/connect/risk/v1/deliveries
timestamp    1798800000
delivery     3f0e8a52-5d0c-4a59-9a3b-0c5d3f7e9a11
body         {"format":"cypher-connect/1","type":"connection.test"}
body SHA-256 5b67bc27fc310d064e0cb2d967bc3c23794a52d147791006cef94a2833a87428
signature    v1=5fc972f731cedafacec33e15b3c1c97af22f7210fc5bc4b83675a701fd536ea4

pass JSON    {"v":1,"cid":"org-7f3a","sub":"user-42","reg":"all","iat":1798800000,"exp":1798800300}
pass         eyJ2IjoxLCJjaWQiOiJvcmctN2YzYSIsInN1YiI6InVzZXItNDIiLCJyZWciOiJhbGwiLCJpYXQiOjE3OTg4MDAwMDAsImV4cCI6MTc5ODgwMDMwMH0.-5JZwwFaVF1XsLfgOoxwSnTk2FJbD5TUZDZ4L5ueclk
```

The tests in `test/hub.test.js` check these values, and `test/helpers/hub.js` is a small stand-in Hub.
