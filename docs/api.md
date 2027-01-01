# Programming interface (API)

Scripts, spreadsheets, dashboards and other tools can read and write your registers with an access token. CYPHER-Risk shows this same page under *How it works* on your account page, with the address of your server.

## 1. Create a token

1. Administrators choose who may create tokens in *Administration → Sign-in & directories → Security policy*: nobody, administrators and risk managers (the default), or everyone.
2. On *My account*, choose **New token**. Say what uses it, whether it may only read or also write, and how long it is valid (30 to 365 days).
3. Copy the token. It is shown once: CYPHER-Risk stores a fingerprint of it, never the token.

Keep it like a password: in an environment variable or a secret store, not in a script you share.

## 2. Use it

Send it in the `Authorization` header:

```sh
curl -H "Authorization: Bearer $CYPHER_RISK_TOKEN" https://cypher-risk.example.com/api/registers
```

```powershell
Invoke-RestMethod https://cypher-risk.example.com/api/registers -Headers @{ Authorization = "Bearer $env:CYPHER_RISK_TOKEN" }
```

Adding a risk:

```sh
curl -X POST https://cypher-risk.example.com/api/registers/REGISTER_ID/risks \
  -H "Authorization: Bearer $CYPHER_RISK_TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Supplier portal unavailable","inherent":{"likelihood":3,"impact":{"availability":4}}}'
```

The names in `inherent` and `residual` are the factor identifiers of the register's methodology: read them in `methodology.components.factors` of `GET /api/registers/:id`. A factor with `dimensions` takes one value for each area. The server calculates the level.

- Answers are JSON. An error has a status of 400 or more and a text in `error`. Add `X-Cypher-Risk-Lang: fr` for French.
- When you change a risk or an asset, send the `version` you read. If someone changed it in between, the answer is 409 with the current content, and nothing is overwritten.
- `GET /api/openapi.json` gives the list below in OpenAPI 3.1, for Postman and code generators.

## 3. What a token can do

- It sees what its owner sees. Its rights are those of the person, or less when it is read-only.
- It reaches only the operations below. It cannot delete, approve the acceptance of a risk, share, or reach accounts, settings and backups.
- It stops at once when it is revoked, when the account is disabled, when an administrator resets the password, or when administrators close the interface.
- A token of a directory account (LDAP, Microsoft 365…) also stops 30 days after the last sign-in of its owner, so that people who leave do not keep access.
- Each token may send 300 requests a minute.
- Creating and revoking tokens is in the event log. Changes made with a token are recorded under the name of its owner. Administrators see every token, with its last use, and can revoke it.

## 4. Operations

### Start

- `GET /api/me` — The account behind the token: use it to check that the connection works.
- `GET /api/openapi.json` — This list in OpenAPI 3.1 format, for tools such as Postman or code generators.
- `GET /api/directory` — People and groups you can name as owners, with their identifiers.
- `GET /api/settings/comparison` — Currency of the organization, exchange rates and common scale.

### Methodologies

- `GET /api/methodologies` — The methodologies you can use.
- `GET /api/methodologies/:id` — One methodology: its factors, scales, matrix and levels.

### Risk registers

- `GET /api/registers` — The risk registers shared with you, with their figures.
- `POST /api/registers` — Create a risk register.
- `GET /api/registers/:id` — One register with its methodology and all its risks.
- `GET /api/registers/:id/export` — The register as a file. `?format=` `json` / `csv` / `xlsx`, `?lang=` `en` / `fr`
- `GET /api/registers/:id/report` — The report, for a browser, Word or Excel. Add ?version= and the identifier of a frozen version to report on that day. `?format=` `html` / `docx` / `xlsx`, `?lang=` `en` / `fr`
- `GET /api/portfolio` — Every register and risk you can see, in one answer, for dashboards.

### Risks

