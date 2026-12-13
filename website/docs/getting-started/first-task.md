---
title: First task
description: Create a task from the chat or the command line, watch it go through its pipeline and accept the result.
---

# First task

There are two ways to give the agents work: tell the lead agent in the chat, or create a task yourself.

## Ask the lead agent

Open the project and write what you want done. The lead agent reads the repository, creates a task, chooses a
pipeline for it and names the pipeline in its answer. It never writes code itself: it has no file writes and
no shell, so any work becomes a task.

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

On a new project the task follows the *Regular task* pipeline:

<Route label="The Regular task pipeline">
  <Step by="agent" name="Build" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="agent" name="Code review" kind="review" />
  <Step by="you" name="Acceptance" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

1. DuckDock creates a branch and a working copy for the task and runs the project's prepare command in it.
2. The worker agent builds. When it finishes, DuckDock runs the project's check command. A failed check goes
   back to the worker with the output.
3. The reviewing agent reads the change. It passes it, or returns it with remarks for another round.
4. The task waits for you.

## Accept or send back

Open the task. The report comes first: what was done, which checks ran, an answer on every acceptance
criterion, and what is not finished. Then the diff.

- **Accept** lets the task go on. In the *Regular task* pipeline the next step merges it into the base branch;
  the line above the button says what follows. An agent cannot merge by itself.
- **Return with a remark**, and the task goes back to the beginning of its pipeline with your words.

After **Accept** you have five seconds to undo it before it goes through.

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
