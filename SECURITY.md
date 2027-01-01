# Security

## Reporting a problem

Please report security problems privately, not in a public issue:

1. Open the [Security tab](https://github.com/nnatyb/g-risk/security) of the repository.
2. Choose **Report a vulnerability**.
3. Say which version you use, what happens, and how to reproduce it. A test installation is enough: never send real risk data.

Only the maintainers can read the report. If the button is missing, open an issue that asks for a private contact, without any detail about the problem.

## Supported versions

Fixes are made in the latest release. Before version 1.0, older versions receive no fixes: upgrade as described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#upgrading).

## What CYPHER-Risk protects, and what it leaves to you

- CYPHER-Risk answers only on its own computer until you share it. Use HTTPS when you do.
- The data folder holds the whole database and its daily copies, including the passwords of your directory, mail server, AI provider, asset platforms and log servers. They are readable by whoever can read that folder: restrict it and encrypt the disk.
- Administrators can read every register.
- CYPHER-Risk uses no third-party packages, so its own code and Node.js are all there is to keep up to date.

---

# Sécurité

**Pour signaler un problème :** ouvrez l’onglet [Security](https://github.com/nnatyb/g-risk/security) du dépôt et choisissez **Report a vulnerability**. Indiquez la version, ce qui se passe et comment le reproduire. N’ouvrez pas de ticket public et n’envoyez jamais de vraies données de risque.

**Versions suivies :** les corrections sont apportées à la dernière version publiée.