- `POST /api/registers/:id/risks` — Add a risk. The ratings use the factor identifiers of the methodology; the server calculates the level.
- `GET /api/risks/:id` — One risk with its ratings, results, treatment and history.
- `PUT /api/risks/:id` — Change a risk. Send the version you read: the server refuses to overwrite a newer one.
- `PUT /api/risks/:id/actions/:action` — Change the status of a treatment action: planned, in progress, done or cancelled.
- `GET /api/risks/:id/weaknesses` — Weaknesses and vulnerabilities of the assets linked to a risk.
- `GET /api/registers/:id/comments` — The discussion of a register.
- `POST /api/registers/:id/comments` — Add a comment.

### Follow-up and compliance

- `GET /api/registers/:id/compliance` — The frameworks a register follows, with the state of each item.
- `GET /api/registers/:id/compliance/export` — The Statement of Applicability, as an Excel workbook. `?lang=` `en` / `fr`
- `GET /api/registers/:id/indicators` — The indicators of a register with their latest values.
- `POST /api/indicators/:id/values` — Add a value to an indicator, for example every night from a monitoring tool.
- `GET /api/registers/:id/evidence` — The evidence attached to risks, actions and controls: names, dates and fingerprints.
- `GET /api/registers/:id/versions` — The frozen versions of a register.
- `GET /api/versions/:id/compare` — What changed between a frozen version and today, or another version given by ?with=.

### Suppliers

- `GET /api/suppliers` — The suppliers you can see, with their tier, contracts, and what is late or missing.
- `GET /api/suppliers/:id` — One supplier.
- `POST /api/suppliers` — Add a supplier.
- `PUT /api/suppliers/:id` — Change a supplier. Send the version you read.
- `POST /api/suppliers/:id/contracts` — Add a contract.
- `GET /api/suppliers/:id/failure` — What stops working when the supplier fails.
- `POST /api/supplier-requests` — Ask for a new supplier. A risk manager decides.
- `POST /api/suppliers/:id/assessments` — Prepare a questionnaire.
- `GET /api/supplier-assessments/:id` — A questionnaire with its answers, score and proposed findings.
- `GET /api/supplier-assessments/:id/file` — The questionnaire as a file for the supplier. `?format=` `html` / `xlsx`
- `POST /api/supplier-assessments/:id/answers` — Load the file the supplier sent back, in base64.
- `POST /api/suppliers/:id/findings` — Add a finding.
- `PUT /api/supplier-findings/:id` — Change a finding or its state: open, doing, done, accepted.
- `GET /api/suppliers/:id/effects` — The risks that count on what the supplier is missing, with their level without it.
- `GET /api/suppliers/shared` — What the suppliers you can see have in common: companies and countries.
- `POST /api/suppliers/:id/incidents` — Record an incident. PUT and DELETE on /incidents/:item change and remove it, and the same goes for the three lists below.
- `POST /api/suppliers/:id/subcontractors` — Add a subcontractor of the supplier.
- `POST /api/suppliers/:id/levels` — Add a service level.
- `POST /api/suppliers/:id/exit-steps` — Add a step.
- `POST /api/suppliers/:id/levels/:item/values` — Record the value of a service level, from your monitoring tool for example.
- `POST /api/suppliers/:id/exit` — Start leaving a supplier: prepares the steps with their dates.
- `POST /api/suppliers/:id/exit-tests` — Record a test of the exit plan: ok, partial or failed.
- `GET /api/suppliers/export` — The list as a CSV file. `?lang=` `en` / `fr`

### Assets and vulnerabilities

- `GET /api/asset-registers` — The asset registers shared with you.
- `GET /api/asset-registers/:id` — One asset register with all its assets and the risks that use them.
- `POST /api/asset-registers/:id/assets` — Add an asset.
- `GET /api/assets/:id` — One asset.
- `PUT /api/assets/:id` — Change an asset. Send the version you read.
- `GET /api/assets/:id/weaknesses` — Weaknesses and known vulnerabilities of an asset.
- `GET /api/vulns` — Search the vulnerability database.
