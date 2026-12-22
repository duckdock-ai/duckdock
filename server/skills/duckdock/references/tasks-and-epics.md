# Tasks, epics (stories) and their phases, task states, the board and its statuses, drafts

## Tasks

Everything somebody must do is a task. An agent takes it, it walks its route (one agent, or a pipeline), and
it ends with your decision. A task carries a feed of what the agent did, its report, the checks and the cost;
a task that changes code also has its own branch, working copy and diff.

### States

The engine keeps six states and decides what to do by them. The board shows them as project statuses, which
you can rename and extend; who may move a task between them is in Statuses and the board.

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
Projects).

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

### Who moves a task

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

#### Many tasks at once

Tick the cards of the board or the rows of the table (shift-click picks a run, the box of a column or a group
picks all of it) and a bar shows only the moves at least one of them can take: *Stop and discuss*,
*Move to backlog*, *Stop*, *Start*, *Move to Done*, archive
and release. Pointing at a move says how many tasks it skips and why. The menu of one card or row lists
"Move to …" for each column a person may move it to. The command behind the bar is `tasks.update`, one result per
task.

#### Stop and discuss

*Stop and discuss*, in the menu of a running or queued task and first in the bar, stops the work to
talk it over: a running task goes to Stopped with its working copy, branch and agent session kept, a queued one
goes back to the backlog. For one task its thread with the lead agent opens; for several, one new conversation
does, and its first line says who stopped what. A stopped task's menu then reads *Continue*, and the
next run goes on from the kept session. The command is `task.discuss`; the lead agent runs it when you say "stop
that and let's talk".

### The task panel

A task opens on *Overview*, whatever its state:

- **The route** at the top is the same small diagram the pipeline list draws, with the state of each step:
  passed, going, waiting for a decision, failed, skipped or not reached, a ×N on a step that ran more than once,
  and who decides at a person step. Clicking it opens *Run*.
- **What now.** The head says what the task waits for, with its one main action, or, while it runs, which agent
  works on which step, what it does now and for how long.
- **The brief.** Once a step agent starts, Overview shows what it was sent, word for word: the step's
  instructions, the description, the criteria, the comments and the limits, with the project context folded
  under it. Before the task starts, the editable description stands there instead.
- **The tabs** carry what each place holds: the report says how fresh it is, *Changes* the lines
  added and removed, *Run* when the last run started, *Diagrams* how many there are.
  *Run* lists the runs, newest first and open; each earlier run is one line with its status,
  agents, time and spend, and opens on a click.
- **The head** is the close button, the state, the agent's duck and name, and one menu. The menu holds the
  task's moves, *Catch up*, *Full width*, the side column of properties, the link and
  the previous and next task (<kbd>⌥↑</kbd> <kbd>⌥↓</kbd>).
- **The side column** holds each property once: the route, the working copy, the step's agent, what the task
  waits for, skills, knowledge, epic and how it runs. An empty description is one quiet
  *Add a description* line.

On a wide screen the text of the task keeps a readable width and the side column stays at the edge. Below
900 pixels *Full width* gives the task the whole screen.

### The task's thread

*Chat and events* is the one place to talk about a task. It shows, in order of time, the brief each
step got, what its agents asked and reported, your messages and the lead agent's replies about the task. Each
person has their own thread with the lead agent per task; nobody sees another person's.

- While a step agent runs, what you write goes to that agent (`task.message`).
- Otherwise it goes to the lead agent, in your thread, with the task in view and with your rights
  (`task.talk`). The field's placeholder says which.
- What waits for you on the task sits at the end of the thread and is answered there with the same buttons as
  on *For me*: accept, return with a remark, answer the agent's question, run again, the agent's
  access requests, and the lead agent's proposals and questions.
- The line of your decision ("Changes applied to main (3 files)") goes into this thread. The main chat keeps
  only the line that links to the task.

### What a task carries

The `task.create` command takes:

