# Changelog

Versions follow [semantic versioning](https://semver.org). Before 1.0, a new minor version (0.2, 0.3…) may change how things work; the notes say so.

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
