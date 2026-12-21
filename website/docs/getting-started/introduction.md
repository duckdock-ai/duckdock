---
title: The introduction
sidebar_label: The introduction
description: The first run of DuckDock shows what it does, asks for a model and a project, and ends in the project's chat, where the lead agent greets you.
---

# The introduction

The first time DuckDock opens, with no project yet, it takes the whole window for three short steps. The
row at the top shows them, <Label>Welcome</Label>, <Label>Model</Label> and <Label>Project</Label>; a step you have passed can be opened again from there, and <Label>Skip</Label> puts the
introduction away. Only a model and a project are needed for work; everything else has a safe default and is set
up later, when the work needs it.

## Welcome

The duck, one line on what DuckDock is, and five examples of what it does, each drawn as a small piece of the
interface:

- **A lead agent you talk to**: a request in your own words, the lead agent's answer and the card of the tasks it
  made.
- **Tasks that work out of sight**: one task running, one waiting for you, one merged.
- **Pipelines of ducks**: the steps a task walks, with the one where your approval is needed.
- **Knowledge every agent reads**: a decision page agents get before they start.
- **Evals that keep score**: the same cases run again after a change, and whether they pass more often.

<Label>Let’s set up</Label> goes on; the theme can be picked at the bottom.

## Connect a model

What DuckDock found on this machine comes first, under <Label>Found on this machine</Label>:

- a program you are already signed in to, such as Claude Code or Codex;
- a key in the environment, such as `ANTHROPIC_API_KEY`;
- a local model server that answers, such as Ollama.

One entry is shown per provider; another way to reach the same one, such as Ollama through its OpenAI API, is under
<Label>Other ways</Label>. One click on the row creates the connection and sends one short request to check it. When the model
replies, the introduction goes on to the project, and the line under the logo says the model is connected. When
it fails, the reason is named in one line, with the details folded under it: <Label>Fix and check again</Label>
opens the form with what was tried, <Label>Pick another provider</Label> removes the failed connection.

<Label>Other ways</Label> lists every provider, among them OpenAI-compatible servers such as vLLM, Groq, Mistral,
Gemini and Azure OpenAI. When nothing is found on the machine, that list is shown at once: pick a provider, fill
in its key or address and press <Label>Connect and check</Label>. What each provider needs is in
[Providers and local models](../guides/providers-and-local-models.md).

<Label>Connect a model later</Label> goes on without one; agents then wait until a model is connected under
<Label>Settings › Models</Label>.

## Start a project

<Label>What do you want to work on?</Label> shows the same form as <Label>+ Project</Label> on the rail opens, described
in [First project](./first-project.md): a name, what you want to work on, and, if you have them, a folder, a GitHub
repository or files. One click on a recent repository fills it in. When DuckDock already has a project,
a row above the form continues with it and opens its chat.

<Label>Create project</Label> ends the introduction in the project's chat. The lead agent greets you, takes what you
said you want to work on, and proposes two or three first steps; nothing starts until you choose. Under its answer,
until the project has its first task, the chat offers first asks built from the repository:

| Ask | Offered when |
|---|---|
| <Label>Write AGENTS.md from this repository</Label> | the repository has no `AGENTS.md` or `CLAUDE.md` |
| <Label>Run the checks and fix what fails</Label> | the repository has a test or check command; the command is shown under it |
| <Label>Explain this codebase</Label>, starting from its top folders | the repository has files |
| Review the last commit, named by its subject | the repository has a commit |
| <Label>Add CI that runs the checks on every pull request</Label> | it has a check command and no CI configuration |
| <Label>Write a README for newcomers</Label> | it has no README |
| <Label>Plan the first version</Label> | the folder is empty |

Two quiet lines in the chat show what happened on the way:

- the documents of the repository (the README and `docs/`) are read for knowledge in the background, with the count
  when they are ready and <Label>Open</Label> to see them;
- when the repository's process file came in, <Label>See the plan</Label> shows what it changed.

When the repository holds `.duckdock/process.yaml` on its main branch, DuckDock tries it without changing anything
first. A file that only adds pipelines, agents, statuses and settings comes in quietly. A file that widens what
agents may do, removes something, or changes another project stops before the chat: <Label>The process file asks for
more rights</Label> lists what it would change, and nothing changes until you choose <Label>Allow and open</Label>.
<Label>Open without the file</Label> opens the project as it is; the file can be taken later in the project settings.
See [The process file](../reference/process-file.md).

Beside each step a panel says what the step is for and shows two of the examples from the welcome.

## Later, when it is needed

- **Knowledge.** Search terms and search by meaning are set in <Label>Settings</Label> → <Label>Knowledge</Label>.
- **The pipeline tour.** The pipeline editor has it in its menu.
- **Code host.** When a task stops at its pull request step because the code host is not connected, the task's card
  in <Label>For me</Label> shows how to connect it right there. The steps are in
  [Code hosts and services](../using/code-hosts-and-services.md).
- **Hints.** The first time you see the <Label>Discuss</Label>, <Label>Plan</Label> and <Label>Do</Label> switch, an
  item in <Label>For me</Label>, or a task thread, one short hint explains it. Each shows once and closes with
  <Label>Got it</Label>.

## Coming back to it

Finishing or skipping puts the introduction away for good. While a required step is missing, the settings button on the rail carries a small dot.
<Label>Settings › General</Label> has <Label>Show the introduction again</Label>, which also shows the hints again,
and <Label>What is ready on this machine</Label> with a check for each item.

The same list is printed by [`duckdock setup`](./setup.md) on the command line.

## Next

- [First project](./first-project.md): the check and prepare commands every task relies on.
- [First task](./first-task.md): follow a task through its pipeline and accept it.
- [Working through the main chat](../guides/main-chat.md): a day of work through the lead agent.
