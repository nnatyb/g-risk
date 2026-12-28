# Methodology file format

Each built-in methodology is a JSON file in `methodologies/`. Custom methodologies use the same format and are stored in the database. CYPHER-Risk validates every methodology when it starts and before saving one (`src/core/validate.js`).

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
    "scoring":    { "model": "product" | "weighted_sum" | "matrix" | "fair" | "lda", "params": { … } },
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
- `prompts` (optional, `select` only): one question per option, in the same order. The register then offers a guided checklist that walks through them. Only the first such field is used.
- `fill` (optional) lets CYPHER-Risk fill the field when risks are created from an asset register: `asset` (names of the risk's assets), `primaryAsset` (the primary assets, found through dependencies when the risk is on supporting assets), `supportingAsset`, `assetType` or `threat`. For a `select` field, the value is used only if it matches an option. See [assets.md](assets.md).

## Factors

These are what gets rated.

**Ordinal factor.** A scale of levels:

```json
{ "id": "likelihood", "label": "Likelihood", "role": "likelihood",
  "scale": { "type": "ordinal", "levels": [{ "value": 1, "label": "Rare", "description": "…" }, …] } }
```

- **Dimensions:** rate the factor on several aspects, for example financial and reputation. Add `"dimensions": [{ "id": "financial", "label": "Financial", "weight": 1 }]` and `"aggregation": "max" | "min" | "avg" | "weighted_sum"`. In a weighted sum, aspects left empty count at the lowest level, and the risk page says so.
- **Informational factors:** `"inScore": false` keeps a factor in the form and reports but out of the score. MEHARI's security-service levels use this.
- **`role`:** `likelihood` and `impact` tell CYPHER-Risk which factors form the heat-map axes and the matrix rows and columns.

- **Modifiers:** `"effect": "modifier"` makes a factor adjust the score instead of being part of it. Each level needs a positive `multiplier`: the score is multiplied by it (for `lda`, the loss frequency is). Modifiers are optional for the user: one left blank changes nothing, and the result says that it was counted as neutral. They do not count in the maximum score, and are not plotted on heat maps. Not available with `fair`.
- **`vulnerability` role:** with the `product` model, a third ordinal factor with this role gives a heat map whose likelihood axis is likelihood × vulnerability. MONARC uses this.

**Range factor (FAIR, loss distribution).** An estimate with a minimum, most likely and maximum value:

```json
{ "id": "tef", "label": "Threat event frequency", "role": "tef", "scale": { "type": "range", "unit": "per_year" } }
```

FAIR roles: `tef` (events per year), `vulnerability` (probability 0–1), `primary_loss` (currency), and optionally `secondary_probability` and `secondary_loss`. Secondary loss needs both: once one is filled in, the result waits for the other.

## Scoring models

| Model | Score | Requirements |
|---|---|---|
| `product` | Product of the scored factors. | Ordinal factors. |
| `weighted_sum` | Σ weight × value, using each factor's `weight` (default 1). | Ordinal factors. |
| `matrix` | Product, then the level is read from `params.matrix[likelihoodIndex][impactIndex]`. Rows run from the lowest likelihood to the highest, columns from the lowest impact to the highest; each cell is a level `id`. | A `likelihood` and an `impact` factor. The matrix dimensions must equal their numbers of levels. When the impact is a weighted sum, add `params.columns` with the score where each column starts, such as `[0, 16, 30]`. |
| `fair` | Monte Carlo simulation of annual loss. Each estimate follows a PERT distribution; event counts follow a Poisson distribution. | FAIR range factors, levels with `"basis": "currency"`. |
| `lda` | Simulation of yearly loss. Frequency follows a PERT then a Poisson distribution; each loss is lognormal, with the most likely value as its median and the range covering 90% of losses (5% fall under the minimum, 5% above the maximum). The minimum must be above 0. Modifiers multiply the frequency. | Range factors with the roles `loss_frequency` and `loss_severity`, levels with `"basis": "currency"`. |

FAIR and `lda` `params`:

- `iterations`: default 5000 (`lda`: 20000).
- The expected loss (`mean`) is calculated exactly from the estimates, not read from the simulation, so it does not vary with the number of iterations.
- `currency`: a three-letter code such as `"EUR"` or `"XAF"`, default `"USD"`. Each register can choose its own, with its own thresholds.
- `bandStat`: the statistic compared with the levels. One of `mean`, `p50`, `p90`, `p95` (`lda`: also `p999`, `unexpected`).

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
- **`escalations`:** force at least a given level whatever the score. Add `"and": [{ "factor": "occurrence", "gte": 4 }]` when other factors must be reached too. For example, in FMEA a severity of 9 or more is at least "high" once occurrence reaches 4.

## Selection-guide profile (`fit`)

For each question in `src/core/recommend.js`, give a score from 0 (poor fit) to 3 (excellent) for every answer:

```json
"fit": { "domain": { "enterprise": 1, "cyber": 3, … }, "quant": { "yes": 1, "unsure": 2, "no": 3 }, … }
```

## Adding a methodology

1. Copy a similar file in `methodologies/` and edit it.
2. Run `npm test`. The core tests validate every built-in file.
3. In your contribution, cite the public sources the methodology is based on.
