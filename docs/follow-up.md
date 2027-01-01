*English · [Français](fr/follow-up.md)*

# Compliance, follow-up and reporting

Everything below is in the tabs of a risk register.

## Compliance

1. Open **Compliance → Frameworks…** and tick what you follow: ISO/IEC 27001 Annex A, NIST CSF 2.0, CIS Controls v8 or the ANSSI hygiene guide. You can add your own: see [libraries.md](libraries.md).
2. CYPHER-Risk works out the state of each item from the treatment actions and control tests of the register:

| State | When |
|---|---|
| Implemented | The actions that apply its controls are done |
| Partly implemented | Some are done or in progress |
| Planned | Actions exist, none has started |
| Nothing planned | No action applies one of its controls |
| Not effective | A control failed its last test |
| Not applicable | You said so, with a justification |

3. Open an item to say whether it applies and why, to set the state yourself, or to attach evidence. Select several to answer them together.
4. **Statement of Applicability (Excel)** gives the document an ISO/IEC 27001 auditor asks for.

One control counts in every framework that uses it, so you test it and prove it once. The state is a help to prepare an audit, not a certification.

## Evidence

Attach files to a risk, an action, a control or a compliance item, up to 10 MB each. CYPHER-Risk keeps a fingerprint of each file and refuses to serve one that was changed on the disk.

A backup downloaded from *System & requirements* does not hold the files. Copy the data folder to keep them.

## Actions: cost and check

- **Cost:** give each action an amount, in the currency of the register or of the organization.
- **Check:** someone other than the person in charge confirms that a finished action works, or sends it back with what is missing.

## Simulation

Tick actions to see which levels they would change and what they cost. Enter a budget, and **Best choice for this budget** picks the actions that lower the most risk for it. Actions without a cost are left out. The result is an estimate based on the kind of each control, not a measurement.

## Indicators

Follow a figure such as failed logins or restore tests, with a *watch* and an *alert* threshold, a person in charge and how often it is due. That person can enter values whatever their role in the register. Crossing a threshold notifies them and the owners of the linked risks. Scripts can send values through the [programming interface](api.md).

## Reminders

Once a day, each person gets one message about their actions, risk reviews, acceptances and indicators that are due soon or late, in the application and by email if a mail server is set. Administrators choose how far ahead in *Administration → Email notifications*.

## Frozen versions

**Versions → Keep a version now** saves the whole register as it stands, with a fingerprint. Then:

- compare it with today, or with another version: risks added, closed, up or down;
- produce the report as it was on that day;
- keep one automatically every month or quarter.

In *Settings*, **Reasons for changes** can ask for, or require, the reason each time a level, a decision or a status changes. The reason stays in the activity log.

## Table and workshop

- **Table:** edit risks line by line, as in a spreadsheet, with copy and paste from Excel. A change made meanwhile by someone else is never overwritten.
- **HAZOP worksheet:** registers that use HAZOP combine parameters and guide words into the deviations to study.
- **Workshop:** put a risk on everyone's screen. Each person votes without seeing the others, then the facilitator shows the votes and keeps a rating.

## Two languages

On a risk, **Languages** holds its texts in English and French. Each reader sees their language, and a report uses the language you produce it in. With an AI assistant set up, it can propose the translation.

## A newer version of a methodology

When the methodology of a register has a newer version, *Settings* shows what it changes. Moving to it keeps a frozen version first, then recalculates the levels.

## Reports

**Report** gives a web page (print it for a PDF), a Word document or an Excel workbook, with the worksheet that people who know the method expect: the FMEA sheet, the HAZOP deviations, the EBIOS RM scenarios, and so on. Frameworks you follow are summarized, with the full Statement of Applicability in an annex.
