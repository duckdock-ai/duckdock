---
title: The introduction
sidebar_label: The introduction
description: The first run of DuckDock asks for two things, a model and a project, and ends in the main chat with the project open.
---

# The introduction

The first time DuckDock opens, with no project yet, it asks for the two things work cannot start without: a
model and a project. Everything else has a safe default and is set up later, when the work needs it. Each
screen has <Label>Skip</Label> at the top.

## 1. Connect a model

What DuckDock found on this machine comes first, under <Label>Found on this machine</Label>:

- a program you are already signed in to, such as Claude Code or Codex;
- a key in the environment, such as `ANTHROPIC_API_KEY`;
- a local model server that answers, such as Ollama.

One click on <Label>Connect</Label> creates the connection and sends one short request to check it. When the model
replies, the introduction goes on to the project, and the line under the logo says the model is connected. When
it fails, the reason is named in one line, with the details folded under it: <Label>Fix and check again</Label>
opens the form with what was tried, <Label>Pick another provider</Label> removes the failed connection.

<Label>Other ways</Label> lists every provider, among them OpenAI-compatible servers such as vLLM, Groq, Mistral,
Gemini and Azure OpenAI. When nothing is found on the machine, that list is shown at once: pick a provider, fill
in its key or address and press <Label>Connect and check</Label>. What each provider needs is in
[Providers and local models](../guides/providers-and-local-models.md).

<Label>Connect a model later</Label> goes on without one; agents then wait until a model is connected under
<Label>Settings › Models</Label>.

## 2. Pick a project

<Label>Recent repositories</Label> lists the git repositories that changed last, from your home folder and the usual
places for code (`Projects`, `code`, `src`, `dev` and the like). One click on a repository makes it the project.
<Label>Start empty</Label> makes a folder DuckDock keeps for you, for something new. <Label>Another folder…</Label>
opens the other sources: any folder on this machine, a clone from GitHub, a clone by address, or a project without a
folder. What each source becomes is described in [First project](./first-project.md).

When the repository holds `.duckdock/process.yaml` on its main branch, DuckDock tries it without changing anything
first. A file that only adds pipelines, agents, statuses and settings comes in quietly. A file that widens what
agents may do, removes something, or changes another project stops here: <Label>The process file asks for more
rights</Label> lists what it would change, and nothing changes until you choose <Label>Allow and open</Label>.
<Label>Open without the file</Label> opens the project as it is; the file can be taken later in the project settings.
See [The process file](../reference/process-file.md).

## Where it ends

The introduction closes on the board with the main chat beside it. The empty chat says
<Label>Describe what to do; it goes to the backlog until you say go</Label> and offers two or three first asks
built from the repository:

| Ask | Offered when |
|---|---|
| <Label>Write AGENTS.md from this repo</Label> | the repository has no `AGENTS.md` or `CLAUDE.md` |
| <Label>Find and fix one failing test</Label> | the repository has a test or check command |
| <Label>Explain this codebase</Label> | the repository has files |
| <Label>Plan the first version</Label> | the folder is empty |

Under them, two quiet lines show what happened on the way:

- the documents of the repository (the README and `docs/`) are read for knowledge in the background, with the count
  when they are ready and <Label>Open</Label> to see them;
- when the process file came in, <Label>See the plan</Label> shows what it changed.

## Later, when it is needed

- **Knowledge.** Search terms and search by meaning are turned on in <Label>Knowledge</Label> → search.
- **The pipeline tour.** The pipeline editor has it in its menu.
- **Code host.** When a task stops at its pull request step because the code host is not connected, the task's card
  in <Label>For me</Label> shows how to connect it right there. The steps are in
  [Code hosts and services](../using/code-hosts-and-services.md).
- **Hints.** The first time you see the <Label>Discuss</Label>, <Label>Plan</Label> and <Label>Do</Label> switch, an
  item in <Label>For me</Label>, or a task thread, one short hint explains it. Each shows once and closes with
  <Label>Got it</Label>.

## Coming back to it

Clicking the rail during the introduction leaves it for this window only, and a card above <Label>For me</Label>
offers <Label>Continue the introduction</Label>; it opens on the step that is not done yet. Finishing or skipping
puts it away for good. While a required step is missing, the settings button on the rail carries a small dot.
<Label>Settings › General</Label> has <Label>Show the introduction again</Label>, which also shows the hints again,
and <Label>What is ready on this machine</Label> with a check for each item.

The same list is printed by [`duckdock setup`](./setup.md) on the command line.

## Next

- [First project](./first-project.md): the check and prepare commands every task relies on.
- [First task](./first-task.md): follow a task through its pipeline and accept it.
- [Working through the main chat](../guides/main-chat.md): a day of work through the lead agent.
