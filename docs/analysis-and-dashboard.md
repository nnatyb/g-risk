*English · [Français](fr/analysis-and-dashboard.md)*

# Analysis map and dashboard

## 1. The analysis map of a risk

On a risk, **Build the analysis map** opens a full-screen map that links **assets → vulnerabilities → threats → consequences**. It lists what the knowledge base knows for this risk:

| Column | Where the items come from |
|---|---|
| Assets | The linked asset register. Without one, the kinds of assets this risk usually affects. |
| Vulnerabilities | Known vulnerabilities of the linked assets, the usual weaknesses of their type and platform, and the causes named by library scenarios. |
| Threats | Security threats that use those weaknesses, and events from library scenarios of the same category. |
| Consequences | 29 consequences in eight impact areas. |

### Step 1: Map

- Click an item to select it. **✦ Suggest a path** selects what usually goes with the risk; correct it to fit your environment.
- Point at an item to see what it is linked to. **ⓘ** shows its details, the controls that treat it, and the other risks where it is selected. You can note why it applies.
- Add your own items at the bottom of each column.
- The panel on the right says what is missing for a complete path.

### Step 2: Assess

Ratings are proposed from the selection, with the reasons. Likelihood comes from the severity and number of vulnerabilities, and is highest when one is already exploited by attackers. Impact comes from the consequences and the value of the assets. A star marks the proposal, and you decide. Range estimates (FAIR) and factors other than likelihood and impact are left to you.

### Step 3: Treat

- The treatment options of your methodology are compared side by side, with the estimated risk after treatment and the one that fits best.
- Controls come as ready-made selections, which you can change:
  - **Quick wins**: easy measures to start now;
  - **Balanced**: few controls that together cover the selection;
  - **Strong**: every item covered twice where possible.
- Each control says what it acts on, and whether another risk already plans it.
- The panel on the right shows the estimated effect and what is still not covered.

**Include and send to treatment** writes the result into the risk and saves it:

- the assets, descriptions, ratings and confirmed vulnerabilities;
- the decision, the actions and, if ticked, the estimated residual risk;
- the status and the process stage.

Text you wrote yourself is kept. You can reopen the map at any time: lines it added before are replaced, not repeated.

The estimates are a starting point to review, not a measurement.

### Working together

The selection is shared live with everyone who can open the register.

| Role | Can |
|---|---|
| People who may edit the risk | Select, note, include in the risk |
| Contributors | Propose items, vote |
| Viewers | Vote 👍 |

**Ask colleagues…** notifies the people you choose, with a link to the map.

## 2. Links between risks

The risk page lists **related risks**: those sharing assets, vulnerabilities, threats or controls. A control planned for several risks is marked *Also in R-…*, so you plan it once. The mind map and the report include the analysis.

## 3. The dashboard

**Customize** on the home page lets each person arrange their own dashboard. Widgets can be added, dragged by their title or moved with the arrows, resized, edited (title, register, period, number of items) and removed. Changes are saved as you go.

There are 30 widgets: key figures, suppliers to look at, dependence on suppliers, supplier contracts, supplier findings, supplier incidents, hidden dependencies, heat map, risks by level, risks on the common scale, yearly loss exposure, trend, categories, threats, highest risks, my work, treatment actions, reviews, workload by owner, exposed assets, shared controls, vulnerabilities to review, asset platforms, security events (administrators), indicators, compliance, registers, recent activity, mind map and note.

- **Start from a ready-made dashboard.** *Ready-made dashboards…* proposes a general one, one for the board and management, one for third parties, and one for day-to-day work.
- **Click to filter.** A level, category, threat, owner, asset, control, register or heat map cell filters all the other widgets. Filters combine, and appear at the top.
- **Compare methods.** *Risks on the common scale* puts every register on one five-level scale. By default the lowest level of a method is 1, its highest 5, and the others are spread evenly. Administrators can place each level differently in *Administration → Currency & comparison*. The scale compares what each method calls high; it does not make the methods equivalent.
- **Add up the money.** *Yearly loss exposure* sums the expected yearly loss of the open risks rated in money, in the currency of the organization, with the exchange rates administrators enter. What has no rate is listed apart, not guessed.
- **Update in place.** The status of an action can be changed from the dashboard by its owner or people who may edit the risk. The risk owner is told when an action is finished.
- **Live.** Changes made by colleagues appear without reloading.
- **Trend.** CYPHER-Risk keeps one record a day for each register, starting with this version.
- **A common start.** Administrators and risk managers can make their arrangement the default for people who have not made their own. Everyone still sees only the registers shared with them.

Backups include the analysis maps. They do not include dashboard arrangements or the trend history; a copy of the data folder does.
