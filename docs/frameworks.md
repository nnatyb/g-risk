*English · [Français](fr/frameworks.md)*

# Choosing among the 18 methodologies

| What you need to cover | Methodologies |
|---|---|
| Cyber and information security | ISO/IEC 27005, EBIOS RM, MEHARI, NIST SP 800-30, OCTAVE Allegro, OCTAVE-S, MONARC |
| Application and system design | STRIDE / PASTA |
| Privacy and GDPR | CNIL PIA / GDPR DPIA |
| Artificial intelligence | NIST AI RMF / ISO/IEC 42001 |
| Risk in money | FAIR, Basel operational risk |
| Enterprise and strategy | ISO 31000, COSO ERM |
| Safety, quality and engineering | Bow-tie, FMEA, HAZOP |
| A quick start | Lightweight 3×3 |

Not sure? Open **Selection guide** and answer six questions. You can also combine parts of several methods with **Build your own**.

The rest of this page explains the six methods added in version 0.2 and where each rule comes from.

## Guided checklist

Four of these methods classify risks by category. Their registers have a **☑ Guided checklist** button: one plain question per category, sample risks to tick, and room for your own. The risks are created already classified, and each category shows how many risks it has, so you can see what nobody has looked at yet.

| Method | Categories |
|---|---|
| CNIL PIA | Illegitimate access, unwanted change, disappearance of personal data |
| STRIDE / PASTA | The six STRIDE threats |
| Basel operational risk | The seven loss event types |
| NIST AI RMF | The seven trustworthiness characteristics |

## CNIL PIA / GDPR DPIA

- **Score:** severity for people and likelihood, four levels each, looked up in a grid.
- **From the source:** the four steps, the three feared events and both scales.
- **CYPHER-Risk's choice:** the grid. CNIL asks for a risk map but leaves the acceptance line to you.
- **Remember:** the method does not say whether an assessment is mandatory (GDPR Article 35) or whether you must consult the authority (Article 36).

## STRIDE / PASTA

- **Score:** exploitability × impact × control strength (from ×0.5 for proven controls to ×1.25 for none).
- **From the source:** PASTA's seven stages and the STRIDE categories.
- **CYPHER-Risk's choice:** the scales and multipliers. Neither framework prescribes a score.

## MONARC

- **Score:** impact (0–4) × threat (0–4) × vulnerability (0–5). Up to 8 is acceptable; above 27 is high.
- **From the source:** the four stages, the formula, the scales and the thresholds of MONARC's blank model.
- **Heat map:** the threat × vulnerability products form one axis, as in MONARC.
- **Not included:** MONARC's separate operational risks (impact × probability).

## Basel operational risk

- **Score:** a simulation of 20,000 years. The number of losses follows a Poisson distribution and each loss a lognormal one fitted to your range: 5% of losses fall under your minimum and 5% above your maximum. Key risk indicators multiply the frequency (×0.8 to ×1.5).
- **Results:** expected yearly loss, 99.9% loss (one year in 1,000) and the unexpected loss between them.
- **From the source:** the seven event types of the Basel Framework, and the eight business lines of Basel II.
- **CYPHER-Risk's choice:** the indicator multipliers and the risk level thresholds.
- **Not for regulatory capital:** the Basel III standardised approach replaced internal models there. Use this for internal management and scenario analysis.

## HAZOP

- **Score:** likelihood × severity, five levels each. The most severe outcome is never rated under Medium.
- **Worksheet:** for each part of the process, combine a parameter (flow, pressure, temperature…) with a guide word (no, more, less, reverse…) to list the deviations to study.
- **From the source:** the approach and the guide words of IEC 61882.
- **CYPHER-Risk's choice:** the scales and the thresholds. The standard leaves them to the team.

## NIST AI RMF / ISO/IEC 42001

- **Score:** likelihood × highest harm (people, organization, ecosystem) × trustworthiness profile (×0.8 to ×1.5). The weakest characteristic counts.
- **From the source:** the four functions, the seven characteristics and the three groups that can be harmed.
- **CYPHER-Risk's choice:** the scales, multipliers and levels. The framework is voluntary and sets no score.

## Adjusting a method

Open a methodology and choose **Customize a copy** to change the risk levels and the appetite. Scales and multipliers are part of the methodology file: see [methodology-spec.md](methodology-spec.md).

## Sources

- CNIL: [PIA methodology](https://www.cnil.fr/sites/cnil/files/atoms/files/cnil-pia-1-en-methodology.pdf) and [knowledge bases](https://www.cnil.fr/sites/cnil/files/atoms/files/cnil-pia-3-en-knowledgebases.pdf), February 2018
- NC3 Luxembourg: [MONARC method guide](https://monarc.lu/documentation/method-guide)
- Basel Committee: [Finalising post-crisis reforms](https://www.bis.org/bcbs/publ/d424.pdf) and the [Basel Framework, chapter OPE25](https://www.bis.org/basel_framework/chapter/OPE/25.htm)
- NIST: [AI Risk Management Framework 1.0](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf)
- PASTA: [the seven stages](https://versprite.com/resources/blog/understanding-7-stages-pasta-threat-modeling/)

The texts in CYPHER-Risk are its own wording. These organizations have not reviewed or endorsed it.
