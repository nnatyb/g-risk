*English · [Français](fr/integrations.md)*

# Integrations: asset platforms, event log and log servers

CYPHER-Risk can read your assets from the platform that already holds them, and send its events to the platform your security team watches. Everything is set up in **Administration**, nothing is on by default, and every connection goes straight from your CYPHER-Risk server to the address you enter.

## 1. Fill asset registers from a CMDB or ITSM platform

Open *Administration → Integrations*, or **Connect a platform** in an asset register.

| Platform | What it can bring in | Condition |
|---|---|---|
| GLPI | Computers, network equipment, appliances, software, clusters, phones, printers, peripherals, suppliers | |
| ServiceNow | Servers, computers, network equipment, business applications, installed applications, databases, services, virtual machines | Encoded query |
| BMC Helix ITSM / Remedy | Computer systems, business services, applications, software servers, software products | AR System qualification |
| OpenText / HP (Micro Focus) UCMDB | Nodes, business applications, business services, running software, clusters | |
| ManageEngine ServiceDesk Plus | Assets | |
| iTop | Servers, virtual machines, network equipment, applications, business processes, computers, databases, web applications | OQL |
| Jira Service Management Assets | What your query finds | AQL |
| Freshservice | Assets | |
| Snipe-IT | Equipment, licenses | |
| NetBox | Devices, virtual machines, circuit providers | Address-bar filter |
| Device42 | Devices | |
| Another platform (REST / JSON) | Any list in JSON, with your own field names | |

For another platform, a spreadsheet export works too: see [Importing](assets.md#importing).

### Connect one

1. Choose the platform. The window says what to prepare on the other side. **Use an account that can only read.**
2. Enter the address and the account, choose the kinds of items, then **Test and show a sample**. Nothing is saved.
3. Choose the asset register to fill, how often to synchronize (every hour, 6 hours, day or week, or only when asked), and what to do when both sides changed.
4. **Save and synchronize.** The progress shows live.

### What a synchronization does

- **New item:** an asset is created, with its type, owner, location, product and version. An owner whose name or email matches a CYPHER-Risk account becomes the owner of the asset.
- **Same name as an asset already in the register:** the two are tied together, and the asset is completed.
- **Changed item:** the asset follows the platform. What a person changed in CYPHER-Risk is kept, unless you choose *Replace it with what the platform says*.
- **Item gone from the platform:** the asset is marked *No longer on the platform*, or set to *Retired* if you prefer. It is never deleted. If most assets vanish at once, CYPHER-Risk changes nothing and warns you: it is usually a right that was removed.
- **Dependencies:** which asset relies on which, when the platform knows it.
- **Vulnerabilities:** products and versions are compared with the [vulnerability database](vulnerabilities.md), and the owners of the risks are told about new ones.

Values, risks and decisions are never touched. If you delete an asset in CYPHER-Risk while it is still on the platform, it comes back at the next synchronization: set it to *Retired* instead.

Up to 20,000 items per platform. Choose fewer kinds or add a condition for larger inventories.

### Another platform, in JSON

Enter the full address that returns the list. CYPHER-Risk recognizes usual field names (`name`, `hostname`, `type`, `owner`, `location`, `serial`, `os`, `version`…). For the others, write one line per field:

```
name = asset_tag
owner = responsible.email
relies_on = depends_on
```

Fields of CYPHER-Risk: `key`, `name`, `type`, `description`, `owner`, `custodian`, `location`, `status`, `tags`, `vendor`, `product`, `version`, `platform`, `cpe`, `classification`, `serial`, `ip`, `relies_on`.

## 2. The event log

*Administration → Event log* records sign-ins and failures, changes of people and access, risks, assets, exports, backups, settings and integrations: who, when, from which address, and the values before and after.

- Click a column of the chart, a category or an event to narrow the list. New events appear by themselves while **Live** is on.
- **Export** gives the filtered events in CSV, JSON (one per line) or CEF.
- **Retention:** events are kept for ever by default. You can choose 90 days to 10 years.
- **Check integrity:** each event carries a fingerprint computed from its content and from the event before it. A change or a deletion made directly in the database breaks the chain, and CYPHER-Risk says where.

**What the check does not prove.** Someone who can write to the database and knows how the fingerprints are made could compute the whole chain again. The proof against that is a copy they cannot reach: send the events to a log server.

## 3. Send events to a log server (SIEM)

Open *Administration → Log servers (SIEM)* and choose yours.

| Platform | How events travel | Format |
|---|---|---|
| Wazuh | Syslog, with ready-made rules to download | JSON |
| Splunk | HTTP Event Collector | JSON |
| Elasticsearch / OpenSearch | Bulk API | Elastic Common Schema |
| CrowdStrike Falcon Next-Gen SIEM | HTTP Event Connector | JSON |
| LogRhythm, ManageEngine Log360 / EventLog Analyzer, Microsoft Sentinel, ArcSight | Syslog | CEF |
| IBM QRadar | Syslog | LEEF |
| Other syslog server | Syslog over UDP, TCP or TLS | JSON, CEF, LEEF or text |
| Webhook | HTTPS call, signed if you set a secret | JSON |
| File on this server | One event per line, for an agent you already have | JSON |

- **Send a test event** before saving.
- Choose the lowest severity and the categories to send, and whether to send the events recorded so far.
- When the log server does not answer, events wait in CYPHER-Risk, survive a restart, and go out in order once it is back. Administrators are told.
- Prefer TCP with TLS, or HTTPS. UDP gives no confirmation, so an event can be lost without anyone knowing.

**Signed webhooks.** Each call carries `X-Cypher-Risk-Signature: sha256=…`, the HMAC-SHA256 of the body with your secret. Answer with a 2xx status; otherwise CYPHER-Risk sends the events again, so use the `id` of each event to ignore repeats.

## 4. Security

- Passwords and tokens are stored in the database, never sent back to the browser, never logged, and left out of the downloaded backup. When you change the address of a connection, enter them again.
- Only administrators set up connections. Editors of an asset register can start a synchronization.
- Server certificates are checked. You can turn the check off for one internal server; the connection stays encrypted, but it no longer proves who answers.
- *Administration → System & requirements* lists every address CYPHER-Risk connects to.
- After restoring a backup on another computer, connections come back paused: enter their password or token, then resume them.

## 5. How far this was tested

Each connector and log server is tested against a simulated platform that answers as its published documentation says, not against a real installation of each product. The sample in step 2 shows at once whether yours answers differently. If it does, please [open an issue](https://github.com/nnatyb/g-risk/issues) with the version of the platform and the message shown, without any real data.
