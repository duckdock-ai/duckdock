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
| Connection (`connection_id`) | An account of its own. Empty means the first working connection of its runtime. |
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

### Sub-agents are off

A sub-agent (the `Agent` tool of Claude Code) reads the whole context again, so it multiplies the cost of a
run. Every agent has sub-agents off unless its <Label>Sub-agents</Label> field allows some. A pipeline step can
set its own number in its limits, which wins over the agent's. When they are allowed, the agent is told to
start them only when the task, the person or the project's rules ask for it, and a run that has used its
number is told to finish the work itself.

### The turn limit is a budget

The turn limit is the budget of a step, not a failure. When it is used up, the step goes on hold with a clear
text, the tries of the step policy are not spent, the session is kept, and a repeated start continues from the
same place. Near the end of the budget the agent gets one note: record what is done and continue.

### The tools a step gives its agent

Every tool an agent has costs room in each of its turns. So DuckDock loads a small working set at once, chosen
by the role of the step, and offers the rest by name only. The agent loads one of those with a tool search
when the work calls for it.

| Role | Loaded at once |
|---|---|
| Work step | `report_result`, `ask_operator`, `block_task`, `leave_note`, `propose_task`, `memory_search`, `memory_read` |
| Review step | `submit_review`, `ask_operator`, `memory_search`, `memory_read` |

- A review step gets no tool that writes: no report, no knowledge or diagram writers, no skill writers.
- A step loads what it needs on top: the knowledge step its knowledge writers, a step with the doubter turned
  on `ask_doubter`, a step that must return data `attach_file`, attached skills `skill_read`.
- The DuckDock runtime has no tool search, so its agents get every tool of their role at once.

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

Connections are made in the [introduction](../getting-started/introduction.md#2-connect-a-model) or under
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

An agent without its own connection moves to the next working one if the first did not pass the check or ran
out of budget. What happens when a provider stops accepting requests is in
[What happens at a provider limit](../guides/provider-limits.md).

## An outside agent

An agent that runs outside DuckDock, such as Claude Code in a terminal, connects to it over MCP at
`/mcp/operator` on the server. <Label>Settings › Accounts</Label> shows the command and the key, under
<Label>External connection (MCP)</Label>. It gets tools for projects, tasks, agents, pipelines and knowledge,
each limited by what its key allows. Accepting a task and merging it into the base branch is not possible over
this connection.
