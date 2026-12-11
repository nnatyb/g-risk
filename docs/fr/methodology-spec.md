*[English](../methodology-spec.md) · Français*

# Format des fichiers de méthodologie

Chaque méthodologie intégrée est un fichier JSON du dossier `methodologies/`. Les méthodologies personnalisées utilisent le même format et sont stockées dans la base de données. G-Risk valide chaque méthodologie au démarrage et avant d'en enregistrer une (`src/core/validate.js`).

Une méthodologie comprend des informations générales et **sept composants**. Le compositeur peut prendre chaque composant, ainsi que des champs et des facteurs individuels, dans des méthodologies différentes.

```jsonc
{
  "id": "iso-27005",                 // minuscules, unique
  "name": "ISO/IEC 27005:2022",
  "version": "1.0.0",
  "reference": "Titre complet de la norme ou de la source",
  "summary": "Une ou deux phrases affichées dans la bibliothèque.",
  "tags": ["cyber", "qualitative"],
  "strengths": ["…"], "limitations": ["…"],
  "fit": { … },                      // profil du guide de sélection (méthodologies intégrées uniquement), voir ci-dessous
  "components": {
    "process":    { "phases": [{ "id": "identify", "name": "Risk identification", "description": "…" }] },
    "fields":     [ … ],
    "factors":    [ … ],
    "scoring":    { "model": "product" | "weighted_sum" | "matrix" | "fair", "params": { … } },
    "levels":     { "basis": "normalized" | "currency", "appetite": "medium", "bands": [ … ], "escalations": [ … ] },
    "treatment":  { "options": [{ "id": "reduce", "label": "Reduce", "description": "…" }] },
    "monitoring": { "practices": ["Review high risks quarterly", "…"] }
  },
  "provenance": { … }, "basedOn": [ … ]   // méthodologies personnalisées uniquement : l'origine de chaque élément
}
```

## Champs (`fields`)

Ils décrivent un risque. Chaque champ apparaît dans le formulaire du risque et dans les rapports.

```json
{ "id": "asset", "label": "Asset", "type": "text", "required": false, "help": "Shown under the input" }
```

- `type` vaut `text`, `textarea`, `select`, `number` ou `date`.
- Les champs `select` nécessitent aussi `"options": ["A", "B"]`.
- `fill` (facultatif) permet à G-Risk de remplir le champ quand des risques sont créés à partir d'un registre des actifs : `asset` (noms des actifs du risque), `primaryAsset` (les actifs primaires, retrouvés par les dépendances quand le risque porte sur des actifs supports), `supportingAsset`, `assetType` ou `threat`. Pour un champ `select`, la valeur n'est utilisée que si elle correspond à une option. Voir [assets.md](assets.md).

## Facteurs (`factors`)

Ce sont les éléments que l'on cote.

**Facteur ordinal.** Une échelle de niveaux :

```json
{ "id": "likelihood", "label": "Likelihood", "role": "likelihood",
  "scale": { "type": "ordinal", "levels": [{ "value": 1, "label": "Rare", "description": "…" }, …] } }
```

- **Dimensions :** cotez le facteur selon plusieurs aspects, par exemple financier et réputation. Ajoutez `"dimensions": [{ "id": "financial", "label": "Financial", "weight": 1 }]` et `"aggregation": "max" | "avg" | "weighted_sum"`.
- **Facteurs informatifs :** `"inScore": false` conserve un facteur dans le formulaire et les rapports, mais l'exclut de la cotation. Les niveaux des services de sécurité de MEHARI l'utilisent.
- **`role` :** `likelihood` et `impact` indiquent à G-Risk quels facteurs forment les axes de la matrice de risques (carte de chaleur) ainsi que les lignes et les colonnes de la matrice.

**Facteur de plage (FAIR).** Une estimation avec une valeur minimale, une valeur la plus probable et une valeur maximale :

```json
{ "id": "tef", "label": "Threat event frequency", "role": "tef", "scale": { "type": "range", "unit": "per_year" } }
```

Rôles FAIR : `tef` (événements par an), `vulnerability` (probabilité de 0 à 1), `primary_loss` (devise), et éventuellement `secondary_probability` et `secondary_loss`.

## Modèles de cotation

| Modèle | Score | Prérequis |
|---|---|---|
| `product` | Produit des facteurs cotés. | Facteurs ordinaux. |
| `weighted_sum` | Σ poids × valeur, en utilisant le `weight` de chaque facteur (1 par défaut). | Facteurs ordinaux. |
| `matrix` | Produit, puis le niveau est lu dans `params.matrix[likelihoodIndex][impactIndex]`. Les lignes vont de la vraisemblance la plus faible à la plus élevée, les colonnes de l'impact le plus faible au plus élevé ; chaque cellule est un `id` de niveau. | Un facteur `likelihood` et un facteur `impact`. Les dimensions de la matrice doivent être égales à leur nombre de niveaux. |
| `fair` | Simulation de Monte-Carlo de la perte annuelle. Chaque estimation suit une loi PERT ; le nombre d'événements suit une loi de Poisson. | Facteurs de plage FAIR, niveaux avec `"basis": "currency"`. |

`params` pour FAIR :

- `iterations` : 5000 par défaut.
- `currency` : `"USD"` par défaut.
- `bandStat` : la statistique comparée aux niveaux. L'une de `mean`, `p50`, `p90`, `p95`.

## Niveaux (`levels`)

```json
{ "basis": "normalized", "appetite": "medium",
  "bands": [{ "id": "low", "label": "Low", "min": 0, "color": "#2e7d32", "action": "Accept and monitor", "reviewDays": 365 }, …],
  "escalations": [{ "factor": "severity", "gte": 9, "minBand": "high" }] }
```

- **Seuils `min` :**
  - Avec `normalized`, un seuil est une part du score maximal, de 0 à 1. Par exemple, sur une échelle produit 5×5, 0,4 correspond à un score de 10 ou plus.
  - Avec `currency`, un seuil est un montant de perte annualisée.
- **`appetite` :** le niveau le plus élevé acceptable (appétence pour le risque). Les risques au-dessus sont signalés dans les tableaux de bord, les listes de tâches et les cartes mentales.
- **`escalations` :** imposent au moins un niveau donné quel que soit le score. Par exemple, dans l'AMDEC (FMEA), toute gravité de 9 ou plus est au moins « high ».

## Profil du guide de sélection (`fit`)

Pour chaque question de `src/core/recommend.js`, attribuez une note de 0 (mauvaise adéquation) à 3 (excellente adéquation) à chaque réponse :

```json
"fit": { "domain": { "enterprise": 1, "cyber": 3, … }, "quant": { "yes": 1, "unsure": 2, "no": 3 }, … }
```

## Ajouter une méthodologie

1. Copiez un fichier similaire de `methodologies/` et modifiez-le.
2. Exécutez `npm test`. Les tests du cœur valident chaque fichier intégré.
3. Dans votre contribution, citez les sources publiques sur lesquelles la méthodologie s'appuie.
