---
title: Agents and connections
description: The lead agent, task agents, and the connections to model providers they run on.
---

# Agents and connections

DuckDock has two kinds of agent. The **lead agent** talks to you in the chat and manages the work. **Task
agents** perform the steps of a pipeline. Both run on a **connection**: a signed-in account, a key or your own
model server.

## The lead agent

The lead agent reads the repository, creates tasks, chooses a pipeline for each and reports back. It never
writes code: it has no file writes and no shell, so any work becomes a task.

It works through the same named commands as the interface. Every command has a rule for the lead agent:

| Rule | Meaning |
|---|---|
| free | The agent runs it. |
| ask | The agent runs it after a person confirms. Destructive commands are *ask* by default. |
| never | Closed to the agent: commands that carry or return secrets, and the chat itself. |

Decisions that belong to a person (acceptance, people and roles, the settings of DuckDock itself) go through a
question in the chat and run on behalf of that person after consent. Without a person at the screen such
commands are not run.

### Where it runs

The lead agent runs on any working connection, like a task agent. In *Settings › Models › Models by role* you
pick its model, its account and its runtime: Claude Code, Codex or DuckDock's own. When the account cannot serve
that runtime, or its program is not installed, the lead agent moves to DuckDock's own runtime, then to the
runtime of the account. So with only an OpenAI key, or your own OpenAI-compatible server, the chat works on
DuckDock's own runtime. On Codex it answers without streaming and takes your next message as a new turn.

### Conversation mode

A conversation with the lead agent has a mode, and only a person changes it:

| Mode | What a command that changes data does |
|---|---|
| Look only | It is rejected. |
| Ask me | It waits for your answer: once, for this conversation, for the project, always for you, or do not allow. |
| Auto | It follows the rules above. This is the default. |

## Task agents

An agent is a named worker with instructions, a model and a turn limit. A pipeline step names the agent that
performs it.

| Field | What it is |
|---|---|
| `about` | One or two sentences on what work to give it. The lead agent chooses a worker by this, not by name. |
| `read_only` | Forbids the agent to change project files on any step. The run gets the same limits as a review step. |
| `subagents` | How many sub-agents one run may start, 0 to 6. Off (0) by default: every sub-agent reads the context again and multiplies the cost. When allowed, the agent is told to start them only when the task or the project's rules ask for it. |
| `role` | A free caption for lists. It changes nothing. |
| `max_turns` | The turn limit of the agent. |

DuckDock comes with three agents: Coder (80 turns, browser on), Reviewer (40 turns, read only) and Researcher
(40 turns, read only, writes only to project knowledge). The lead agent gives each task to one of them by its
*about* line. A read-only agent given a task alone works in the project folder without a branch. Create more under *Agents*, or ask the lead agent. Each agent also has its model, its effort, its
skills, whether it may use a browser, and optionally a connection of its own.

An agent's page groups all of this into rows: **Who it is** (name and look, when to call, working rules),
**How it works** (model, effort, runtime, how many at once, spend), **What it can do** (may change files,
internet, browser, skills, connected services, MCP servers) and **Where it works** (its running tasks and the
pipeline steps that name it). Each row shows its current value, and a row with an arrow opens its own page.
**Give a task** starts a task that this agent performs alone. When the lead agent proposes an agent, its pointer
opens each row it fills in, types the values on that row's page and comes back, and nothing is saved until you
press **Create agent** or **Save**.

### The turn limit is a budget

The turn limit is the budget of a step, not a failure. When it is used up, the step goes on hold with a clear
text, the tries of the step policy are not spent, the session is kept, and a repeated start continues from the
same place. Near the end of the budget the agent once gets a note: record what is done and continue.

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
- The DuckDock runtime has no tool search, so its agents get every tool at once, the same list for every
  role of the project.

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

A connection is a record that points to a model provider and a way to sign in.

| Way | What it is |
|---|---|
| `local` | The sign-in the provider's own program keeps on this machine, including a subscription. |
| `token` | A token. |
| `api_key` | An API key. |
| `endpoint` | Your own address with a list of models and an optional key. |

The providers DuckDock describes out of the box:

| Provider | Ways to sign in |
|---|---|
| Claude | `local`, `token`, `api_key` |
| ChatGPT · OpenAI | `local`, `api_key` |
| OpenRouter, DeepSeek, Z.ai · GLM, Moonshot · Kimi | `endpoint` |
| Ollama, LM Studio | `endpoint`, on this machine |

Connections are made in the [introduction](../getting-started/introduction.md#2-connect-a-model) or under
*Models*.

### Runtimes

A connection runs on one of three runtimes:

| Runtime | What it is | Used for |
|---|---|---|
| Claude Code | The Claude Code program through the Agent SDK. It ships with DuckDock. | A Claude sign-in or subscription, Claude keys and tokens, and every Anthropic-compatible address (OpenRouter, DeepSeek, Z.ai, Moonshot, Ollama, LM Studio). |
| Codex | The Codex program on this machine. | A ChatGPT sign-in or an OpenAI key. |
| DuckDock | DuckDock's own agent loop, talking to the provider's official SDK directly. | An API key or your own address, as an alternative to the two programs. A subscription sign-in stays with its own program. |

Every connection lists the runtimes it can serve, and an agent picks among them. All three get the same
DuckDock tools, the same guard on every tool call and the same sandbox for the shell.

### A connection counts only after a real answer

A found sign-in or an answering local server is only offered. A connection counts as working only after a real
answer of the model to a short request. When the check fails, the reason is reduced to one word the screen uses
to name the state and say what to do.

Keys are not accepted in the chat. The lead agent reads the connections and opens the *Models* screen.

### A second account

A connection flagged as having its own account gets its own settings folder under `accounts/` in the data
folder. Sign-in, state and runs go with it, and the sign-in on the machine is not touched. When the connection
is removed, the account signs out and the folder is removed.

### Usage and limits

For a subscription, DuckDock reads the plan usage through a runtime session: the *5 hours* and *week* windows
with the percentage used and the reset time. A failed read is shown as *could not find out*, not as a
connection error.

An agent without its own connection moves to the next working one if the first did not pass the check or ran
out of budget. What happens when a provider stops accepting requests is described in
[What happens at a provider limit](../guides/provider-limits.md).

## An outside agent

An agent that runs outside DuckDock connects to it over MCP at `/mcp/operator` on the server. *Settings* shows
the address and the key. It gets tools for projects, tasks, agents, pipelines and knowledge, each limited by
what its key allows.
