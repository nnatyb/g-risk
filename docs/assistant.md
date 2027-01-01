*English · [Français](fr/assistant.md)*

# The assistant and its agents

The assistant is a panel on the right of every page. Open and close it with the **Assistant** button at the top or Ctrl+J. Drag its edge to change its width.

## Without AI

The panel lists what needs attention on the open page: late actions, risks above your appetite without a decision, missing ratings, suppliers to assess again. CYPHER-Risk works this out itself; nothing is sent anywhere.

## With AI

An administrator connects an AI in **Administration → AI assistant**. It can run on your own computer or network, with Ollama, LM Studio or vLLM, or be an outside provider. The panel always says which one answers and whether data leaves your network. *See what is sent* shows the request.

You can then ask a question about the page, or start an agent:

| Agent | Where | What it does |
|---|---|---|
| Risk scout | Register | Looks for risks the register misses and prepares them. |
| Quality reviewer | Risk | Checks how the risk is written and proposes clearer wording. |
| Treatment planner | Risk | Picks controls that act on the causes and prepares the actions. |
| Follow-up agent | Home, register | Sorts what is late or due soon and says what to do first. |
| Report writer | Register | Drafts the executive summary from the figures. |
| Supplier analyst | Supplier | Lists what to settle with a supplier and what to ask. |

**Agents change nothing by themselves.** They show proposals with a tick box each. What you keep is saved in your name and with your rights, and is in the event log like any other change. People who can only read a register get answers, not proposals.

## Settings

- **What the assistant may read:** only the open page (the usual choice), or every register and supplier the person asking can open.
- **Agents people can start:** untick those you do not want.

The exact data sent is listed in [REQUIREMENTS.md](REQUIREMENTS.md#ai-what-is-sent).

## Which model

Proposals need a model that can call tools. A small local model that cannot do so still answers from what the page shows, and the panel says so. AI can be wrong: read what it proposes before you keep it.
