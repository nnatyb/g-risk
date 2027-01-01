*English · [Français](README.fr.md)*

# CYPHER-Risk

**Open-source risk management that runs on your own computer or server.** Use a recognized methodology as is, or build your own from parts of several. Work on risks together with your colleagues, sign in with your organization's directory, and produce branded reports.

![The CYPHER-Risk dashboard with a demo company](docs/images/dashboard.png)

- **18 methodologies built in**, from cyber to finance, privacy and AI: FAIR, EBIOS Risk Manager, ISO/IEC 27005, OCTAVE-S, OCTAVE Allegro, MEHARI, MONARC, NIST SP 800-30, STRIDE / PASTA, CNIL PIA (GDPR), NIST AI RMF / ISO/IEC 42001, Basel operational risk, ISO 31000, COSO ERM, FMEA, HAZOP, Bow-tie and a lightweight 3×3. See [docs/frameworks.md](docs/frameworks.md).
- **Guided checklists:** one plain question per STRIDE threat, feared event on personal data, Basel loss type or AI trustworthiness characteristic, with sample risks to tick. The risks are created already classified.
- **Compose your own:** take the process from one methodology, the factors from another, and the scoring and risk levels from a third. CYPHER-Risk checks that the parts fit together and records where each part came from.
- **Asset registers and the asset-based approach:** create an inventory of what you value, or import it from a spreadsheet (CSV or Excel) or connect your CMDB or ITSM platform. Value each asset on confidentiality, integrity and availability (or your own criteria); supporting assets inherit the value of the processes and information that rely on them. Then select assets and threats to create draft risks with the methodology's fields and the impact filled in, and see which critical assets no risk covers yet. See [docs/assets.md](docs/assets.md).
- **Analysis map, from assets to treatment:** for each risk, a full-screen map links every possible asset, vulnerability, threat and consequence. Pick what applies with your colleagues, live; CYPHER-Risk proposes the ratings with their reasons, compares the treatment options and suggests control packages, then writes it all into the risk. See [docs/analysis-and-dashboard.md](docs/analysis-and-dashboard.md).
- **A dashboard you arrange:** 30 widgets to add, move, resize, edit and remove. Click any value to filter the others, update actions in place, and see colleagues’ changes live.
- **Risk library and guided assistance:** 178 sample risk scenarios in 18 categories and 137 treatment controls, drawn from recognized standards (ISO 31000, ISO/IEC 27005, NIST SP 800-30, EBIOS RM, MEHARI, OCTAVE, FAIR, COSO, ISO 22301, ISO 45001…) and tailored to ten sectors. An identification workshop with questions per category, controls proposed for each risk with the reason, treatment actions with owners and due dates, a residual estimate, an assistant that points out the next step for each risk, and register health and coverage checks. Works offline, no AI needed. See [docs/risk-library.md](docs/risk-library.md).
- **Weaknesses and vulnerabilities of assets:** record what each asset runs (platform, product, version) and CYPHER-Risk proposes the usual weaknesses of 92 common platforms and asset types, with the threats and controls that go with them. Import vulnerability feeds you download (CISA KEV, NVD, OSV, or your scanner's CSV): CYPHER-Risk matches them to your assets by product and version, refreshes the risks on those assets and alerts their owners. Notifications can also go out by email through your own mail server. See [docs/vulnerabilities.md](docs/vulnerabilities.md).
- **Connected to your asset platforms:** GLPI, ServiceNow, BMC Helix / Remedy, OpenText (HP) UCMDB, ServiceDesk Plus, iTop, Jira Assets, Freshservice, Snipe-IT, NetBox, Device42, or any system that returns JSON. Assets come in on a schedule and stay up to date, without touching your values and decisions. See [docs/integrations.md](docs/integrations.md).
- **Event log for your SIEM:** every action is recorded with the values before and after, and with a fingerprint that shows tampering. Forward it to Wazuh, Splunk, Elasticsearch, CrowdStrike, LogRhythm, ManageEngine, Microsoft Sentinel, QRadar, ArcSight, any syslog server or a signed webhook.
- **Part of your GRC Hub, if you have one:** send a finished register to CYPHER GRC-Hub, which then shows its risks, visuals and reports. Risks are still edited only here. See [docs/grc-hub.md](docs/grc-hub.md).
- **Suppliers inside the risk process:** one directory linked to your assets and risks. CYPHER-Risk works out how critical each supplier is, shows what stops if it fails, sends a questionnaire they fill in without an account, follows findings, incidents and contracts, reveals the companies several suppliers depend on, prepares the way out, and gives third parties a chapter in every report. See [docs/third-parties.md](docs/third-parties.md).
- **Compliance from your real work:** follow ISO/IEC 27001, NIST CSF 2.0, CIS Controls v8, the ANSSI hygiene guide or your own framework. The state of each item comes from the treatment actions and control tests, and the Statement of Applicability is ready in Excel. See [docs/follow-up.md](docs/follow-up.md).
- **Follow-up that closes the loop:** evidence on risks, actions and controls, finished actions checked by someone else, indicators with thresholds, daily reminders, and a simulation that picks the best actions for a budget.
- **Frozen versions:** keep the register as it was on the day of a committee, compare it with today, and report from it.
- **Rate together:** a workshop where each person votes before seeing the others, and a table to edit risks as in a spreadsheet.
- **Open libraries:** add frameworks, scenarios and controls with one JSON file. See [docs/libraries.md](docs/libraries.md).
- **Controlled acceptance:** a risk above your appetite is accepted only with a reason, an end date and an approval, and comes back when the date passes or its level rises.
- **Every level explained, every register comparable:** one click shows how a level was calculated. A common scale and a total yearly loss, in your currency, cover registers that use different methods.
- **Programming interface:** access tokens for scripts and other tools. See [docs/api.md](docs/api.md).
- **Learn:** 17 short lessons with pictures, inside the application. Each one opens the screen it is about and remembers your progress.
- **Quick search:** press Ctrl+K to open any page, register, risk, asset or lesson.
- **Selection guide:** answer six questions to get a ranked recommendation and suggested hybrids, such as EBIOS RM scenarios with FAIR quantification.
- **Mind maps everywhere:** every methodology, register, risk and the whole portfolio has an interactive mind map showing each activity and its status (done, to do, needs attention, urgent). Click a branch to go there, or export it as SVG or PNG.
- **Collaboration:**
  - Share registers with people or groups as viewer, contributor, editor or owner.
  - Discuss risks with @mentions.
  - Get notifications.
  - See who else is looking at or editing a page.
  - Changes appear live, and simultaneous edits are detected instead of silently overwritten.
- **Identity & access:**
  - Local accounts with two-factor authentication.
  - LDAP / Active Directory, including nested groups.
  - OpenID Connect single sign-on: Microsoft 365 / Entra ID, ADFS, Keycloak, Okta and others.
  - SAML 2.0 single sign-on for providers without OpenID Connect.
  - Directory groups can set roles and groups automatically.
  - Brute-force lockout, session limits and a full event log.
- **Bring your own AI (optional, off by default):**
  - Works with a local model (Ollama, LM Studio, vLLM) or a cloud provider (Anthropic Claude, OpenAI, Azure, Mistral…).
  - Drafts risks, treatments and executive summaries.
  - You can see exactly what is sent, and every call is logged.
- **Professional reports:**
  - A branded risk assessment report with your logo, colors, font and classification marking.
  - Includes heat maps, mind maps, top risks, treatment plan, full register, compliance and approval page.
  - Annexes follow the method: the FMEA sheet, the HAZOP deviations, the EBIOS RM scenarios…
  - Word and Excel documents, PDF (through print), HTML, CSV or JSON.
- **English and French:** the interface, the 18 methodologies, notifications and reports are available in both languages, and a risk can hold its texts in both.
  - Switch with the **EN | FR** buttons in the top bar or on the sign-in page. The page changes language in place, and each person's choice is remembered on every computer they use.
  - Produce a report in either language, whatever language you work in.
  - Administrators set the default language for new visitors in *Administration → Branding*.
- **Transparent and self-contained:**
  - No third-party packages, no telemetry, no update checks, nothing loaded from the internet.
  - The *System & requirements* page lists every outbound connection your configuration makes.

## What makes it different

- **Choose or combine methods.** Eighteen methodologies, and your own mix of their parts, in one application.
- **The whole loop.** From the asset and its weakness to the risk, the action, the proof that it works and the audit document.
- **Nothing leaves your computer.** No account to create, no telemetry, no package to audit.
- **Explained.** Every level shows its calculation, and every scale says where it comes from.
- **Two languages throughout,** up to the reports.

What it does not do yet is in [ROADMAP.md](ROADMAP.md).

## Start in 3 steps (one computer)

1. Download the installer for your computer from the [latest release](https://github.com/nnatyb/g-risk/releases/latest): `-setup.exe` for Windows, `.pkg` for Mac, `.deb` or `.rpm` for Linux. It contains everything, so there is nothing else to install.
2. Open it and follow the pages. If Windows or macOS shows a warning first, [here is what it means](docs/INSTALL.md#choose-your-file).
3. CYPHER-Risk opens in your browser. On Linux, run `cypher-risk open`.

[docs/INSTALL.md](docs/INSTALL.md) covers updates, repair, removal, error codes and installation without windows.

Your browser opens `http://localhost:4380`. Create the administrator account, and you're ready. To look around first, choose one of the four demo companies: an online shop, a hospital, a bank or a software company. CYPHER-Risk only answers on this computer until you decide to share it.

CYPHER-Risk starts with the computer. Updating or removing it keeps your data.

**Without the installer:** install [Node.js](https://nodejs.org) 22.13 or newer, unzip the `.zip` file of the release, then double-click `start.bat` (Windows) or `start.command` ([Mac](docs/DEPLOYMENT.md#a-mac-blocks-startcommand)), or run `./start.sh` (Linux). To stop it, close the window. Your data stays in the `data` folder.

## Share it with your organization

Install CYPHER-Risk once on a server and let everyone use it from their browser. The [installer](docs/INSTALL.md#share-it-with-colleagues) asks who will use it, under which name and with which certificate. To do it by hand or with Docker, in about 30 minutes:

1. **Guided setup:** double-click `setup.bat` on Windows, or run `node scripts/setup.mjs`. It asks for the server name and how to handle HTTPS, writes the settings, and checks them.
2. **Install script:** one command runs CYPHER-Risk in the background as a Windows service, a Linux systemd service or a Docker container. It opens the firewall port and checks that CYPHER-Risk answers.
3. **First sign-in:** open the address and create the administrator with the one-time setup code the script prints, so nobody else on the network can take over a new installation.

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has the details:

- HTTPS with a temporary certificate made by the setup, your organization's certificate (PEM or .pfx), or your existing reverse proxy.
- Connecting **Active Directory / LDAP**, **Microsoft 365 (Entra ID)**, **ADFS** or **Keycloak**.
- Backups, upgrades, troubleshooting and removal.

CYPHER-Risk works fully offline on your internal network. One exception: Microsoft 365 / Entra ID sign-in requires browsers and the server to reach `login.microsoftonline.com`. If your Microsoft 365 accounts are synchronized from an on-premises Active Directory, connect that directory over LDAP instead: people use the same username and password, and no internet access is needed.

## Requirements

| What | Needed | Notes |
|---|---|---|
| Node.js | In the installer | Without the installer: 22.13 or newer. Includes the database (SQLite). |
| Operating system | Windows 10/11 or Server 2019+, macOS 13.5+, any recent Linux | Or Docker. |
| Memory / disk | 256 MB RAM, 500 MB disk plus your data | A register with 1,000 risks uses a few MB. |
| Browser | Current Edge, Chrome, Firefox or Safari | |
| Network | None for personal use | Shared use: one TCP port (default 4380). |

The full list, including every connection CYPHER-Risk can make and why, is in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Roles

| Global role | Can |
|---|---|
| Administrator | Everything: people, groups, sign-in, branding, AI, backups, every register. |
| Risk manager | Create registers and methodologies; work in registers shared with them. |
| Member | Work in the registers shared with them, with the role given there. |
| Auditor | Read every register, report and activity log. |

Within a register, people and groups are **viewers** (read and comment), **approvers** (decide on the acceptance of high risks and check finished actions, without editing), **contributors** (add risks and edit their own), **editors** (edit every risk) or **owners** (also share, delete, and approve the acceptance of high risks). People find only those who share a register or a group with them, so several clients or departments can use one installation.

## For developers

```sh
npm test        # engine, identity (LDAP, OIDC, SAML, TOTP) and end-to-end API tests
npm start       # same as start.sh, without opening the browser
```

The project layout:

- `src/core/`: scoring engine, composition and mind-map code shared by the server and the browser.
- `src/server/`: HTTP server, database, identity providers, routes.
- `public/`: the web interface. Plain ES modules, no build step.
- `methodologies/`: the built-in methodologies as JSON. [docs/methodology-spec.md](docs/methodology-spec.md) describes the format.
- `libraries/`: compliance frameworks and other library packs as JSON. [docs/libraries.md](docs/libraries.md) describes the format.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). The methodology files describe public methods; the names FAIR, EBIOS, OCTAVE, MEHARI, COSO, ISO and NIST belong to their respective owners, and CYPHER-Risk is not endorsed by them.