| Field | What it is |
|---|---|
| `project_id` | The project. Required. |
| `title` | Required. |
| `brief` | The task brief: `objective`, `deliver`, `scope` and `check`. See The task brief. |
| `description` | Free text beside the brief: context, constraints, what was tried. |
| `pipeline` | A pipeline to follow, when you want to name it. |
| `agent_id` | A worker to give it to, with no pipeline; with a pipeline, the agent of its steps set to the task's agent (see Who works a step). |
| `route_reason` | Why this pipeline or agent. Kept in the task feed so a person sees the choice. See Agents and routes. |
| `start` | `true` queues it at once. Otherwise it lands in the backlog. |
| `skills` | Skills attached to the task. |
| `pages` | Up to ten knowledge pages put into the prompt of the task agent in full. |
| `criteria` | Acceptance criteria: a list of statements the work must meet. |
| `needs` | Tasks this one waits for. The dispatcher does not take it from the queue until all of them are done. |
| `kind` | `task` or `epic`. |
| `parent_id` | The epic this task belongs to. |
| `props` | Values of the project's task properties. |
| `inputs` | Values of the pipeline's start form. |
| `follow_up` | Set by the lead agent only when you asked it to go on by itself: what it will do once you accept the result. |

#### The task brief

Four short fields say what a task is for, so that the worker, the reviewer and the last check read the same thing:

| Field | What it says |
|---|---|
| `objective` | Why the task exists: the outcome it serves. |
| `deliver` | What the task hands back: a change, an answer, a page, a decision. |
| `scope` | Where it may change things: the folders or files, or nothing for work that only reads. |
| `check` | How to check it is done: a command, a behaviour to see, the question the result answers. |

The lead agent fills them whenever it creates a task, and asks again when one is missing. The worker and a review
step get the brief first, before the description. A pipeline step reads the fields as `{{task.objective}}`,
`{{task.deliver}}`, `{{task.scope}}` and `{{task.check}}`, so the last check of a pipeline can be given how to check
it. The task's Overview opens with them, right under its state, as short lines in plain words: *Why*,
*What to hand back*, *Where it may change things* and *How to check it*. A click
on a line changes it in place. A task without a brief, usually one made by hand, shows one quiet line instead,
*Add a brief — why this task exists and how to check it’s done*, which opens all four fields at once,
each with an example; a partly filled brief keeps the empty ones behind one "Add …" line. The scope is told to the
agent, not enforced: an agent that needs to change more says so in its report.

From the command line:

```sh
duckdock run task.update id=<task id> 'brief={"check":"bun test cart passes"}'
```

#### Acceptance criteria

The worker and the reviewer get the criteria together with the description. The worker's report answers every
criterion with evidence, and a person marks them as met. If the worker itself reports an unmet criterion,
DuckDock returns the criteria to it once; a second such report goes on along the pipeline as it is.

#### Epics

An epic unites the tasks of one goal. It has no route and the dispatcher does not take it. It stands where its
tasks are: In progress while any of them works or waits for a person, Done when all are done, Backlog while all
wait in the backlog or the queue, Stopped when some are stopped and none works. Its lane on the board shows done of
total. There is one level of nesting: an epic does not go into an epic. *How it runs* on an epic holds
for its tasks that have no setting of their own; see
Supervised or autonomous.

An epic can hold tasks of several projects: "change the API in server, then the screen in web" is one epic with a
task in each project, the web one waiting for the server one. The epic lives in one project (the lead agent puts it
in the home project of the conversation), and each task lives, branches and opens its pull request in its own. The
epic's panel lists its tasks by project, each with its branch or pull request, and *Epic* in a task's
panel offers the epics of every project. A goal you give the lead agent over such an epic counts the tasks and the
spend of every project they live in.

### The working copy

A task whose agent changes files runs in its own git worktree, on its own branch. Before the first agent,
DuckDock copies the project's carried files into it and runs the prepare command. If the agent ends without
changing anything, the copy and the branch are removed. A read-only agent with a task of its own reads the
project folder and gets no copy at all; see
Tasks that change code and tasks that only read.

Deleting a task first saves the contents of its working copy as a commit under `refs/duckdock/snapshots/<id>` in
the project repository. The snapshot lives 30 days and is returned as the branch `duckdock/restored-<id>` with the
`snapshot.restore` command. If the snapshot cannot be made, the task is not deleted.

After a step that may change files, DuckDock commits the work on the task's branch. The commit takes the task's
title, or, once a model is chosen for commit messages (`service_commits_model` or its account, see
Configuration), a message in Conventional Commits form written from the
title, the step, the worker's report and the changed files. The repository's hooks do not run on these commits.

#### The plan

An agent that keeps a plan (a to-do list it updates as it goes) shows it in the task feed as one entry that
changes in place, with how many items are done, and the task's working line names the item in progress. Every
runtime feeds the same plan, and DuckDock's own runtime keeps it through a compaction.

