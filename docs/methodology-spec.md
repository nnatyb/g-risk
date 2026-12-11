# Methodology file format

Each built-in methodology is a JSON file in `methodologies/`. Custom methodologies use the same format and are stored in the database. G-Risk validates every methodology when it starts and before saving one (`src/core/validate.js`).

A methodology has general information plus **seven components**. The composer can take each component, and individual fields and factors, from different methodologies.

```jsonc
{
  "id": "iso-27005",                 // lowercase, unique
  "name": "ISO/IEC 27005:2022",
  "version": "1.0.0",
  "reference": "Full title of the standard or source",
  "summary": "One or two sentences shown in the library.",
  "tags": ["cyber", "qualitative"],
  "strengths": ["…"], "limitations": ["…"],
  "fit": { … },                      // selection-guide profile (built-ins only), see below
  "components": {
    "process":    { "phases": [{ "id": "identify", "name": "Risk identification", "description": "…" }] },
    "fields":     [ … ],
    "factors":    [ … ],
    "scoring":    { "model": "product" | "weighted_sum" | "matrix" | "fair", "params": { … } },
    "levels":     { "basis": "normalized" | "currency", "appetite": "medium", "bands": [ … ], "escalations": [ … ] },
    "treatment":  { "options": [{ "id": "reduce", "label": "Reduce", "description": "…" }] },
    "monitoring": { "practices": ["Review high risks quarterly", "…"] }
  },
  "provenance": { … }, "basedOn": [ … ]   // custom methodologies only: where each part came from
}
```

## Fields

These describe a risk. Each field is shown in the risk form and in the reports.

```json
{ "id": "asset", "label": "Asset", "type": "text", "required": false, "help": "Shown under the input" }
```

- `type` is one of `text`, `textarea`, `select`, `number`, `date`.
- `select` fields also need `"options": ["A", "B"]`.
- `fill` (optional) lets G-Risk fill the field when risks are created from an asset register: `asset` (names of the risk's assets), `primaryAsset` (the primary assets, found through dependencies when the risk is on supporting assets), `supportingAsset`, `assetType` or `threat`. For a `select` field, the value is used only if it matches an option. See [assets.md](assets.md).

## Factors

These are what gets rated.

**Ordinal factor.** A scale of levels:

```json
{ "id": "likelihood", "label": "Likelihood", "role": "likelihood",
  "scale": { "type": "ordinal", "levels": [{ "value": 1, "label": "Rare", "description": "…" }, …] } }
```

- **Dimensions:** rate the factor on several aspects, for example financial and reputation. Add `"dimensions": [{ "id": "financial", "label": "Financial", "weight": 1 }]` and `"aggregation": "max" | "avg" | "weighted_sum"`.
- **Informational factors:** `"inScore": false` keeps a factor in the form and reports but out of the score. MEHARI's security-service levels use this.
- **`role`:** `likelihood` and `impact` tell G-Risk which factors form the heat-map axes and the matrix rows and columns.

**Range factor (FAIR).** An estimate with a minimum, most likely and maximum value:

```json
{ "id": "tef", "label": "Threat event frequency", "role": "tef", "scale": { "type": "range", "unit": "per_year" } }
```

FAIR roles: `tef` (events per year), `vulnerability` (probability 0–1), `primary_loss` (currency), and optionally `secondary_probability` and `secondary_loss`.

## Scoring models

| Model | Score | Requirements |
|---|---|---|
| `product` | Product of the scored factors. | Ordinal factors. |
| `weighted_sum` | Σ weight × value, using each factor's `weight` (default 1). | Ordinal factors. |
| `matrix` | Product, then the level is read from `params.matrix[likelihoodIndex][impactIndex]`. Rows run from the lowest likelihood to the highest, columns from the lowest impact to the highest; each cell is a level `id`. | A `likelihood` and an `impact` factor. The matrix dimensions must equal their numbers of levels. |
| `fair` | Monte Carlo simulation of annual loss. Each estimate follows a PERT distribution; event counts follow a Poisson distribution. | FAIR range factors, levels with `"basis": "currency"`. |

FAIR `params`:

- `iterations`: default 5000.
- `currency`: default `"USD"`.
- `bandStat`: the statistic compared with the levels. One of `mean`, `p50`, `p90`, `p95`.

## Levels

```json
{ "basis": "normalized", "appetite": "medium",
  "bands": [{ "id": "low", "label": "Low", "min": 0, "color": "#2e7d32", "action": "Accept and monitor", "reviewDays": 365 }, …],
  "escalations": [{ "factor": "severity", "gte": 9, "minBand": "high" }] }
```

- **`min` thresholds:**
  - With `normalized`, a threshold is a share of the maximum score, from 0 to 1. For example, on a 5×5 product scale, 0.4 means a score of 10 or more.
  - With `currency`, a threshold is an annualized loss amount.
- **`appetite`:** the highest acceptable level. Risks above it are flagged on dashboards, task lists and mind maps.
- **`escalations`:** force at least a given level whatever the score. For example, in FMEA any severity of 9 or more is at least "high".

## Selection-guide profile (`fit`)

For each question in `src/core/recommend.js`, give a score from 0 (poor fit) to 3 (excellent) for every answer:

```json
"fit": { "domain": { "enterprise": 1, "cyber": 3, … }, "quant": { "yes": 1, "unsure": 2, "no": 3 }, … }
```

## Adding a methodology

1. Copy a similar file in `methodologies/` and edit it.
2. Run `npm test`. The core tests validate every built-in file.
3. In your contribution, cite the public sources the methodology is based on.
