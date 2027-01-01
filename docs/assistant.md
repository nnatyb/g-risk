*English · [Français](fr/assistant.md)*

# The assistant and its agents

The assistant is a panel on the right of every page. Open and close it with the **Assistant** button at the top or Ctrl+J. Drag its edge to change its width.

## Without AI

The panel lists what needs attention on the open page: late actions, risks above your appetite without a decision, missing ratings, suppliers to assess again. CYPHER-Risk works this out itself; nothing is sent anywhere.

## With AI

An administrator connects an AI in **Administration → AI assistant**. It can run on your own computer or network, with Ollama, LM Studio or vLLM, or be an outside provider. The panel always says which one answers and whether data leaves your network. *See what is sent* shows the request.

### Two AIs

You can connect a second AI on the same page, for example Claude next to an AI on your own computer. The assistant then shows a switch, *Local AI* or *Claude*, for questions and agents.

- The AI on your network answers unless you choose the other one. The AI buttons on the pages always use it.
- When you choose the outside one, the panel says so, and the conversation so far goes with your next question. *New conversation* goes back to the local AI.
- If the local AI does not answer, you get an error. Your question is never sent outside instead.

You can then ask a question about the page, or start an agent:

| Agent | Where | What it does |
|---|---|---|
| Interview agent | Register | Asks you simple questions one at a time, then prepares the description, the scope and the first risks. |
| Risk scout | Register | Looks for risks the register misses and prepares them. |
| Vulnerability triage | Register, risk | Sorts the known vulnerabilities of your assets and prepares a decision for each: treat or not applicable. |
| Incident learner | Register, supplier | Starts from what happened and prepares other ratings, a missing risk and actions, or what a supplier has to fix. |
| Quality reviewer | Risk | Checks how the risk is written and proposes clearer wording. |
| Treatment planner | Risk | Picks controls that act on the causes and prepares the actions. |
| Follow-up agent | Home, register | Sorts what is late or due soon and says what to do first. |
| Report writer | Register | Drafts the executive summary from the figures. |
| Supplier analyst | Supplier | Lists what to settle with a supplier and what to ask. |

### The interview

Start it on a new register with *Answer a few questions*. It asks at most eight questions, and *Prepare the result now* ends it sooner. Your answers stay while you open other pages or reload, until you close the browser tab or sign out. Only an editor can use the scope it prepares; a contributor gets the risks.

### Vulnerabilities

The order is worked out by CYPHER-Risk, without AI: how serious the flaw is, whether it is used in real attacks, how sure the match with your asset is, and how much the asset matters. The agent then prepares the decisions. *Treat* confirms the vulnerability on every risk linked to the asset that you may change, and adds one action to the most serious of them. An asset that no risk mentions gets a new risk instead. It needs a [vulnerability list](vulnerabilities.md) and an asset register linked to the register.

### Incidents

Write what happened, or press *Learn from it* next to an incident of a supplier. On a supplier, the agent prepares findings and names the risks to look at again; it can prepare their new ratings only when it may read every register the person can open (see *Settings*). It leaves the figures of FAIR and Basel registers to you.

**Agents change nothing by themselves.** They show proposals with a tick box each. What you keep is saved in your name and with your rights, and is in the event log like any other change. People who can only read a register get answers, not proposals.

## Settings

- **What the assistant may read:** only the open page (the usual choice), or every register and supplier the person asking can open.
- **Agents people can start:** untick those you do not want.

The exact data sent is listed in [REQUIREMENTS.md](REQUIREMENTS.md#ai-what-is-sent).

## Which model

Proposals need a model that can call tools. A small local model that cannot do so still answers from what the page shows, and the panel says so. AI can be wrong: read what it proposes before you keep it.
