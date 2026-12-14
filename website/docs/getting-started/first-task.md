---
title: First task
description: Create a task from the chat, the board or the command line, watch it go and accept or apply the result.
---

# First task

There are two ways to give the agents work: tell the lead agent in the chat, or create a task yourself.

## Ask the lead agent

Open the project and write what you want done. The lead agent reads the project, creates a task, gives it to the
agent that fits (Coder for a change, Researcher for a question, Reviewer for a check) and says why in its answer.
It never writes code itself: it has no file writes and no shell, so any work becomes a task. See
[The lead agent](../concepts/lead-agent.md).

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

The board has six columns: <Label>Backlog</Label>, <Label>Queued</Label>, <Label>In progress</Label>,
<Label>Needs you</Label>, <Label>Stopped</Label> and <Label>Done</Label>. DuckDock moves the task between them as it works; you move it
out of <Label>Needs you</Label> with your decision. See [Statuses](../concepts/statuses.md).

On a new project a task goes to one agent. A task for Coder walks this route:

<Route label="A task for Coder">
  <Step by="agent" name="Coder" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="you" name="Your decision" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

1. DuckDock creates a branch and a working copy for the task and runs the project's prepare command in it.
2. Coder works. When it finishes, DuckDock runs the project's check command. A failed check goes back to Coder
   with the output.
3. The task waits for you.

The new-task form and the card show this route in one line, "Coder → Project check → you → Merge"; a step
that has nothing to do (the check, when the project has no check command) is left out of it.

If Coder finishes without changing any file, DuckDock removes the copy and the branch, and the task waits for you
with "No changes to the code. Read the result and accept it."

A task for Researcher or Reviewer, which change no files, is shorter: the agent reads the project folder as it
is, with no branch and no copy, and then the task waits for you. A pipeline with more steps (a review by a second
agent, CI, a pull request) is something you build with the lead agent or in the editor; see
[Pipelines](../concepts/pipelines.md).

## Accept or send back

Open the task. The report comes first: what was done, which checks ran, an answer on every acceptance criterion,
and what is not finished. Then the diff, when there is one.

The button says what your decision does:

- <Label>Apply changes</Label>, when a merge is the next step: the changes go into the base branch, and the line
  above the button names the steps that follow. An agent cannot merge by itself.
- <Label>Accept result</Label>, when there is nothing to merge: a research answer, a review, or a worker that
  changed nothing. The task is done.
- <Label>Accept</Label>, in a pipeline of your own where the next step is not a merge: the task goes on along it,
  and the line above the button says where its branch is kept.
- <Label>Return with a remark</Label>, and the task goes back to its agent with your words.

After you decide, a line at the bottom of the window gives you five seconds: <Label>Undo</Label> takes the
decision back, <Label>Now</Label> sends it at once. Then the task panel says what happened and what follows,
such as "Changes applied to main (3 files)" or "Returned to Coder with your note", and the same line appears in the
chat with the lead agent.

After a merge the task panel offers <Label>Undo</Label> once more: it takes the task's changes out of the base
branch with a commit of its own, and keeps the task's branch.

The same decisions are commands, so they can be run from a terminal:

```sh
duckdock run task.approve id=<task id>
```

`duckdock run task.approve --shape` shows the input a command takes. See
[The command API](../reference/command-api.md).

## Where to watch from

The <Label>For me</Label> page on the rail shows what waits for you across the project: questions, work to
accept, decisions, stopped tasks, knowledge to confirm. You can answer right on the card. The bell and your
notification settings decide how you hear about it. See
[For me and notifications](../using/for-me-and-notifications.md).

## Next

- [Agents and routes](../concepts/agents-and-routes.md) explains how a task gets its agent and its route.
- [Step types](../concepts/step-types.md) lists every step a pipeline can contain.