### The report

The account of the work is stored with the task: the last report of the worker (what was done, the checks, an
answer on every acceptance criterion, what is not finished), the last review, and the reason why DuckDock
holds the task. It is shown first in a task that waits for a person or is stopped.

A worker that finishes a work step without a report gets one request to report in the same session, also when
it ended with a message. If there is still no report, the task goes on: its last message, cut at a whole word,
stands as the account, marked as no report. A read-only agent's last message is its answer and is taken
without the request.

### Commands on a task

| Command | What it does |
|---|---|
| `task.create` | Create a task. |
| `task.update` | Change its fields. |
| `task.talk` | Write in the task's thread: to the running agent, otherwise to the lead agent in your thread. |
| `task.discuss` | Stop running or queued tasks to talk them over, and open the thread. |
| `task.set_autonomy` | Set how the task or epic runs: supervised or autonomous. |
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
The command API.

#### Messages while an agent works

A message to a running task waits until the run ends, then the agent continues with it. An agent on
DuckDock's own runtime can take it mid-run instead: *Send now* in the task's thread (`task.steer`)
hands it over, and the agent reads it before its next step. What the run did not read when it ended goes back
to the waiting messages, so nothing is lost. Claude Code and Codex agents get messages only after their run.

#### Running from a step

`task.runFrom` repeats a step or continues from the middle. The step receives what it received the last time
unless something newer is waiting for it. It refuses while the task is running, and for a person step. It is
always a new run by the pipeline version published now.

#### Undoing an accepted task

The merge of a task is always a separate commit that names the branch. `task.undo` makes a reverse commit and
erases nothing; if later changes touch the same lines, the undo is cancelled entirely and the base branch
stays as it was. Only a person can undo.

## Statuses and the board

The board shows the tasks of a project in columns. Each column is a **status**: a name and a colour that
belong to the project. Behind every status is one of six **engine states**, and the engine decides what to do
with a task only by its state.

### The default columns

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

### Your own statuses

A project can have up to 24 statuses. Several can stand for the same engine state: for example "In review"
and "In QA", both `running`. The first status of a state is where tasks in that state land. The others are
given to pipeline steps: a step can name a status, and a task shows that status while it stands on the step.
A task that is only queued for the first step of its pipeline still shows the first status of `ready`.

Edit them in *Settings › Project › Fields and statuses*, under *Task statuses*:
name, *Means* (the engine state) and colour per row, and drag a row by its handle to reorder it. The same
change is the command `project.statuses`, which the lead agent can propose as a draft.

The board can also lay its columns out by the steps of the project's pipeline instead of by status:
*Display*, then *Group by* *Flow steps*. The list groups its rows the same way.
Tasks waiting in the backlog, the queue and done keep their own columns at the ends.

### Task properties

Next to the statuses, under *Task properties*, a project keeps fields for its tasks: a choice
(such as priority or type), text, a number, a date or a checkbox. They appear on the task page, as columns and
filters of the table, and agents see them. The queue follows the first property named "priority". A choice
property named *Type* can bind each of its values to a pipeline, so a new task of that type takes it (see
How a route is chosen).

### Who moves a task

A status is not stored in the task: it is computed from the engine state and the step the task stands on.
So "moving a task" means changing its engine state, and that is done by three kinds of actors with different
rights.

#### The dispatcher

Only the dispatcher puts a task into `running`. It takes queued tasks while the project has free slots, runs
the current step, and follows the line of the step's outcome. When a step waits for a person, an agent asks a
question, an outcome has no line, or the rework rounds run out, the dispatcher puts the task in `review`.
When the route ends, the task is `done`. A failure, a spending limit or a refused preparation puts it in
`blocked`.

#### A person

You can move a task to any state except `running`:

- drag a card to another column of the board, pick "Move to …" in the menu of a card or a table row, or change
  its status on the task page;
- pick many tasks and move them together with the bar (see Many tasks at once);
- dropping a card on In progress queues it (`ready`): the dispatcher starts it when a slot is free;
- moving a running task stops its agent first;
- accept, return or answer a task that waits for you; see Review and acceptance;
- *Stop* puts a running task in `blocked`, with its working copy kept; *Stop and discuss*
  does the same and opens the task's thread with the lead agent (see Stop and discuss).

The command behind a move is `task.update` with a `status`; behind a stop, `task.stop`.

#### The lead agent

