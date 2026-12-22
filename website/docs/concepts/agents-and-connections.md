---
title: Agents and connections
description: What a task agent is made of, the tools a step gives it, and the connections to model providers that agents run on.
---

# Agents and connections

A **task agent** is a named worker that does the work of a task: a Coder that changes files, a Reviewer that
gives a verdict, a Researcher that reads and reports, or any agent you make. The
[lead agent](./lead-agent.md) in the chat hands tasks to them. Every agent runs on a **connection**: a
signed-in account, a key or your own model server.

How a task picks its agent, and what happens with one agent and no pipeline, is in
[Agents and routes](./agents-and-routes.md).

## What an agent is made of

![The Agents screen with Coder open: when to call it, its working rules, model, runtime and limits](/img/screens/agents.png)

Agents are listed in <Label>Agents</Label>. Each one has:

| Field | What it is |
|---|---|
| <Label>When to call</Label> (`about`) | One or two sentences on what work to give it. The lead agent picks an agent by this, not by name. |
| <Label>Agent instructions</Label> (`prompt`) | The rules it works by, added to the runtime's system prompt. |
| <Label>Read only</Label> (`read_only`) | The agent reads the project and runs commands, but never changes the project files, on any step. |
| <Label>Runtime</Label>, <Label>Model</Label>, effort | What it thinks with. See [Runtimes](#runtimes). |
| <Label>Internet</Label> (`internet`) | Whether it may reach the web. In an isolated project, only the hosts the project allows. |
| Browser (`browser`) | Whether it may open the app in a browser. |
| <Label>Sub-agents</Label> (`subagents`) | How many sub-agents one run may start, 0 to 6. Off (0) by default. |
| Skills (`skills`) | Skills it gets in every task. |
| Connection (`connection_id`) | An account of its own. With no connection and no model of its own, the agent runs on the lead agent's connection and model while that connection works, and otherwise on the first working connection of its runtime, in the order the connections were added. The agent's screen and the models screen say which: “Same as the lead” with the model. |
| <Label>Turn limit per run</Label> (`max_turns`) | How many turns one run may take. |
| <Label>Role</Label> (`role`) | Your own word for lists. It changes neither the work nor rights. |

DuckDock starts with three agents. You can change or delete them.

| Agent | Turns | What it does |
|---|---|---|
| Coder | 80 | Changes code in the task's own copy. Has a browser. |
| Reviewer | 40 | Read only. Checks a change or the code against the project's rules (`REVIEW.md` when the repository has one) and gives a verdict. |
| Researcher | 40 | Read only. Answers a question about the project or the world and writes what it found to the project knowledge. |

To make another, press <Label>+ New agent</Label> and start from a preset, or <Label>Build with the lead agent</Label>.
When the lead agent makes or changes an agent, it shows you a [draft](./drafts.md) first.

An agent's page groups all of this into rows: **Who it is** (name and look, when to call, working rules),
**How it works** (model, effort, runtime, how many at once, spend), **What it can do** (may change files,
internet, browser, skills, connected services, MCP servers) and **Where it works** (its running tasks and the
pipeline steps that name it). Each row shows its current value, and a row with an arrow opens its own page.
**Give a task** starts a task that this agent performs alone. When the lead agent proposes an agent, its pointer
opens each row it fills in, types the values on that row's page and comes back, and nothing is saved until you
press **Create agent** or **Save**.

### How to fill an agent in

An agent is read twice: by the lead agent, which chooses it from <Label>When to call</Label>, and by the agent itself, which works by its rules. Fill in only what one of them needs.

**When to call.** Say what work the agent takes, in one or two sentences with a concrete kind of work. The lead agent routes a task by this text and never by the name, so a vague line sends tasks to the wrong place.

| | Example |
|---|---|
| Good | "Changes the web interface: components, styles and their tests. Opens the app in a browser to check it. Not for the server or for database changes." |
| Bad | "Helps with the code." |

A good line names the work, the place it is done in and, when two agents are close, what is not for this one. When tasks keep going to the wrong agent, the line is usually the cause.

**The model, by the kind of work.** Reading, searching and gathering facts needs a small, fast model. Writing and changing code takes the model you trust with it. A review or a hard judgement (weighing sources, finding what is wrong in a change) takes a stronger one. Leave the model empty to use the main one, and pick a smaller one only when a bad result is cheap to see. A large model on a task a small one does well is the most common waste.

**The permission preset.** An agent follows the project's [preset](./permissions.md#presets) unless you give it its own. Give an agent its own only when its work differs: a reader on **Read only**, a worker that must not ask on **Auto**. Do not use a wide preset to make a question go away; fix the rule that asks instead.

**Working rules, and what belongs in `AGENTS.md`.** The repository's `AGENTS.md` (or `CLAUDE.md`) reaches every agent that works in it. Put there what is true for everyone: how to build and test, the style, the places not to touch. Put in the agent only what differs for this agent: its role, the kind of answer it hands back, the checks it alone makes. A rule written in both places drifts apart, and the agent then follows the older one. Keep the agent's rules short and replace a wrong sentence instead of adding a note after it.

**When a skill is better.** A procedure that several agents use, or that only some tasks need (how to cut a release, how to review a migration), is a [skill](./skills-and-plugins.md): it is loaded when the task asks for it and is kept in one place. Put in the agent's rules what every task of this agent needs.

**The task brief.** Whatever agent gets a task, it receives the [brief](./tasks.md#the-task-brief): `objective`, `deliver`, `scope` and `check`. Of the four, **check** is the one that decides whether the work can be accepted: a command to run, a behaviour to see, or the question the answer must settle. A task without a way to check it comes back with an opinion instead of a result. An agent's rules should say where to look for the brief and what to do when `check` is missing: ask, not guess.

**Common mistakes.**

- The same rules in the agent and in `AGENTS.md`.
- A <Label>When to call</Label> that fits every task ("general work") or names no kind of work.
- A big model, a wide preset or many turns where a small model, **Read only** and the default turn limit are enough.
- Two agents whose lines overlap, so the choice between them is a guess.
- Rules that retell the pipeline: the steps, the review and the merge are the pipeline's, not the agent's.

### Sub-agents are off

A sub-agent (the `Agent` tool of Claude Code) reads the whole context again, so it multiplies the cost of a
run. Every agent has sub-agents off unless its <Label>Sub-agents</Label> field allows some. A pipeline step can
set its own number in its limits, which wins over the agent's. When they are allowed, the agent is told to
start them only when the task, the person or the project's rules ask for it, and a run that has used its
number is told to finish the work itself.

A plugin turned on for the project can bring agents of its own. They run through the same `Agent` tool, and
turning the plugin on is the ask: the agent keeps the tool for them, is told their names, and may start up to
6 of them in a run even with its own sub-agents off. Other sub-agents stay as its field says. A step whose
limits set sub-agents to 0 keeps the plugin agents out too, and the plugin's row in **Settings › Plugins**
names those steps.

### The turn limit is a budget

The turn limit is the budget of a step, not a failure. When it is used up, the step goes on hold with a clear
text, the tries of the step policy are not spent, the session is kept, and a repeated start continues from the
same place. Near the end of the budget the agent gets one note: record what is done and continue.

An agent also sees its real limits from the start. Its first message ends with one line: when the step
started, its turns, the step timeout when the step has one, and how much of the task's token budget is left
when the project sets one. About every ten minutes a note after a tool result says how much time has passed.
DuckDock enforces the limits itself; the line only shows them.

### The tools a step gives its agent

Every tool an agent has costs room in each of its turns, and the start of every request is kept in the prompt
cache only while it stays the same. So every step of a project, work or review, gets the same tool list:
DuckDock loads one working set at once and offers the rest by name only. The agent loads one of those with a
single tool search when the work calls for it.

Loaded at once for every step: `report_result`, `submit_review`, `ask_operator`, `report_problem`, `block_task`, `leave_note`,
`propose_task`, `memory_search`, `memory_read`.

- A tool of the other role is listed but refused when it is called: a review step that calls a writer, or
  `report_result`, is told it may not, and a work step that calls `submit_review` the same. A step may call
  the tools its type names, so the knowledge step writes knowledge although it only reads code.
- What a step asks for does not change the list. The knowledge step's knowledge writers, `ask_doubter` for a
  step with the doubter turned on, `attach_file` for a step that must return data and `skill_read` for attached
  skills are named in the brief, and the agent loads them with one tool search.
- The DuckDock runtime defers the same tools, and every tool of a connected tool server or a plugin's
  server: the agent sees their names in `ToolSearch`, loads the definitions it needs and calls them through
  `ToolCall`. The tool list stays the same for the whole run, so the prompt cache keeps working.

### Reporting a broken task or environment

An agent that runs without a person can say that something around it is broken without stopping the work.
`report_problem` takes what is broken, how the agent saw it, and whether it is about the task or the
environment (keys, services, tools, the machine). It always answers the same way and never stops the run. The
reports reach **For me** as *Problems agents reported*: one group per task and one for the environment of the
project, with the same report counted in one line. The first report of a group also raises a notice.
**Dealt with** closes the group.

### Agents do not talk to each other

Agents exchange work through tasks and project knowledge, never directly.

## Connections

A connection points to a model provider and a way to sign in.

| Way | What it is |
|---|---|
| `local` | The sign-in the provider's own program keeps on this machine, including a subscription. |
| `token` | A token. |
| `api_key` | An API key. |
| `endpoint` | Your own address, with a list of models and an optional key. |

Connections are made in the [introduction](../getting-started/introduction.md#connect-a-model) or under
<Label>Settings › Models</Label>. Keys are never taken in the chat: the lead agent reads the connections and
opens the models screen for you. Which providers there are, and how to connect OpenAI-compatible servers and
local models, is in [Providers and local models](../guides/providers-and-local-models.md).

### Runtimes

A connection runs on one of three runtimes:

| Runtime | What it is | Used for |
|---|---|---|
| Claude Code | The Claude Code program through the Agent SDK. It ships with DuckDock. | A Claude sign-in or subscription, Claude keys and tokens, and Anthropic-compatible addresses (OpenRouter, DeepSeek, Z.ai, Moonshot, Ollama, LM Studio). |
| Codex | The Codex program on this machine. | A ChatGPT sign-in or an OpenAI key. |
| DuckDock | DuckDock's own agent loop, talking to the provider's API directly. | An Anthropic or OpenAI key, your own Anthropic-compatible address, and OpenAI-compatible servers: vLLM, Groq, Mistral, Gemini, Azure OpenAI, and Ollama or LM Studio over their OpenAI API. A Claude subscription does not work here. |

Every connection lists the runtimes it can serve, and an agent picks among them. All three get the same
DuckDock tools, the same guard on every tool call and the same [sandbox](./isolation.md) for the shell.

### A connection counts only after a real answer

A found sign-in or an answering local server is only offered. A connection counts as working only after the
model gives a real answer to a short request. When the check fails, the reason is reduced to one word (sign-in,
rejected, billing, rate limit, unreachable, timeout, model, unknown) that the screen uses to say what is wrong
and what to do.

### A second account

A connection flagged as having its own account gets its own settings folder under `accounts/` in the data
folder. Sign-in, state and runs go with it, and the sign-in on the machine is not touched. When the connection
is removed, the account signs out and the folder is removed.

### Usage and limits

For a subscription, DuckDock reads the plan usage through a runtime session: the <Label>5 hours</Label> and
<Label>Week</Label> windows with the share used and the reset time. A failed read is shown as "could not find
out", not as a connection error.

For a connection billed per use (an API key, or a model server with an address), the row shows what DuckDock
itself spent through it: today, this month and in total, in
dollars at the list prices of the model catalog. The provider does not report the remaining credit of an
ordinary API key, so the row says so: the figures are DuckDock's own runs, and spend made outside DuckDock is
not in them. A model the catalog has no price for is named under the figures, since it is counted at the
price of the reference model.

A connection can have a budget: an amount, how often it renews (never, every day or every month) and,
optionally, the day it starts to count. On a connection billed per use the amount is in dollars, so credits
given once, such as $200, are a budget that never renews from the day they came. On a subscription it is in
weighted tokens. The row then shows a bar, "$X of $Y left", and when the budget renews; a monthly budget
renews on the day of its start date. Once it is used up, new runs through the connection wait until it
renews or is raised. The refusal says what it is,
`Budget for <connection> is used up: $X of $Y. Raise it in Settings › Models.`, in the chat, on the task and
in a folder session; it is not shown as a broken connection.
The command `connection.spend` gives the same figures.

An OpenAI connection with an API key can also take an **Admin key**, in the connection's settings. DuckDock
uses it only to read the organization's costs report for this month and shows it next to its own count, so
spend made outside DuckDock is visible too; it never uses the Admin key for model calls. The figure is for the
whole organization. An Admin key is created in the organization settings of the OpenAI platform (the link
<Label>Create an Admin key in the OpenAI organization settings</Label> opens that page); it is stored encrypted like other keys and can be removed at any time. The command
`connection.costs` gives the same figure.

An agent without its own connection moves to the next working one if the first did not pass the check or ran
out of budget. A run that uses up the budget while it works stops at its next tool call, and the task goes to
Stopped with the same "Budget for … is used up" reason. What happens when a provider stops accepting requests is in
[What happens at a provider limit](../guides/provider-limits.md).

## An outside agent

An agent that runs outside DuckDock, such as Claude Code in a terminal, connects to it over MCP at
`/mcp/operator` on the server. <Label>Settings › Accounts</Label>, under <Label>External connection (MCP)</Label>,
issues a key and shows the command with it once; DuckDock keeps only a hash of the key, so a lost command means
issuing a new key, which ends the earlier one. It gets tools for projects, tasks, agents, pipelines, knowledge and the code map,
each limited by what its key allows. The code map tools are `map_status`, `map_search`, `map_area`, `map_explain`,
`map_path`, `map_impact`, `map_diff`, `map_tour`, `map_overlap` (what a task's change reaches and the tasks that
touch the same code) and `map_build`: they name the project by its name or id, never a folder, answer within a
budget, and say which commit of the base branch they describe and how far the branch has moved since. Accepting a task and merging it into the base branch is not possible over
this connection.
