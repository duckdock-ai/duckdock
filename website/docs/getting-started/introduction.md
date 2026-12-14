---
title: The introduction
sidebar_label: The introduction
description: The first run of DuckDock walks you through four steps, welcome, a model, a project and the first work, in a couple of minutes.
---

# The introduction

The first time DuckDock opens, with no project yet, it shows an introduction over the working area. It has
four steps, shown at the top: <Label>Welcome</Label>, <Label>Model</Label>, <Label>Project</Label> and
<Label>First work</Label>. The rail on the left stays live the whole time, and <Label>Skip the introduction</Label>
leaves it at any step.

## 1. Welcome

What DuckDock is, in four rows:

| Row | What it is |
|---|---|
| <Label>Lead agent</Label> | Tell it what you need in your own words. It splits the work into tasks, starts them and sets DuckDock up for you. |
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

- **Connected:** <Label>The model replied, agents can work</Label>. <Label>Continue</Label> goes on.
- **Failed:** the reason is named in one line, with the details folded under it.
  <Label>Fix and check again</Label> retries the same connection; <Label>Pick another provider</Label> removes the
  failed one and returns to the list.

<Label>I’ll connect a model later</Label> skips this step. Agents then wait until a model is connected under
<Label>Settings › Models</Label>. What each provider needs, and the context window a local model must have, is in
[Providers and local models](../guides/providers-and-local-models.md).

## 3. Add your first project

Show DuckDock your code. Above the sources, <Label>Where your code lives</Label> offers to connect GitHub, GitLab or your
own GitLab in one click, so agents can open pull requests, read issues and clone private repositories. For
GitHub you install the DuckDock app on the repositories you choose; for GitLab you confirm a short code. You
can do that later under <Label>Settings › Accounts</Label>. The steps are in
[Code hosts and services](../using/code-hosts-and-services.md).

| Source | What it is |
|---|---|
| <Label>A folder on this machine</Label> | A git repository, or a plain folder without git. Pick it in the list or with the system's folder picker. |
| <Label>From GitHub</Label> | Clone one of your repositories, through the GitHub connection. |
| <Label>By address</Label> | Clone any git address. |
| <Label>Without a folder</Label> | For research and analysis: DuckDock keeps the files itself. |

When you pick a folder or type an address, DuckDock reads where the code lives: whether it is a repository,
its remotes and their host. If the host is GitHub or GitLab and there is no working connection for it yet, the
form offers to connect it, with the address already filled in. A clone through a connection needs no sign-in
of git on this machine.

What each source becomes is described in [First project](./first-project.md).

## 4. First work

The last step shows what is connected and the three agents that are ready: Coder, Reviewer and Researcher,
each with the line the lead agent picks it by. There is no pipeline yet: each task goes to one agent, and you
build pipelines yourself or with the lead agent when you want more steps. Three ways into real work:

- <Label>Discuss a task</Label>. The lead agent says briefly what it sees in the repository, asks what you want
  done and creates the task.
- <Label>Build a pipeline</Label>. The lead agent asks how your team works (who writes code, who reviews, what
  must pass before a merge, where a person decides) and shows the pipeline as a draft. It is saved when you say
  yes. See [Drafts](../concepts/drafts.md).
- <Label>Create task</Label>. Describe the work yourself; it lands in the backlog, and you start it when you are
  ready.

Optional steps that make agents stronger (search by meaning in knowledge, the code map for more languages) are
folded under <Label>Make agents stronger</Label>. <Label>I’ll look around myself</Label> closes the introduction.

## Coming back to it

Clicking the rail during the introduction leaves it for this window only, and a card above <Label>For me</Label>
offers <Label>Continue the introduction</Label>. Finishing or skipping puts it away for good.
<Label>Settings › General</Label> has <Label>Show the introduction again</Label>, and
<Label>What is ready on this machine</Label> with a check for each item.

The same list is printed by [`duckdock setup`](./setup.md) on the command line.

## Next

- [First project](./first-project.md): the check and prepare commands every task relies on.
- [First task](./first-task.md): follow a task through its pipeline and accept it.
