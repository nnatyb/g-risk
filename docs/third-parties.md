*English · [Français](fr/third-parties.md)*

# Suppliers and other third parties

**Suppliers** in the menu is one directory for the whole organization. Each supplier is linked to the assets it provides and to its risks, so it appears in your registers, dashboard and reports without being entered twice.

## Start

- **You already have asset registers:** assets of the type *Supplier* are offered at the top of the page. Choose them and they join the directory with their links.
- **Starting from nothing:** *+ Add a supplier*, then **Choose assets…** on its page to say what it provides.

Risk managers and administrators add and delete suppliers. The person in charge of a supplier can edit it. Everyone else can ask for a supplier: see below.

## The tier

CYPHER-Risk works out one of four tiers and shows why. The highest line that applies counts.

| What it knows | Tier |
|---|---|
| Assets of the highest value rely on it, or you marked its function as critical | Critical |
| Assets of high value rely on it, or it holds confidential or sensitive data, or it has administrator or permanent access | Important |
| Assets of moderate value rely on it, or it holds internal information, or it has limited access | Moderate |
| None of these | Minor |

- **Raised to Critical:** assets of high value rely on it and it is very hard to replace, or it holds sensitive data and has administrator access.
- **Lowered to Important:** it would be Critical, but can be replaced in a few weeks. This never applies to a function you marked as critical.

*Set another tier…* replaces the calculated one, with a reason. The page then says so, and warns you if the calculation changes later.

These rules are CYPHER-Risk's own. They are not taken from a regulation: check them against the ones that apply to you.

## If it fails

The map on the page of a supplier follows the dependencies between your assets. It shows the services and data that would stop, the risks tied to the supplier, and whether you are ready: exit plan, alternative, time to replace it, person in charge. When its risks are rated in money, it adds their expected yearly loss.

## From the request to the approval

The first card on the page of a supplier shows the four steps and what comes next.

1. **Request.** Any member uses *Ask for a supplier…* and answers a few questions. The supplier enters the directory as *Under consideration*, and risk managers are told.
2. **Questionnaire.** See the next section.
3. **Findings.** Each one has a severity, a person in charge and a due date.
4. **Decision.** A risk manager or administrator approves, approves with conditions or refuses, with a reason. An approval has an end date, three years away at most. Each condition becomes a finding. The supplier becomes *Active*, and the requester is told.

The person who asked does not decide, unless there is no other risk manager or administrator. The person in charge of a candidate cannot make it active without a decision. Risk managers can still add a supplier as active directly: a critical or important one then shows *Never approved*.

## The questionnaire

CYPHER-Risk has 34 questions in nine themes, in its own words. The tier sets how many are asked: a short set for minor suppliers, a standard one for moderate, the full one for critical and important. Questions about data are left out when the supplier holds none of yours. You can add your own.

**The supplier needs no account, and your server stays closed to the internet:**

1. Save the questionnaire as a web page or an Excel file, in the language of the supplier.
2. Send it yourself, by email for example. The page works without a connection and sends nothing. It holds your name, logo, message and questions, not the tier or your notes.
3. The supplier saves the answers and sends you the small file. *Load the answers…* reads it. A file made for another questionnaire is refused.

Some mail systems block web pages: send the Excel file instead. You can also enter the answers yourself during a call.

**Reviewing.** You can replace an answer with your own view and say why. The score weighs each question from 1 to 3: yes counts in full, partly for half, no and an empty answer for nothing. *Not applicable* is left out. When you complete the review, weak answers are proposed as findings and you choose which ones to keep.

**Certificates.** Record them on the page of the supplier, with their end date and file. A valid ISO/IEC 27001, ISO 22301, SOC 2 or insurance document answers the matching questions, which are then not asked. Check its scope: CYPHER-Risk does not read it.

These questions and weights are a starting point, not a recognized standard.

## What findings change in your risks

Each question is tied to controls of the library. When a risk linked to the supplier counts on a control the supplier does not have, the page shows the risk and its level without that control. *Update the risk…* can set this residual level and add an action to the treatment plan. Nothing changes until you confirm, and the owner of the risk is told when the review is completed.

