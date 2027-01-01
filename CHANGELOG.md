# Changelog

Versions follow [semantic versioning](https://semver.org). Before 1.0, a new minor version (0.2, 0.3…) may change how things work; the notes say so.

## 0.3.0 (not released yet)

- **Redesigned screens:** the CYPHER logo in a bar across the top, calm colors that tell the areas apart, and a menu you can drag wider or narrower and fold to its icons. An administrator can give the menu the organization's own color.
- **Assistant:** a panel on the right of every page (Ctrl+J) that points out what is late or missing, without AI. With an AI connected, it answers questions about the open page and runs nine agents: interview, risk scout, vulnerability triage, incident learner, quality reviewer, treatment planner, follow-up, report writer and supplier analyst. They only prepare proposals; you choose what to keep. Two AIs can be connected, such as Claude and one on your own computer: the local one answers unless you choose the other. [How it works](https://github.com/nnatyb/g-risk/blob/main/docs/assistant.md).
- **Reports say where they come from:** a small line with the CYPHER mark, *Produced with CYPHER-Risk*, at the bottom of every page of the web, PDF and Word reports. Excel reports carry the same words under each table and on printed pages. *Administration → Branding* can turn it off.
- **GRC Hub:** connect CYPHER-Risk to CYPHER GRC-Hub, choose the registers it may receive and send a finished version. The GRC Hub shows the risks, 14 visuals and the reports of that version, and can sign people in. Nothing is sent before someone asks. The page shows the address to enter in the GRC Hub, says when it would not work from other computers, and has a message to send to the person who manages the server. [How it works](https://github.com/nnatyb/g-risk/blob/main/docs/grc-hub.md).
- **Windows setup:** with the temporary certificate, the last page offers to trust it on this computer, so that Edge and Chrome open CYPHER-Risk without a warning. Before, they could refuse the page with no way to continue when CYPHER GRC-Hub ran on the same computer. Without windows: `/trust`.

## 0.2.0 (2027-01-01)

- **New name: G-Risk is now CYPHER-Risk.** An existing installation keeps its data, accounts, settings, access tokens and backups. If you send events to a log server, download its rules again. [What to do](https://github.com/nnatyb/g-risk/blob/main/docs/DEPLOYMENT.md#upgrading).
- **New look:** the CYPHER logo, the name CYPHER-Risk, then the organization that uses it, in the menu and on the sign-in page. The organization's own logo now appears next to its name, and stays on its reports.
- **Installers for Windows, Mac and Linux:** one file with everything inside, no Node.js to install. They check the computer first, make a backup before an update, and put the earlier version back if the new one does not start. They take over an earlier installation, G-Risk included. [How to install](https://github.com/nnatyb/g-risk/blob/main/docs/INSTALL.md).
- **One installer for every Mac,** Apple chip or Intel, with an application to share, restart or remove it. It can be sent to many Macs by a management tool. [How](https://github.com/nnatyb/g-risk/blob/main/docs/INSTALL.md#mac)
- **Runs by itself:** as a Windows, Mac or Linux service it starts with the computer, and again after a crash or when it no longer answers. It checks each daily copy, renews the certificate made by its setup, watches the free space, keeps its logs small and tells the administrators when it needs them.
- **Out of Ubuntu on Windows (WSL):** the Windows setup moves an installation from there, compares every table and file, and can go back. No Linux window has to stay open. [How](https://github.com/nnatyb/g-risk/blob/main/docs/INSTALL.md#move-it-from-ubuntu-wsl-to-windows).
- **Clear problems:** when CYPHER-Risk cannot start, it says why, whether your data is safe and what to do, with a code. A support file without passwords or risks helps you ask for help.
- **Learn:** 17 short lessons with pictures, in English and French, from the first register to the backup. Each one opens the screen it is about, and your progress is remembered. Find them in the menu, on the home page of a new installation and with Ctrl+K.
- **Six new methodologies:** HAZOP for process safety, CNIL PIA for GDPR impact assessments, STRIDE / PASTA threat modeling, MONARC, Basel operational risk, and NIST AI RMF with ISO/IEC 42001. That makes 18. [What each one does and where its rules come from](https://github.com/nnatyb/g-risk/blob/main/docs/frameworks.md).
- **Lost connection:** pages try again by themselves when the connection drops for a moment, then say so clearly with a *Try again* button.
- **Suppliers:** one directory of third parties linked to assets and risks, a tier worked out with its reasons, a map of what stops when a supplier fails, contracts with notice dates and clauses, reviews with reminders, and a chapter in every report. New ones go from a request to an approval with an end date. A questionnaire sized to the tier is filled in by the supplier in a web page or Excel file, without an account, and weak answers become findings that show their effect on your risks. After the approval, CYPHER-Risk follows incidents, service levels and subcontractors, says when a supplier has to be assessed again and why, shows the companies and countries several suppliers depend on, and prepares the steps to leave one. [How it works](https://github.com/nnatyb/g-risk/blob/main/docs/third-parties.md).
- **Compliance:** follow ISO/IEC 27001 Annex A, NIST CSF 2.0, CIS Controls v8 or the ANSSI hygiene guide. The state of each item comes from your treatment actions and control tests, and the Statement of Applicability is ready in Excel. [How it works](https://github.com/nnatyb/g-risk/blob/main/docs/follow-up.md).
- **Evidence and checks:** attach files to risks, actions, controls and compliance items, and have finished actions confirmed by someone else.
- **Costs and simulation:** give each action a cost, see what a set of actions would change, or let CYPHER-Risk pick the best one for a budget.
- **Indicators and reminders:** figures with two thresholds, and one message a day about what is due soon or late.
- **Frozen versions:** keep a register as it is, compare it with today and report from it, by hand or every month or quarter. A register can also ask for the reason of each change.
- **Word and Excel reports:** real Word and Excel documents, with the working sheet of each method. The earlier Word download was a web page under a Word name.
- **Table and workshop:** edit risks as in a spreadsheet, or rate them together with votes that stay hidden until everyone has voted.
- **Two languages in one register:** a risk can hold its texts in English and French, and each report uses its own.
- **Newer version of a methodology:** a register shows what it changes and can move to it.
- **SAML 2.0 sign-in,** for providers without OpenID Connect.
- **Approver role:** decides on the acceptance of risks and checks actions, without editing.
- **Library packs:** add your own frameworks, scenarios and controls with one JSON file. [The format](https://github.com/nnatyb/g-risk/blob/main/docs/libraries.md).
- **Container image and Kubernetes chart.** The chart has not been tried on a real cluster yet.
- **Asset platforms:** fill asset registers from GLPI, ServiceNow, BMC Helix / Remedy, OpenText (HP) UCMDB, ServiceDesk Plus, iTop, Jira Assets, Freshservice, Snipe-IT, NetBox, Device42 or any JSON list, on a schedule. You see a sample first, and what people changed in CYPHER-Risk is kept. [How it works](https://github.com/nnatyb/g-risk/blob/main/docs/integrations.md).
- **Event log:** a page with a chart, filters and live updates shows who did what, from where, with the values before and after. Fingerprints show tampering.
- **Log servers (SIEM):** forward events to Wazuh, Splunk, Elasticsearch, CrowdStrike, LogRhythm, ManageEngine, Microsoft Sentinel, QRadar, ArcSight, any syslog server, a signed webhook or a file. Nothing is lost while the server is down.
- **Quick search:** Ctrl+K opens any page, register, risk or asset.
- **Accepting a high risk:** a risk above your appetite is now accepted only with a reason, an end date (one year at most) and the approval of an owner of the register or an administrator. It comes back to the open risks on that date, or as soon as its level rises. Reports list these risks.
- **Currency:** choose the currency and the loss levels of each FAIR or Basel register, when you create it or later. Changing the currency can convert the amounts already entered.
- **How is it calculated?** One click shows the ratings, the steps, the place on the matrix and the rule behind any risk level.
- **The whole organization on one scale:** *Administration → Currency & comparison* places the levels of every method on a common five-level scale and holds your exchange rates. Two widgets show the risks on that scale and the total expected yearly loss.
- **Programming interface:** access tokens let scripts and other tools read and write registers with your rights, or less. [How to use it](https://github.com/nnatyb/g-risk/blob/main/docs/api.md).
- **Dashboard:** twelve more widgets, for asset platforms, security events, the common scale, the yearly loss, compliance, indicators and suppliers. That makes 30. Four ready-made dashboards, one of them for the board.
- **Guided checklists:** in registers that use four of the new methods, go through one question per category, tick sample risks and add your own. The risks are created already classified.
- **Adjusted scores:** control strength, key risk indicators or a trustworthiness profile can now raise or lower a score. The calculation is always shown, for example “12 × 1.25 (Control strength) = 15”.
- **Loss distribution:** simulate yearly operational losses and see the expected loss, the 1-in-1,000-year loss and the unexpected loss.
- **Risk library:** 16 more scenarios (178) and 8 more controls (137) for privacy, application security, banking operations and AI.
- **Demo companies:** a new installation offers an invented online shop, hospital, bank or software company, each with its assets, risks and indicators, and shows the first three steps.
- **Daily copies:** CYPHER-Risk copies its database once a day and keeps the last 7 copies. [How to use one](https://github.com/nnatyb/g-risk/blob/main/docs/DEPLOYMENT.md#backups).
- **Moving to another computer:** a restored backup now brings back people, groups, owners and settings, then lists what to finish by hand. Passwords and keys are never in the file.
- **Methodologies by purpose:** lists are grouped by what each one is for, such as information security or risk in money.
- **Selection guide:** new answers for privacy, AI and banking, and four new combinations.

**Security**

- **Several clients on one installation:** people now find only those who share a register or a group with them, and see only the custom methodologies that are theirs, used by their registers, or offered to everyone. To share with someone else, type their exact address. Administrators can go back to the open directory in *Sign-in & directories → Security policy*.
- The server no longer stops when it receives a malformed cookie, and it withstands floods of sign-in attempts and crafted spreadsheets.
- Live updates stop at once when an account is disabled, deleted or signed out.
- **Single sign-on** is stricter: a sign-in must finish in the browser that started it, and accounts are linked by email only when the provider has verified the address.
- **Saved passwords and keys** are never sent to a new server: enter them again when you change its address.
- Two-step codes work only once, exported spreadsheets cannot run formulas, and the event log records more events.
- **Windows servers:** the installation script closes the CYPHER-Risk folder to the other accounts of the computer. If you installed with it before, run it again after upgrading. It now also works on Windows in other languages than English.

**More accurate results**

- **OCTAVE Allegro:** pools are read from the published risk matrix, with a heat map. Impact areas left empty count as Low instead of 0.
- **FMEA:** severity 9–10 raises the level only when the failure can occur: at least Medium from occurrence 2, High from 4. Level names no longer carry RPN values.
- **Estimated residual risk:** more cautious. Each control counts once, insurance lowers only financial losses, and the estimate says that it assumes effective actions.
- **FAIR and loss distribution:** the expected loss is now exact instead of simulated, and a secondary loss that is only half filled in no longer counts as zero.
- **Origin of scales:** each methodology says which of its scales come from the source and which are CYPHER-Risk's choice.
- **Finished treatments** are no longer shown as overdue when their date has passed.
- **Highest risks:** lists and reports sort by risk level first, then by score.
- **Unsaved changes:** CYPHER-Risk asks before you leave a risk you have edited.

**Easier to use**

- **Buttons:** after going back and forth between pages, one click no longer does the same thing several times.
- **Dialogs:** a double click creates one item, not two. Clicking outside or pressing Escape asks first if you have typed something.
- **Accessibility:** every field has a name for screen readers, text has more contrast, and the keyboard stays inside an open dialog.
- **Speed:** large pages travel compressed, and large asset registers show page by page.
- **Phones:** the menu button is back on small screens.

After the upgrade, three things need your attention:

- **The limited directory applies at once.** Custom methodologies that were visible to everyone become visible only to their author and the registers that use them: open each one you want to share and choose **Offer to everyone**.
- **Risks already accepted above appetite** stay accepted, but are reported as lacking an approval until you ask for one.
- **The total yearly loss** counts open risks only.

Your existing registers keep their own copy of their methodology, so the new OCTAVE Allegro and FMEA rules apply to registers you create from now on. Two changes reach existing registers: empty impact areas in OCTAVE Allegro count as Low, and lists sort by level.

## 0.1.1 (2026-12-16)

- **Menu:** each section folds and unfolds with a click on its title, and the menu scrolls on its own when it is taller than the window. Your choice is remembered in your browser.
- **Long lists:** risk scenarios, controls, asset weaknesses and the vulnerability database are shown in pages of 10, 25, 50 or 100, with buttons for the first, previous, next and last pages, page numbers, and a box to go to any page.
- **Fixed:** widgets of the dashboard could not be dragged in 0.1.0, only moved with the arrows. They can now be dragged by their title, with a mouse or a finger.
- **Fixed:** screen readers now hear whether a button is on or off.

To upgrade, follow [Upgrading](https://github.com/nnatyb/g-risk/blob/main/docs/DEPLOYMENT.md#upgrading). Your data is kept.

## 0.1.0 (2026-12-16)

First release. G-Risk is a risk management platform that runs entirely on your own computer or server, in English and French.

**Download:** the `.zip` file for Windows and Mac, the `.tar.gz` file for Linux servers. You also need [Node.js](https://nodejs.org) 22.13 or newer, and nothing else. Unzip, then start `start.bat` (Windows), `start.command` (Mac) or `./start.sh` (Linux). To share it with your organization, follow the [deployment guide](https://github.com/nnatyb/g-risk/blob/main/docs/DEPLOYMENT.md).

### What's inside

- **Methodologies:** FAIR, EBIOS RM, ISO 27005, ISO 31000, OCTAVE Allegro and OCTAVE-S, MEHARI, NIST SP 800-30, COSO ERM, FMEA, Bowtie and a simple 3×3, or your own, composed from their parts.
- **Analysis map:** for each risk, link assets, vulnerabilities, threats and consequences with your colleagues, then get proposed ratings, treatment options and controls.
- **Risk library:** 162 scenarios, 129 controls and 176 usual weaknesses, with an identification workshop and an assistant.
- **Assets and vulnerabilities:** asset registers with import, and matching with vulnerability feeds you download (CISA KEV, NVD, OSV or your scanner).
- **Dashboard:** widgets each person arranges, updated live.
- **Reports:** branded, for PDF, Word or HTML, plus CSV and JSON exports.
- **Working together:** sharing by role, discussions, live updates, email notifications through your own mail server.
- **Sign-in:** local accounts with two-step sign-in, LDAP / Active Directory, Microsoft 365, ADFS and other OpenID Connect providers.
- **Optional AI:** your own provider, off by default.

### Good to know

- This is a first version: back up your data before upgrading, and review proposed ratings and estimates, which are starting points.
- Email has been tested against a simulated mail server only, and vulnerability imports with samples in the official formats. Please [report](https://github.com/nnatyb/g-risk/issues) anything unexpected.

### En français

Première version de G-Risk, plateforme de gestion des risques qui fonctionne entièrement sur votre ordinateur ou votre serveur, en français et en anglais. Téléchargez le fichier `.zip` (Windows et Mac) ou `.tar.gz` (serveurs Linux), installez [Node.js](https://nodejs.org) 22.13 ou plus récent, puis lancez `start.bat`, `start.command` ou `./start.sh`. Voir le [guide de déploiement](https://github.com/nnatyb/g-risk/blob/main/docs/fr/DEPLOYMENT.md).
