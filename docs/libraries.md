*English · [Français](fr/libraries.md)*

# Library packs

A pack is one JSON file that adds frameworks, risk scenarios, controls or weaknesses to CYPHER-Risk, without touching the code. Four packs come with it, in the `libraries/` folder: ISO/IEC 27001 Annex A, NIST CSF 2.0, CIS Controls v8 and the ANSSI hygiene guide.

## Add your own

1. Write the file, or ask a colleague for theirs.
2. Check it: `node scripts/validate.mjs my-pack.json`
3. Put it in the `libraries` folder of your data folder (create the folder if needed) and restart CYPHER-Risk.

*System & requirements* lists the packs in use and says what is wrong with a file it could not read. A pack never replaces something built in: an identifier that already exists is skipped.

## Format

```json
{
  "format": "cypher-risk-library/1",
  "id": "acme-policy",
  "name": { "en": "ACME security policy", "fr": "Politique de sécurité ACME" },
  "version": "1.0.0",
  "frameworks": [{
    "id": "acme-policy",
    "name": "ACME security policy",
    "reference": "ACME POL-01, 2026",
    "groups": [{
      "name": { "en": "Access", "fr": "Accès" },
      "items": [
        { "id": "A-1", "title": { "en": "Two-step sign-in everywhere", "fr": "Double authentification partout" }, "controls": ["acme-badge"] }
      ]
    }]
  }],
  "controls": [{
    "id": "acme-badge",
    "name": "Badge and PIN",
    "description": "Doors of the data center open with a badge and a PIN.",
    "type": "preventive", "nature": "physical", "strategy": ["likelihood"], "effort": 2
  }]
}
```

A text is either a plain text, or one text per language. `controls` of a framework item are the controls that answer it: yours, or those of CYPHER-Risk, whose identifiers appear in the [risk library](risk-library.md) files under `src/core/kb/`.

| List | Required | Optional |
|---|---|---|
| `frameworks` | `id`, `name`, `groups` with `name` and `items` (`id`, `title`) | `reference`, `note`, `controls` of an item |
| `scenarios` | `id`, `title`, `description`, `cat`, `likelihood` and `impact` (1 to 5) | `cause`, `consequence`, `vulnerability`, `kri`, `source`, `threat`, `domains`, `controls` |
| `controls` | `id` starting with a short family (`sec-`, `acme-`), `name`, `description`, `type`, `nature`, `strategy` | `guidance`, `evidence`, `effort` (1 to 3) |
| `weaknesses` | `id`, `title`, `description`, `severity` | `check`, `controls`, `types`, `platforms` |

The check names the accepted values when one is wrong.

## Copyright

The texts of ISO, CIS and other standards are protected. The packs of CYPHER-Risk cite each item by its number, with a short label of its own. Do the same in a pack you share; inside your organization, follow the license you bought.

## Share a pack

Open a pull request that adds the file to `libraries/`. `npm test` and the automated checks run the same validation.
