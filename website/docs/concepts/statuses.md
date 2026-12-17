---
title: Statuses and the board
description: The columns of the board, the six engine states behind them, and who moves a task from one to another.
---

# Statuses and the board

The board shows the tasks of a project in columns. Each column is a **status**: a name and a colour that
belong to the project. Behind every status is one of six **engine states**, and the engine decides what to do
with a task only by its state.

![The board with the columns Backlog, Queued, In progress, Needs you, Stopped and Done](/img/screens/board.png)

## The default columns

A new project has one status per engine state:

| Column | Engine state | What it means |
|---|---|---|
| Backlog | `backlog` | Created, not handed to agents yet. |
| Queued | `ready` | Waits for a free slot. The dispatcher picks it up. |
| In progress | `running` | An agent or DuckDock works on it. A pipeline step shows on the card as a label. |
| Needs you | `review` | Waits for your decision or your answer. |
| Stopped | `blocked` | Stopped by a person, an error or a limit. It needs a person. |
| Done | `done` | Accepted. |

The Stopped column stays in its place even when it is empty.

Each status has a colour from a fixed set (gray, blue, orange, purple, green, red, yellow). Every engine state
needs at least one status. If you remove the last status of a state, DuckDock adds the default one back.

## Your own statuses

A project can have up to 24 statuses. Several can stand for the same engine state: for example "In review"
and "In QA", both `running`. The first status of a state is where tasks in that state land. The others are
given to pipeline steps: a step can name a status, and a task shows that status while it stands on the step.
A task that is only queued for the first step of its pipeline still shows the first status of `ready`.

Edit them in <Label>Settings › Project › Fields and statuses</Label>, under <Label>Task statuses</Label>:
name, <Label>Means</Label> (the engine state) and colour per row, and drag a row by its handle to reorder it. The same
change is the command `project.statuses`, which the lead agent can propose as a [draft](./drafts.md).

The board can also lay its columns out by the steps of the project's pipeline instead of by status:
<Label>Display</Label>, then <Label>Group by</Label> <Label>Flow steps</Label>. The list groups its rows the same way.
Tasks waiting in the backlog, the queue and done keep their own columns at the ends.

## Task properties

Next to the statuses, under <Label>Task properties</Label>, a project keeps fields for its tasks: a choice
(such as priority or type), text, a number, a date or a checkbox. They appear on the task page, as columns and
filters of the table, and agents see them. The queue follows the first property named "priority". A choice
property named *Type* can bind each of its values to a pipeline, so a new task of that type takes it (see
[How a route is chosen](./agents-and-routes.md#how-a-route-is-chosen)).

## Who moves a task

A status is not stored in the task: it is computed from the engine state and the step the task stands on.
So "moving a task" means changing its engine state, and that is done by three kinds of actors with different
rights.

### The dispatcher

Only the dispatcher puts a task into `running`. It takes queued tasks while the project has free slots, runs
the current step, and follows the line of the step's outcome. When a step waits for a person, an agent asks a
question, an outcome has no line, or the rework rounds run out, the dispatcher puts the task in `review`.
When the route ends, the task is `done`. A failure, a spending limit or a refused preparation puts it in
`blocked`.

### A person

You can move a task to any state except `running`:

- drag a card to another column of the board, pick "Move to …" in the menu of a card or a table row, or change
  its status on the task page;
- pick many tasks and move them together with the bar (see [Many tasks at once](./tasks.md#many-tasks-at-once));
- dropping a card on In progress queues it (`ready`): the dispatcher starts it when a slot is free;
- moving a running task stops its agent first;
- accept, return or answer a task that waits for you; see [Review and acceptance](./review-and-acceptance.md);
- <Label>Stop</Label> puts a running task in `blocked`, with its working copy kept; <Label>Stop and discuss</Label>
  does the same and opens the task's thread with the lead agent (see [Stop and discuss](./tasks.md#stop-and-discuss)).

The command behind a move is `task.update` with a `status`; behind a stop, `task.stop`.

### The lead agent

By changing the status, the lead agent may only park a task in the backlog or queue it. A task it creates stays
in the backlog until you ask it to start the task, say go, or move it yourself. Accepting, returning,
stopping or undoing a task needs a person's yes: the lead agent asks in the chat, or proposes a decision with
options, and the command then runs on behalf of the person who agreed. A message from the lead agent to a
finished task does not reopen it.

### Task agents

A task agent never changes the state of its own task. It can create follow-up tasks; they wait in the backlog
unless the project lets agents start them (`agents_start`, see [Projects](./projects.md#settings)).
