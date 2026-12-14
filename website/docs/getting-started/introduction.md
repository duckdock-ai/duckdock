---
title: The introduction
sidebar_label: The introduction
description: The first run of DuckDock walks you through four steps, welcome, a model, a project and the first work, in a couple of minutes.
---

# The introduction

The first time DuckDock opens, with no project yet, it shows an introduction over the working area. It has
four steps, shown at the top: **Welcome**, **Model**, **Project** and **First work**. The rail on the left
stays live the whole time, and **Skip the introduction** leaves it at any step.

## 1. Welcome

What DuckDock is, in four rows:

| Row | What it is |
|---|---|
| **Lead agent** | You talk to it like a teammate: it plans, creates tasks and sets DuckDock up for you. |
| **Tasks** | Every piece of work is a task on the board. Each runs in its own git worktree, so your copy stays untouched. |
| **Pipelines of ducks** | A task walks through steps, called ducks: write, review, test, merge. You decide where a person signs off. |
| **Project knowledge** | Pages agents read before they work and that grow as they go: decisions, rules, lessons. |

Pointing at a row lights its button on the rail, so you see where each thing lives. The theme and the language
(English or Russian) are picked here too. **Let's set up** goes on.

## 2. Connect a model

Agents think with a model you bring. What DuckDock found on this machine comes first:

- a program you are already signed in to, such as Claude Code or Codex;
- a local model server that answers, such as Ollama;
- a key in the environment, such as `ANTHROPIC_API_KEY`.

The other providers are under **Other providers**. Pick one, fill in what its form asks (nothing for a found
sign-in, a key, or an address and models for your own server) and press **Connect and check**. DuckDock sends
one short request and waits for a real reply:

- **Connected:** the model replied, and agents can work. **Continue** goes on.
- **Failed:** the reason is named in one line, with the details folded under it. **Fix and check again**
  retries the same connection; **Pick another provider** removes the failed one and returns to the list.

**I'll connect a model later** skips this step. Agents then wait until a model is connected under *Models*.
The providers and the ways to sign in are described in
[Agents and connections](../concepts/agents-and-connections.md#connections).

## 3. Add your first project

Show DuckDock your code. Above the sources, **Where your code lives** offers to connect GitHub, GitLab or your
own GitLab in one click, so agents can open pull requests, read issues and clone private repositories. For
GitHub you install the DuckDock app on the repositories you choose; for GitLab you confirm a short code. You
can do that later under *Settings → Connections*. The steps are in
[Code hosts and services](../using/code-hosts-and-services.md).

| Source | What it is |
|---|---|
| **A folder on this machine** | A git repository, or a plain folder without git. Pick it in the list or with the system's folder picker. |
| **From GitHub** | Clone one of your repositories, through the GitHub connection. |
| **By address** | Clone any git address. |
| **Without a folder** | For research and analysis: DuckDock keeps the files itself. |

When you pick a folder or type an address, DuckDock reads where the code lives: whether it is a repository,
its remotes and their host. If the host is GitHub or GitLab and there is no working connection for it yet, the
form offers to connect it, with the address already filled in. A clone through a connection needs no sign-in
of git on this machine.

What each source becomes is described in [First project](./first-project.md).

## 4. First work

The last step shows what is connected and the three agents that are ready: Coder, Reviewer and Researcher,
each with the line the lead agent picks it by. There is no pipeline yet: each task goes to one agent, and you
build pipelines yourself or with the lead agent when you want more steps. Three ways into real work:

- **Discuss a task.** The lead agent says briefly what it sees in the repository, asks what you want done
  and creates the task.
- **Build a pipeline.** The lead agent asks how your team works (who writes code, who reviews, what must pass
  before a merge, where a person decides), shows the steps and saves the pipeline once you agree.
- **Create task.** Describe the work yourself; it lands in the backlog, and you start it when you are ready.

Optional steps that make agents stronger (search by meaning in knowledge, the code map for more languages)
are folded under **Make agents stronger**. **I'll look around myself** closes the introduction.

## Coming back to it

Clicking the rail during the introduction leaves it for this window only, and a card above *For me* offers to
continue. Finishing or skipping puts it away for good. *Settings → General* has **Show the introduction
again**, and the full list of what is ready on this machine with a check for each.

The same list is printed by [`duckdock setup`](./setup.md) on the command line.

## Next

- [First project](./first-project.md): the check and prepare commands every task relies on.
- [First task](./first-task.md): follow a task through its pipeline and accept it.
