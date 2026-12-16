*English · [Français](README.fr.md)*

# G-Risk

**Open-source risk management that runs on your own computer or server.** Use a recognized methodology as is, or build your own from parts of several. Work on risks together with your colleagues, sign in with your organization's directory, and produce branded reports.

- **12 methodologies built in:** FAIR, EBIOS Risk Manager, ISO/IEC 27005, OCTAVE-S, OCTAVE Allegro, MEHARI, ISO 31000, NIST SP 800-30, COSO ERM, FMEA, Bow-tie and a lightweight 3×3.
- **Compose your own:** take the process from one methodology, the factors from another, and the scoring and risk levels from a third. G-Risk checks that the parts fit together and records where each part came from.
- **Asset registers and the asset-based approach:** create an inventory of what you value, or import it from a spreadsheet (CSV or Excel) or your CMDB export. Value each asset on confidentiality, integrity and availability (or your own criteria); supporting assets inherit the value of the processes and information that rely on them. Then select assets and threats to create draft risks with the methodology's fields and the impact filled in, and see which critical assets no risk covers yet. See [docs/assets.md](docs/assets.md).
- **Analysis map, from assets to treatment:** for each risk, a full-screen map links every possible asset, vulnerability, threat and consequence. Pick what applies with your colleagues, live; G-Risk proposes the ratings with their reasons, compares the treatment options and suggests control packages, then writes it all into the risk. See [docs/analysis-and-dashboard.md](docs/analysis-and-dashboard.md).
- **A dashboard you arrange:** 18 widgets to add, move, resize, edit and remove. Click any value to filter the others, update actions in place, and see colleagues’ changes live.
- **Risk library and guided assistance:** 162 sample risk scenarios in 18 categories and 129 treatment controls, drawn from recognized standards (ISO 31000, ISO/IEC 27005, NIST SP 800-30, EBIOS RM, MEHARI, OCTAVE, FAIR, COSO, ISO 22301, ISO 45001…) and tailored to ten sectors. An identification workshop with questions per category, controls proposed for each risk with the reason, treatment actions with owners and due dates, a residual estimate, an assistant that points out the next step for each risk, and register health and coverage checks. Works offline, no AI needed. See [docs/risk-library.md](docs/risk-library.md).
- **Weaknesses and vulnerabilities of assets:** record what each asset runs (platform, product, version) and G-Risk proposes the usual weaknesses of 92 common platforms and asset types, with the threats and controls that go with them. Import vulnerability feeds you download (CISA KEV, NVD, OSV, or your scanner's CSV): G-Risk matches them to your assets by product and version, refreshes the risks on those assets and alerts their owners. Notifications can also go out by email through your own mail server. See [docs/vulnerabilities.md](docs/vulnerabilities.md).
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
  - Directory groups can set roles and groups automatically.
  - Brute-force lockout, session limits and a full audit log.
- **Bring your own AI (optional, off by default):**
  - Works with a local model (Ollama, LM Studio, vLLM) or a cloud provider (Anthropic Claude, OpenAI, Azure, Mistral…).
  - Drafts risks, treatments and executive summaries.
  - You can see exactly what is sent, and every call is logged.
- **Professional reports:**
  - A branded risk assessment report with your logo, colors, font and classification marking.
  - Includes heat maps, mind maps, top risks, treatment plan, full register and approval page.
  - Export to PDF (through print), Word, HTML, CSV or JSON.
- **English and French:** the interface, the 12 methodologies, notifications and reports are available in both languages.
  - Switch with the **EN | FR** buttons in the top bar or on the sign-in page. The page changes language in place, and each person's choice is remembered on every computer they use.
  - Produce a report in either language, whatever language you work in.
  - Administrators set the default language for new visitors in *Administration → Branding*.
- **Transparent and self-contained:**
  - No third-party packages, no telemetry, no update checks, nothing loaded from the internet.
  - The *System & requirements* page lists every outbound connection your configuration makes.

## Start in 3 steps (one computer)

1. Install **Node.js 22.13 or newer**: download the LTS version from [nodejs.org](https://nodejs.org) and install it with the default options.
2. Download the `.zip` file of the [latest release](https://github.com/nnatyb/g-risk/releases/latest) and unzip it.
3. Start G-Risk:
   - **Windows:** double-click `start.bat`.
   - **Mac:** double-click `start.command`.
   - **Linux:** run `./start.sh`.

Your browser opens `http://localhost:4380`. Create the administrator account, and you're ready. G-Risk only answers on this computer until you decide to share it.

To stop G-Risk, close the window or press Ctrl+C. Your data stays in the `data` folder.

## Share it with your organization

Install G-Risk once on a server and let everyone use it from their browser, in about 30 minutes:

1. **Guided setup:** double-click `setup.bat` on Windows, or run `node scripts/setup.mjs`. It asks for the server name and how to handle HTTPS, writes the settings, and checks them.
2. **Install script:** one command runs G-Risk in the background as a Windows service, a Linux systemd service or a Docker container. It opens the firewall port and checks that G-Risk answers.
3. **First sign-in:** open the address and create the administrator with the one-time setup code the script prints, so nobody else on the network can take over a new installation.

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has the details:

- HTTPS with a temporary certificate made by the setup, your organization's certificate (PEM or .pfx), or your existing reverse proxy.
- Connecting **Active Directory / LDAP**, **Microsoft 365 (Entra ID)**, **ADFS** or **Keycloak**.
- Backups, upgrades, troubleshooting and removal.

G-Risk works fully offline on your internal network. One exception: Microsoft 365 / Entra ID sign-in requires browsers and the server to reach `login.microsoftonline.com`. If your Microsoft 365 accounts are synchronized from an on-premises Active Directory, connect that directory over LDAP instead: people use the same username and password, and no internet access is needed.

## Requirements

| What | Needed | Notes |
|---|---|---|
| Node.js | 22.13 or newer | The only software to install. Includes the database (SQLite). |
| Operating system | Windows 10/11 or Server 2019+, macOS 13+, any recent Linux | Or Docker. |
| Memory / disk | 256 MB RAM, 100 MB disk plus your data | A register with 1,000 risks uses a few MB. |
| Browser | Current Edge, Chrome, Firefox or Safari | |
| Network | None for personal use | Shared use: one TCP port (default 4380). |

The full list, including every connection G-Risk can make and why, is in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Roles

| Global role | Can |
|---|---|
| Administrator | Everything: people, groups, sign-in, branding, AI, backups, every register. |
| Risk manager | Create registers and methodologies; work in registers shared with them. |
| Member | Work in the registers shared with them, with the role given there. |
| Auditor | Read every register, report and activity log. |

Within a register, people and groups are **viewers** (read and comment), **contributors** (add risks and edit their own), **editors** (edit every risk) or **owners** (also share and delete).

## For developers

```sh
npm test        # engine, identity (LDAP, OIDC, TOTP) and end-to-end API tests
npm start       # same as start.sh, without opening the browser
```

The project layout:

- `src/core/`: scoring engine, composition and mind-map code shared by the server and the browser.
- `src/server/`: HTTP server, database, identity providers, routes.
- `public/`: the web interface. Plain ES modules, no build step.
- `methodologies/`: the built-in methodologies as JSON. [docs/methodology-spec.md](docs/methodology-spec.md) describes the format.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE). The methodology files describe public methods; the names FAIR, EBIOS, OCTAVE, MEHARI, COSO, ISO and NIST belong to their respective owners, and G-Risk is not endorsed by them.
