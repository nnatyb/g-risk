*English · [Français](fr/risk-library.md)*

# Risk library and guided assistance

CYPHER-Risk comes with a knowledge base of **178 risk scenarios** in **18 categories** and **137 treatment controls**. It is built from the practices that recognized standards and methods describe: ISO 31000, ISO/IEC 27001, 27002 and 27005, NIST SP 800-30 and the Cybersecurity Framework, EBIOS Risk Manager, MEHARI, OCTAVE, FAIR, COSO ERM, ISO 22301, ISO 45001, ISO 14001 and ISO 9001, among others. The texts are CYPHER-Risk's own wording; standards are cited by their identifiers only. Everything works offline and needs no AI.

The library helps at every step: identifying risks, writing them, rating them, choosing controls, following the actions and monitoring the register.

## 1. The library

Open **Risk library** in the sidebar. Long lists are shown in pages: choose how many items per page (10, 25, 50 or 100), then use the page buttons, or type a page number.

- **Risk scenarios.** Filter by text, category, sector and methodology. Each scenario has a description, cause, consequence, the vulnerability it exploits, the kind of risk source, a typical likelihood and impact, an indicator to watch and 3 to 7 proposed controls. Select scenarios and use **Add selected to a register…** to create draft risks from them.
- **Controls.** Filter by family, type (preventive, detective, corrective, recovery, directive, deterrent, compensating), effect (lowers the likelihood, limits the impact, transfers the risk, avoids it) and framework. Each control says how to start and which evidence an auditor would ask for.
- **Identification guide.** The steps of a good identification workshop, the questions to ask for each category, and each sector's key categories and usual standards.

Each methodology page also has a **Sample risks** card: the classic examples of the method and other scenarios from the categories it covers.

### Categories

Strategic · Operations & processes · Financial · Legal & compliance · Cyber & information security · Data protection & privacy · Technology & IT operations · Third parties & supply chain · People & culture · Health, safety & environment · Physical security & assets · Fraud & misconduct · Reputation & stakeholders · Projects & change · Business continuity & crisis · Product & service quality · ESG & climate · Artificial intelligence.

### Sectors

Any organization, banking and insurance, healthcare and life sciences, industry and manufacturing, energy and utilities, public sector, retail and e-commerce, technology and software, education and research, transport and logistics. A register's sector (in **Settings**, up to five) decides which scenarios and controls come first and which categories count as key for coverage.

## 2. Identify risks: the workshop

In a register, **✦ Identify risks** opens a workshop:

1. Choose the sector.
2. **Suggested for you** lists the scenarios most relevant to your sector, methodology and asset types, with the reason for each.
3. Go category by category. Key categories in your sector have a ★. Each category shows the questions to ask, then the matching scenarios. Scenarios already in the register are marked.
4. Tick the scenarios that apply. Add the risks the group raised in their own words under **Your own risks in this category**.
5. Keep **Use typical ratings as a starting point** ticked to rate each new risk from the scenario, or untick it to rate them yourselves.
6. **Create the selected risks.** They are created at the identification stage, with the methodology's fields filled from the scenario (threat, source, criteria, cause, consequence, origin…) and linked to it. Duplicates (same scenario, or a very similar title) are skipped.

## 3. On the risk page

- **Category** and **📚 From the risk library…**: find a scenario matching the title and reuse its details. Only empty fields are filled.
- **✦ Assistant** (on the right): the next steps for this risk, from identification to monitoring, by priority. Most come with a button that does the step. For example:
  - the title is vague, or it matches a library scenario;
  - no owner, category, causes or consequences;
  - the risk is not rated, or it is above appetite with no decision;
  - the risk is accepted above appetite without justification;
  - actions have no owner or due date, or are overdue;
  - the residual risk is not rated, is above appetite, or is higher than the inherent risk;
  - a likely duplicate in the register;
  - the review date is missing or past, with the review interval for this level;
  - the indicator to watch.
- **Treatment.**
  - **Proposed controls** are ranked for this risk: the scenario's own controls first, then those used against similar risks, those common in the category, those that fit the decision and those specific to your sector. Each says why it is proposed.
  - **Add** turns a control into a treatment action. If no decision has been made yet, it is set from the controls' effect.
  - **Treatment actions** each have a title, owner, due date and status (planned, in progress, done, cancelled). Use **+ Own action** for actions that are not in the library.
- **Residual risk.** **Estimate from the actions** lowers the inherent ratings as if the planned actions were in place and effective. Each action counts once: likelihood (or vulnerability, or control strength, where the methodology rates them) for preventive and deterrent controls; detection, where it is rated, for detective ones; impact for corrective and recovery ones. Insurance and other transfers lower only financial losses. Policies, training and detection count for half. Cancelled actions are ignored. It is a starting point: review each rating.

## 4. Follow the register

The register overview has three cards:

- **Register health**: the share of open risks that are owned, assessed, decided when above appetite, and have no overdue action or review. It also lists the checks that need attention. Click one to see those risks.
- **Coverage by category**: how many risks each category has, with your sector's key categories marked, and the gaps.
- **Risks to consider**: scenarios from the categories you have not covered, or common in your sector, that you can add in one click.

The risk list can be filtered by category. It shows each risk's category and how many of its actions are done. The mind map flags overdue actions.

## 5. Reports, exports and backups

- The report's treatment plan lists the actions of each risk.
- A new section, **4.4 Coverage and follow-up**, shows the sector, the register health, the coverage by category and the checks.
- The CSV export has a Category column and a Treatment actions column.
- Backups keep the sectors, categories, scenario links and actions.

## 6. For administrators

The knowledge base is plain JavaScript in `src/core/kb/`:

| File | Contents |
| --- | --- |
| `taxonomy.js` | Categories with their questions, sectors, risk sources, control types and treatment strategies |
| `controls.js` | The controls |
| `scenarios-it.js`, `scenarios-enterprise.js`, `scenarios-operations.js` | The scenarios |
| `index.js` | Matching, ranking, filling a risk from a scenario, control proposals, advice and register insights |

French texts are in `src/core/locales/fr/kb-*.js`. `node --test test/kb.test.js` checks that every reference is valid and every text is translated.
