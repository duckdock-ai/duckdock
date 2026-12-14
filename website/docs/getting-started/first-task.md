---
title: First task
description: Create a task from the chat or the command line, watch it go through its pipeline and accept the result.
---

# First task

There are two ways to give the agents work: tell the lead agent in the chat, or create a task yourself.

## Ask the lead agent

Open the project and write what you want done. The lead agent reads the repository, creates a task, gives it
to the agent that fits (Coder for a change, Researcher for a question, Reviewer for a check) and says why in its
answer. It never writes code itself: it has no file writes and no shell, so any work becomes a task.

## Or create the task yourself

On the board, or from the command line:

```sh
duckdock task create --project myproject --title "Fix the date format in the report" --description "…" --start
```

Without `--start` the task lands in the backlog. With it, the task is queued at once.

## Watch it go

```sh
duckdock status                           # what each project is doing
duckdock tasks myproject --status review  # the tasks that wait for you
```

On a new project a task goes to one agent. A task for Coder walks this route:

<Route label="A task for Coder">
  <Step by="agent" name="Coder" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="you" name="Your decision" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

1. DuckDock creates a branch and a working copy for the task and runs the project's prepare command in it.
2. Coder builds. When it finishes, DuckDock runs the project's check command. A failed check goes back to
   Coder with the output.
3. The task waits for you.

The new-task form and the card show this route in one line, "Coder → Project check → you → Merge"; a step
that has nothing to do (the check, when the project has no check command) is left out of it.

A task for Researcher or Reviewer, which change no files, is shorter: the agent works in the project folder
read-only, with no branch and no copy, and then the task waits for you. A pipeline with more steps (a review by
a second agent, CI, a pull request) is something you build with the lead agent or in the editor; see
[Pipelines](../concepts/pipelines.md).

## Accept or send back

Open the task. The report comes first: what was done, which checks ran, an answer on every acceptance
criterion, and what is not finished. Then the diff.

- **Apply changes**, when the task changed code: the next step merges it into the base branch, and the line
  above the button says so. An agent cannot merge by itself.
- **Accept result**, when there is nothing to merge: a research answer, a review, or a worker that found
  nothing to change ("No changes to the code. Read the result and accept it."). The task is done; there is no
  branch to clean up.
- **Return**, with a remark, and the task goes back to its agent with your words.

The task panel then says what happened and what follows ("Changes applied to main (3 files)", "Returned to
Coder with your note"), and the same line appears in the chat with the lead agent.

After **Apply changes** or **Accept result** you have five seconds to undo it before it goes through.

The same decisions are commands, so they can be run from a terminal:

```sh
duckdock run task.approve id=<task id>
```

Accepting never merges by itself: the merge is a step of the pipeline.

`duckdock run task.approve --shape` shows the input a command takes. See
[The command API](../reference/command-api.md).

## Where to watch from

The **For me** page on the rail shows what waits for you across the project: questions, work to accept,
decisions, stopped tasks. You can answer right on the card. The bell and your notification settings decide
how you hear about it. See [For me and notifications](../using/for-me-and-notifications.md).

## Next

- [Pipelines](../concepts/pipelines.md) explains how a task chooses its route.
- [Step types](../concepts/step-types.md) lists every step a pipeline can contain.