A finding no risk covers yet can become a risk: open it and use *Turn it into a risk*.

Closing a finding does not lower the risk again by itself: review its residual level.

## Contracts

Record the dates, the notice period, the cost and seven clauses to check. For a contract that renews by itself, the date that counts is the last day to give notice. The person in charge gets a reminder before it, and before each review, the end of an approval or certificate, and the due date of a finding. Late answers are recalled too.

Reviews follow the tier: every 12 months for critical and important suppliers, 24 for moderate and 36 for minor ones.

## Following a supplier

**Incidents.** Record what happened, how serious it was, when it started and when the supplier told you. A serious incident is announced to the person in charge and to the owners of the risks tied to the supplier. What the supplier has to fix becomes a finding, tied to the controls that kind of incident puts in doubt, so its effect on your risks shows as described above.

**Service levels.** Enter what the contract promises, *at least 99.9 %* for example, then the values as they come. A monitoring tool can send them through the [programming interface](api.md).

**When to assess again.** The yearly date is not the only reason. The page of a supplier says *Time to look at this supplier again*, and the person in charge gets a reminder, when one of these happened since the last completed questionnaire, review or decision:

- a serious incident, or a medium one at a critical or important supplier;
- a certificate that expired;
- a tier that became more critical;
- a service level missed twice in a row;
- a new subcontractor the supplier cannot work without;
- a vulnerability used by attackers, found on one of its assets that is linked to a risk.

Completing a questionnaire, a review or a decision clears the message.

## Hidden dependencies

Record the subcontractors of each supplier, and tick those it cannot work without. **What they have in common**, on the page of the suppliers, then shows:

- **Companies behind several suppliers:** a shared subcontractor or parent company, or one of your suppliers that also works for another one, with the services and risks concerned. The map shows what would fail together.
- **Countries:** where several suppliers have their head office, run the service or store data.

*Example Hosting Ltd* and *EXAMPLE HOSTING* count as one company. Two names for one country do not: write countries the same way everywhere. The page only counts the suppliers you can see.

## Leaving a supplier

- **Before:** *Record a test…* keeps the date and result of each test of the exit plan. The plan counts as tested only if the last one worked. After two years, CYPHER-Risk asks a critical supplier for a new one.
- **When you decide to leave:** *Leave this supplier…* asks for the last day and prepares up to 11 steps with their dates, from the notice to the written proof that your data was deleted. Steps about data or access are left out when the supplier has none. Each step can have a person in charge, who gets reminders and can report on it.
- **At the end:** a supplier being replaced cannot be ended while a step is still to do. Mark a step as *Not needed* if it does not apply.

## Where suppliers appear

- **On a risk:** the suppliers of its assets, and those you add with *Choose suppliers…*.
- **On an asset:** the supplier that provides it.
- **On the dashboard:** six widgets, seven key figures and the ready-made *Third parties* dashboard. Click a supplier in *Dependence on suppliers* to filter everything else.
- **In reports:** a *Third parties* chapter and a sentence in the summary, as soon as a register has a supplier. It covers approvals, scores, open findings, the incidents of the last 12 months, hidden dependencies and suppliers being replaced. The Excel report has sheets for suppliers, incidents, subcontractors, hidden dependencies and findings. A frozen version keeps the suppliers as they were.
- **Elsewhere:** the event log, the CSV export, the backup and the [programming interface](api.md).

## Who sees what

You see a supplier when you are in charge of it, of one of its findings or of an exit step, added or requested it, or can open a register it is linked to. Risk managers also see those with a request or a decision. On its page you see only the assets and risks of registers shared with you. If others count in its tier, the page says so without naming them. Administrators and auditors see everything.

Contracts, questionnaires, findings, incidents, subcontractors, certificates, notes and contacts are visible to everyone who sees the supplier.

## Not there yet

A register of information in the DORA format. CYPHER-Risk does not look up suppliers on the internet.
