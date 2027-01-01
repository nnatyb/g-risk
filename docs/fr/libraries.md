*[English](../libraries.md) · Français*

# Extensions de bibliothèque

Une extension est un fichier JSON qui ajoute à CYPHER-Risk des référentiels, des scénarios de risque, des mesures ou des faiblesses, sans toucher au code. Quatre sont fournies dans le dossier `libraries/` : ISO/IEC 27001 Annexe A, NIST CSF 2.0, CIS Controls v8 et le guide d’hygiène de l’ANSSI.

## Ajouter la vôtre

1. Écrivez le fichier, ou demandez le sien à un collègue.
2. Vérifiez-le : `node scripts/validate.mjs mon-extension.json`
3. Placez-le dans le dossier `libraries` de votre dossier de données (créez-le si besoin) et redémarrez CYPHER-Risk.

*Système et prérequis* liste les extensions utilisées et indique ce qui ne va pas dans un fichier illisible. Une extension ne remplace jamais un élément intégré : un identifiant déjà pris est ignoré.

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

Un texte est soit un texte simple, soit un texte par langue. Les `controls` d’un élément de référentiel sont les mesures qui y répondent : les vôtres, ou celles de CYPHER-Risk, dont les identifiants figurent dans les fichiers de la [bibliothèque de risques](risk-library.md), sous `src/core/kb/`.

| Liste | Obligatoire | Facultatif |
|---|---|---|
| `frameworks` | `id`, `name`, `groups` avec `name` et `items` (`id`, `title`) | `reference`, `note`, `controls` d’un élément |
| `scenarios` | `id`, `title`, `description`, `cat`, `likelihood` et `impact` (1 à 5) | `cause`, `consequence`, `vulnerability`, `kri`, `source`, `threat`, `domains`, `controls` |
| `controls` | `id` commençant par une famille courte (`sec-`, `acme-`), `name`, `description`, `type`, `nature`, `strategy` | `guidance`, `evidence`, `effort` (1 à 3) |
| `weaknesses` | `id`, `title`, `description`, `severity` | `check`, `controls`, `types`, `platforms` |

La vérification indique les valeurs acceptées quand l’une d’elles est fausse.

## Droit d’auteur

Les textes de l’ISO, du CIS et d’autres normes sont protégés. Les extensions de CYPHER-Risk citent chaque élément par son numéro, avec un libellé court rédigé pour l’occasion. Faites de même dans une extension que vous partagez ; au sein de votre organisation, respectez la licence achetée.

## Partager une extension

Ouvrez une demande de fusion (pull request) qui ajoute le fichier à `libraries/`. `npm test` et les contrôles automatiques font la même vérification.
