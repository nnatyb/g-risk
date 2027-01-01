# Contributing to CYPHER-Risk

Thank you for helping. A few principles keep CYPHER-Risk easy to deploy and to trust.

1. **No third-party runtime dependencies.** CYPHER-Risk uses only Node.js built-in modules, so organizations have no supply chain to audit and amateurs have nothing to install. If you need something small, write it; if you need something big, open an issue first.
2. **Local first.** CYPHER-Risk never contacts the internet unless an administrator explicitly configures a feature that must, and every such connection is listed on the *System & requirements* page and in `docs/REQUIREMENTS.md`.
3. **Plain language.** The interface is used by risk owners, not only by specialists. Write labels and messages that say what happens and what to do next.
4. **Security by default.** Every route declares who may call it; every value displayed is escaped; every change is audited.

## Layout

| Folder | Contents |
|---|---|
| `src/core/` | Isomorphic code used by both server and browser: scoring engine, FAIR simulation, validation, composition, recommendations, statistics, mind maps. |
| `src/server/` | HTTP server pieces, SQLite store, IAM (local accounts, TOTP, LDAP client, OpenID Connect), routes, reports, AI connector, live events. |
| `public/` | The browser application: plain ES modules, no build step. |
| `methodologies/` | Built-in methodologies. See `docs/methodology-spec.md`. |
| `libraries/` | Compliance frameworks and other library packs. See `docs/libraries.md`. |
| `test/` | `node:test` suites: core engine, identity (with mock LDAP, OIDC and SAML servers), end-to-end API. |
| `deploy/` | Install scripts for a Windows or Linux service, the systemd unit, and the Helm chart. |
| `scripts/` | Guided setup (`setup.mjs`), the translation check, and `validate.mjs`, which checks methodologies and library packs. |

## Translations

Every text shown to people exists in English and French. Write texts in English wrapped in `t('…')` (browser and shared code) or as `HttpError` / `L('…')` messages (server), and add the French version to `src/core/locales/fr/`. `docs/i18n.md` explains the rules; `node scripts/i18n-check.mjs` lists anything missing, and `npm test` fails until it is complete.

## Workflow

```sh
npm test          # must pass
npm start         # http://localhost:4380
```

Use a separate data folder while developing: `CYPHER_RISK_DATA=./data-dev npm start`.

Please describe in your pull request what you changed, why, and how you tested it. Methodology contributions should cite their public sources. Run `node scripts/validate.mjs` on a methodology or a library pack before you propose it.

By contributing you agree that your contribution is licensed under GPL-3.0-or-later.
