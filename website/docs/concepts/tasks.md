---
title: Tasks
description: A task is the unit of work in DuckDock. Its states, what it carries and how it moves.
---

# Tasks

Everything somebody must do is a task. An agent takes it, it walks its route (one agent, or a pipeline), and
it ends with your decision. A task carries a feed of what the agent did, its report, the checks and the cost;
a task that changes code also has its own branch, working copy and diff.

## States

The engine keeps six states and decides what to do by them. The board shows them as project statuses, which
you can rename and extend; who may move a task between them is in [Statuses and the board](./statuses.md).

| State | Meaning | In `duckdock status` |
|---|---|---|
| `backlog` | Created, not started. | Backlog |
| `ready` | Queued: an agent picks it up as soon as one is free. | Queued |
| `running` | A step is being performed. | In progress |
| `review` | Waits for a person. | Needs you |
| `blocked` | Stopped, by a person or by DuckDock. | Stopped |
| `done` | Finished. | Done |

The board, the task panel, the settings and the command line call each state by the same word: Backlog,
Queued, In progress, Needs you, Stopped, Done. The project can rename them (see
[Projects](./projects.md#statuses-and-the-board)).

A task waits for a person when an agent asks a question, when a step is for a person, when an outcome has no
line to follow, or when DuckDock could not go further. The task panel says which, and offers what fits:

| What the task waits for | Buttons |
|---|---|
| An answer to the agent's question | **Answer** (your words go to the agent, which goes on) |
| A step that used up the agent's turns | **Run again**, **Raise the turn limit**, **Move to backlog** |
| A decision where DuckDock could not go further | **Run again**, **Move to backlog** |
| Your step of the route | **Accept** (or the words the step gives it), **Return** with a comment |
| Access the agent asked for | The access choices of the request |

A stopped task says who stopped it and when, and why when DuckDock did: "Stopped at 10:44 · DuckDock: the run
failed". **Run again** queues it and the agent goes on from the same point; **Move to backlog** parks it.

## Who moves a task

Agents and DuckDock move tasks between states: a free agent takes a queued task, a finished step hands it to
the next one, a question, a failure or a person step stops at you. You start work, answer, accept, return
and stop. Every move is written in the task's history with who made it, from where to where and why:
"DuckDock · In progress → Needs you · the step "Your decision" is yours", "You · Backlog → Done · no merge",
"Lead agent · Backlog → Queued · created and started". A task the lead agent created carries the mark *by the
lead agent* on its card.

On the board you can drag a card only where a person may move it: between Backlog and Queued, from Stopped
or Needs you back to work or to the backlog, from a running task to the backlog or to Stopped (the agent is
stopped), and into Done by hand. While you drag, the columns that refuse the card are dimmed and say *Agents
move tasks here*. Dropping a task into Done when its route still has a merge or a pull request ahead asks
first: the task becomes done, but its changes stay on its branch. The lead agent may only move a task between
Backlog and Queued.

**How statuses work** on the board bar says the same in one line and lists the project's rules as sentences,
built from its route: which step stands in which column, where a question or a failure goes. The same list is
under *Task statuses* in the project settings.

A message to a finished task asks first whether to re-open it: sending it starts the agent on the task again.

## What a task carries

The `task.create` command takes:

| Field | What it is |
|---|---|
| `project_id` | The project. Required. |
| `title` | Required. |
| `description` | The task statement. |
| `pipeline` | A pipeline to follow, when you want to name it. |
| `agent_id` | A worker to give it to, with no pipeline; with a pipeline, the agent of its steps set to the task's agent (see [Who works a step](./pipelines.md#who-works-a-step)). |
| `route_reason` | Why this pipeline or agent. Kept in the task feed so a person sees the choice. See [Agents and routes](./agents-and-routes.md#how-a-route-is-chosen). |
| `start` | `true` queues it at once. Otherwise it lands in the backlog. |
| `skills` | Skills attached to the task. |
| `pages` | Up to ten knowledge pages put into the prompt of the task agent in full. |
| `criteria` | Acceptance criteria: a list of statements the work must meet. |
| `needs` | Tasks this one waits for. The dispatcher does not take it from the queue until all of them are done. |
| `kind` | `task` or `epic`. |
| `parent_id` | The epic this task belongs to. |
| `props` | Values of the project's [task properties](./statuses.md#task-properties). |
| `inputs` | Values of the pipeline's start form. |
| `follow_up` | Set by the lead agent only when you asked it to go on by itself: what it will do once you accept the result. |

### Acceptance criteria

The worker and the reviewer get the criteria together with the description. The worker's report answers every
criterion with evidence, and a person marks them as met. If the worker itself reports an unmet criterion,
DuckDock returns the criteria to it once; a second such report goes on along the pipeline as it is.

### Epics

An epic unites the tasks of one goal. It has no route, the dispatcher does not take it, and its status follows
its tasks: done when all are done. There is one level of nesting: an epic does not go into an epic.

## The working copy

A task whose agent changes files runs in its own git worktree, on its own branch. Before the first agent,
DuckDock copies the project's carried files into it and runs the prepare command. If the agent ends without
changing anything, the copy and the branch are removed. A read-only agent with a task of its own reads the
project folder and gets no copy at all; see
[Tasks that change code and tasks that only read](./agents-and-routes.md#tasks-that-change-code-and-tasks-that-only-read).

Deleting a task first saves the contents of its working copy as a commit under `refs/duckdock/snapshots/<id>` in
the project repository. The snapshot lives 30 days and is returned as the branch `duckdock/restored-<id>` with the
`snapshot.restore` command. If the snapshot cannot be made, the task is not deleted.

After a step that may change files, DuckDock commits the work on the task's branch. The commit takes the task's
title, or, once a model is chosen for commit messages (`service_commits_model` or its account, see
[Configuration](../reference/configuration.md#settings)), a message in Conventional Commits form written from the
title, the step, the worker's report and the changed files. The repository's hooks do not run on these commits.

### The plan

An agent that keeps a plan (a to-do list it updates as it goes) shows it in the task feed as one entry that
changes in place, with how many items are done, and the task's working line names the item in progress. Every
runtime feeds the same plan, and DuckDock's own runtime keeps it through a compaction.

## The report

The account of the work is stored with the task: the last report of the worker (what was done, the checks, an
answer on every acceptance criterion, what is not finished), the last review, and the reason why DuckDock
holds the task. It is shown first in a task that waits for a person or is stopped.

A worker that finishes a work step without a report gets one request to report in the same session. If there
is still no report, the task goes on, and the account records that there was none.

## Commands on a task

| Command | What it does |
|---|---|
| `task.create` | Create a task. |
| `task.update` | Change its fields. |
| `task.message` | Send the task's agent a message. It continues the agent's session; a task that is not running is queued. |
| `task.steer` | Hand a running agent the messages that wait for it now, instead of after its run. See below. |
| `task.comment` | Leave a note for the people on the task. It does not wake the agent; the agent sees recent comments the next time it starts. |
| `ask.answer` | Answer a question an agent put to you: to run a command, use a tool, reach a host, change a path, or go on after repeated refusals. Only a person answers; the lead agent cannot. |
| `task.stop` | Stop it. |
| `task.approve` | Accept the work. |
| `task.reject` | Return the work. |
| `task.runFrom` | Put the task on a chosen step of its pipeline and queue it. |
| `task.undo` | Undo an accepted task with a reverse commit. |
| `task.archive`, `task.delete` | Take it off the board, or delete it. |

Run `duckdock commands task` for the full list with descriptions; see
[The command API](../reference/command-api.md).

### Messages while an agent works

A message to a running task waits until the run ends, then the agent continues with it. An agent on
DuckDock's own runtime can take it mid-run instead: <Label>Send now</Label> in the task chat (`task.steer`)
hands it over, and the agent reads it before its next step. What the run did not read when it ended goes back
to the waiting messages, so nothing is lost. Claude Code and Codex agents get messages only after their run.

### Running from a step

`task.runFrom` repeats a step or continues from the middle. The step receives what it received the last time
unless something newer is waiting for it. It refuses while the task is running, and for a person step. It is
always a new run by the pipeline version published now.

### Undoing an accepted task

The merge of a task is always a separate commit that names the branch. `task.undo` makes a reverse commit and
erases nothing; if later changes touch the same lines, the undo is cancelled entirely and the base branch
stays as it was. Only a person can undo.
