---
title: The introduction
sidebar_label: The introduction
description: The first run of DuckDock walks you through a model, a project, knowledge and a last check, with a live preview of what is set up.
---

# The introduction

The first time DuckDock opens, with no project yet, it shows an introduction over the working area. After the
welcome come five steps: <Label>Model</Label>, <Label>Project</Label>, <Label>Knowledge</Label>,
<Label>Pipeline</Label> and <Label>Ready</Label>. Each step is a short column on the left (the step, one line of explanation, the controls,
<Label>Back</Label> and <Label>Next</Label>) with a live preview on the right that shows what is already set up:
the connected models, the project and its process file, the documents agents will read. Below 1024 pixels the
preview moves under the step.

Every step has <Label>Later</Label>: nothing here has to be set by hand, and the lead agent can set up the rest
when the work needs it. The segments at the top show which steps are done and open any of them;
<Label>Skip the introduction</Label> leaves it at any step. Coming back in the same browser opens the step you
left.

## 1. Welcome

What DuckDock is, in four rows:

| Row | What it is |
|---|---|
| <Label>Lead agent</Label> | Tell it what you need in your own words. It splits the work into tasks, keeps them in the backlog until you say go, and sets DuckDock up for you. |
| <Label>Tasks</Label> | Each piece of work is a card on the board. An agent that changes code works in a separate copy, so your files stay as they are. |
| <Label>Pipelines of ducks</Label> | The steps a task goes through when one agent is not enough: write the code, check it, review, merge. You choose where your approval is needed. |
| <Label>Project knowledge</Label> | Notes about your project that agents read before they start: decisions, rules, lessons. |

Pointing at a row lights its button on the rail, so you see where each thing lives. The theme and the language
(English or Russian) are picked here too. <Label>Let’s set up</Label> goes on.

## 2. Connect a model

Agents think with a model you bring. What DuckDock found on this machine comes first:

- a program you are already signed in to, such as Claude Code or Codex;
- a local model server that answers, such as Ollama;
- a key in the environment, such as `ANTHROPIC_API_KEY`.

The other providers, among them OpenAI-compatible servers such as vLLM, Groq, Mistral, Gemini and Azure OpenAI,
are under <Label>Other providers</Label>. Pick one, fill in what its form asks (nothing for a found sign-in, a key,
or an address and models for your own server) and press <Label>Connect and check</Label>. DuckDock sends one short
request and waits for a real reply:

- **Connected:** <Label>The model replied, agents can work</Label>, and the model shows in the preview. <Label>Next</Label> goes on.
- **Failed:** the reason is named in one line, with the details folded under it.
  <Label>Fix and check again</Label> retries the same connection; <Label>Pick another provider</Label> removes the
  failed one and returns to the list.

<Label>Later</Label> skips this step. Agents then wait until a model is connected under
<Label>Settings › Models</Label>. What each provider needs, and the context window a local model must have, is in
[Providers and local models](../guides/providers-and-local-models.md).

## 3. Add your first project

Show DuckDock your code:

| Source | What it is |
|---|---|
| <Label>A folder on this machine</Label> | A git repository, or a plain folder without git. Pick it in the list or with the system's folder picker. |
| <Label>From GitHub</Label> | Clone one of your repositories, through the GitHub connection. |
| <Label>By address</Label> | Clone any git address. |
| <Label>Without a folder</Label> | For research and analysis: DuckDock keeps the files itself. |

When the project is there, the preview shows its folder, branch and remotes, and the step asks how the project
starts:

- <Label>Start from scratch</Label>: tasks go to one agent, and the lead agent builds a pipeline when you need one.
- <Label>Use the process file in the repo</Label>: offered when the repository holds `.duckdock/process.yaml` on
  its main branch, and chosen for you then. The preview shows the file; the step lists what the project will get
  (pipelines, agents, statuses, rules, permissions), tried without changing anything, with changes that widen
  what agents may do marked. <Label>Use the file and go on</Label> brings it in. The repository stays the source
  of truth: when the file changes on the main branch, DuckDock offers to take the change. See
  [The process file](../reference/process-file.md).

What each source becomes is described in [First project](./first-project.md).

## 4. Knowledge

The documents of the repository agents can search (the README and `docs/` in every format DuckDock reads), the
search terms a small model writes for them, and search by meaning with a model on this machine. The preview
lists the documents that will be read, and after <Label>Next</Label> the ones that were read.

## 5. Meet your pipeline

The preview shows a pipeline on the canvas, read-only: the pipeline of the project when it has one (for example
from the process file), otherwise a small example, since a new project gives each task to one agent and the
lead agent builds a pipeline when the work needs steps. A short tour points at its parts, moving the canvas to
each one: <Label>Ducks do the work</Label>, <Label>Each step has an agent and instructions</Label>,
<Label>Transitions follow outcomes</Label>, <Label>Here you decide</Label> and <Label>Pipelines nest</Label>.
Each tip has <Label>Next</Label> and <Label>Skip</Label>; <Label>Show the tips again</Label> replays it.
<Label>Process file</Label> shows the same process as the file in the repository, read-only, or as it would be
written when the repository has none.

## 6. Ready

<Label>DuckDock is ready</Label> lists what was checked: <Label>Model connected</Label>, <Label>Project</Label>,
<Label>Knowledge indexed</Label> and <Label>Git host reachable</Label>. <Label>Test</Label> sends a real request
where a test exists: one short request to the model, one to the code host connection. A step that is missing
has a button that opens it. When the code host is not connected yet, the host check offers to connect it: the
host of the repository's remote directly, or GitHub, GitLab or your own GitLab when there is none, so agents can
open pull requests, read issues and clone private repositories. The steps are in
[Code hosts and services](../using/code-hosts-and-services.md).

<Label>Default model setup</Label> picks how hard the lead agent thinks: <Label>Higher quality</Label> sets its
effort to high, <Label>Lower cost</Label> to low. It is the same effort as in the model menu of the chat.

<Label>Open the project</Label> closes the introduction and opens the board with the lead agent beside it. From
there, [Working through the main chat](../guides/main-chat.md) walks through a day of work in the chat.

## Coming back to it

Clicking the rail during the introduction leaves it for this window only, and a card above <Label>For me</Label>
offers <Label>Continue the introduction</Label>. Finishing or skipping puts it away for good.
<Label>Settings › General</Label> has <Label>Show the introduction again</Label>, and
<Label>What is ready on this machine</Label> with a check for each item.

The same list is printed by [`duckdock setup`](./setup.md) on the command line.

## Next

- [First project](./first-project.md): the check and prepare commands every task relies on.
- [First task](./first-task.md): follow a task through its pipeline and accept it.
- [Working through the main chat](../guides/main-chat.md): a day of work through the lead agent.