By changing the status, the lead agent may only park a task in the backlog or queue it. A task it creates stays
in the backlog until you ask it to start the task, say go, or move it yourself. Accepting, returning,
stopping or undoing a task needs a person's yes: the lead agent asks in the chat, or proposes a decision with
options, and the command then runs on behalf of the person who agreed. A message from the lead agent to a
finished task does not reopen it.

#### Task agents

A task agent never changes the state of its own task. It can create follow-up tasks; they wait in the backlog
unless the project lets agents start them (`agents_start`, see Projects).

## Drafts from the lead agent

Some things in DuckDock belong to you: agents, pipelines, board statuses, skills, project settings, scheduled
starts and environments. The lead agent can propose changes to them, but it never saves them itself. It shows
you a **draft**, and the change is saved only when you say yes.

### What you see

First the lead agent asks what is yours to decide, if your request did not settle it: what work an agent is
for, which model it runs on, whether it may change files, whether it may reach the internet. Then it proposes
the change. DuckDock shows it in one of two ways:

- **In the real form.** When the change has a screen of its own (the form of an agent, the pipeline editor, a
  project setting), the pointer of the lead agent opens that screen, fills the fields one by one in front of
  you (*Lead agent fills in*) and stops at the save button (*Lead agent waits for your answer*).
  A note under the form says *Lead agent proposes this. Nothing is saved yet.*
- **As a list of changes.** When the draft holds several changes, or a change with no screen of its own, a
  *Draft* card lists them. A change to a text shows *What changes* as a diff. With
  several changes, each has a switch, so you can save some and leave out the rest
  (*Save the chosen 3*).

In both cases you can edit the values before saving. The chat asks the same question at once: save it, or
write what to change.

An agent for a discipline, such as 3D, animation, world logic or tests, comes with skills of that discipline.
Before it drafts one, the lead agent looks through the skills installed here (`skill.list`) and what the added
marketplaces offer (`marketplace.plugins`). It puts the installed skills that fit into the agent's skills in the
draft, with a line on why each fits, and you keep or turn off each one in the form before saving. A
marketplace plugin that would fit is named in its answer with an offer to install it; installing asks you
first.

The pointer moves only when you let it. If the switch *The agent may switch the panel to what it talks about*
is off, or you are busy in the panel, a notice *Lead agent proposes a draft* offers to open it
instead.

### Your answer

| You | What happens |
|---|---|
| Press *Save* in the form or on the card, or answer *Save* in the chat | DuckDock runs the commands of the draft on your behalf, with the values you left in it. |
| Answer *Do not save*, or press it under the form | Nothing is saved. The lead agent is told not to save it another way and asks what you want instead. |
| Write what to change | Nothing is saved yet. The lead agent changes the draft and shows it again. |
| Save the form yourself, with your own edits | The draft closes as saved. The lead agent is told to read the result back before relying on it. |

A draft holds up to 12 changes. Only one draft is open in a project at a time. When nobody is at the screen,
the lead agent proposes nothing and says in its answer what it would have proposed.

### What a draft can never do

A draft is your yes to the change it shows, not a key to everything. The rules of each command still apply
when you save it:

- **Repository trust.** Whether agents may load the repository's own Claude Code settings
  (`repo_settings`) is changed only by a person in the project settings. A saved draft that tries to turn it
  on is refused.
- **Rights.** A draft saves with the rights of the person who saved it. A person who may not manage DuckDock
  cannot save a change that needs it.
- **The usual checks.** A pipeline that tasks are going through, a skill pinned by a person, a skill text with
  dangerous instructions: whatever a command refuses for you, it refuses in a draft too, and the lead agent is
  told why.

### Which commands go through a draft

For the lead agent these commands are draft only:

| Area | Commands |
|---|---|
| Agents | `agent.create`, `agent.update` |
| Process | `project.statuses`, `pipeline.save`, `pipeline.graph`, `project.pipeline` |
| Project | `project.update`, `environment.save`, `trigger.save` |
| Skills | `skill.create`, `skill.edit`, `skill.patch`, `skill.learn`, `skill.enable`, `skill.pin`, `skill.import`, `skill.file.write`, `skill.file.remove` |

The same commands from you, from the interface, the command line or an outside connection, run at once as
usual.

### Commands

| Command | What it does |
|---|---|
| `draft.save` | Save the open draft, with the changes you chose and edited, or record that you saved it from the form. |
| `draft.discard` | Close the open draft without saving. |
