---
title: Projects
description: What a project is in DuckDock, where its files live and which settings it carries.
---

# Projects

A project is one body of work the agents act on: a repository, a folder, or only tasks and knowledge. It owns
its tasks, its knowledge pages, its board and its settings.

## Where the work is kept

The kind of place is not stored anywhere: DuckDock derives it from the project's path.

| Place | How DuckDock treats it |
|---|---|
| Repository | A branch and a working copy per task that changes code, and a merge into the base branch. |
| Plain folder | DuckDock keeps a shadow repository in its own data folder (`shadows/`), without creating a `.git` in your folder. The state of the folder is recorded as a commit before a working copy is created, before the base is brought in and before a merge. |
| No folder | DuckDock keeps an ordinary repository for the project in its data folder (`workspaces/`). |

Because all three end as a repository, the diff, acceptance, rollback and a branch per task work the same way
everywhere.

Deleting a project does not touch your disk. What DuckDock kept on its side is listed by the command
`leftovers.list` and removed, one record at a time, with `leftovers.remove`.

## The state of a project

<Label>State</Label> under <Label>More sections</Label> on the rail (<kbd>G</kbd> then <kbd>S</kbd>) answers "where are we" without asking anyone:

- four counts at the top: running, waiting for a person, stuck, and done of total; each opens its place;
- <Label>Where the work is</Label>: every epic with done of total and its tasks, the ones someone has to act on
  first, done tasks folded away, and the tasks in no epic. An epic that holds tasks of other projects is shown
  whole, each such task with its project's name;
- <Label>In epics of other projects</Label>: the tasks of this project that belong to an epic of another
  project, under that epic;
- <Label>Agents now</Label>: each running task with its agent, step, time and what it does;
- <Label>Waiting for a person</Label>: what is stuck or waits, and for what;
- <Label>What exists</Label>: the plan, the knowledge areas with their pages, the latest decisions and the diagrams;
- <Label>What changed</Label> in the last seven days: tasks done, decisions made, diagrams drawn or updated.

Every row opens its place, and a diagram opens full screen. Ask the lead agent "where are we?" and it answers
from the same data (`report.state`) and opens the screen beside the chat.

![The State screen: counts, where the work is, agents now, what exists and what changed](/img/screens/state.png)

With several projects, one line in the header counts over all of them: running, waiting for you and stuck. A
count that is zero is left out, and the line disappears when all are. It opens a list by project, and each count
opens its place in that project.

<Label>For me</Label> and <Label>State</Label> also have a switch at the top, <Label>This project</Label> or
<Label>All projects</Label>. Over all projects, For me lists what waits for you project by project, and State shows
the work of every project with the counts added up and every running agent and waiting task named with its project.
A task of another project, opened from anywhere, opens in the panel beside what you look at; the window stays in
its project, and so does the chat.

## Settings

Project settings are changed in <Label>Settings › Project</Label>, grouped into <Label>Basics</Label>,
<Label>Code and checks</Label>, <Label>Access and environments</Label>, <Label>Automation</Label>,
<Label>Spending</Label>, <Label>Notifications</Label>, <Label>Fields and statuses</Label> and <Label>Data</Label>,
or with the `project.update` command. Only what is given changes. The lead agent cannot save a project setting
itself: it proposes the change as a [draft](./drafts.md) and saves it only when you say yes.

| Setting | What it is |
|---|---|
| `name`, `icon` | The name, and one emoji shown beside it. |
| `base_branch` | The branch tasks start from and are merged into. |
| `pipeline_id` | The default pipeline of the project. None by default: tasks go to one agent. See [Agents and routes](./agents-and-routes.md). |
| `slots` | How many agents work at once in this project. |
| `prepare_command` | Run once in the fresh working copy of every task before its first agent, for example to install dependencies. |
| `check_command` | What the *Check* step runs. |
| `carried` | Paths inside the repository that git ignores, such as `.env`, copied into the fresh working copy of every task before the prepare command. A path git does not ignore is not copied. |
| `task_budget_tokens`, `daily_budget_tokens`, `weekly_budget_tokens` | Limits in tokens weighted by the price of each run's model, for one task, for the project per day and for the project over the last seven days; `0` means none. A run does not start past a limit, and a running one stops at its next tool call. See [Tokens and spending](./tokens-and-spend.md). |
| `isolation` | `on` or `off`. See [Sandbox and isolation](./isolation.md). |
| `hosts` | Names the shell of an isolated agent may reach, such as `registry.npmjs.org` or `*.github.com`, and ports of this machine, such as `localhost:5432` or `localhost:*`. When an agent needs another host, it asks you. |
| `repo_settings` | `off` (default) or `on`. On: agents load the repository's `.claude/settings.json`, with its hooks, permissions, environment variables, skills, commands and subagents. Hooks run outside the sandbox of the task, so they are loaded only as the base branch has them: when a task changed `.claude/` or `.mcp.json` in its working copy, its next run starts without the repository settings, and the task feed says so. Off: agents read only the repository's `AGENTS.md` and `CLAUDE.md`. Only a person can change it; the lead agent and task agents are refused, even from a confirmed draft. |
| `archive_days` | How long finished tasks stay on the board; `0` for always. |
| `copy_days` | How many days the working copy of a finished task stays on this machine; `0` removes it at once, `keep` never by age. One day for a new project; a project made before the setting existed keeps its copies until you turn the rule on. See [Working copies on disk](#working-copies-on-disk). |
| `notify` | Which task events the lead agent hears about with the person's next message: a decision is needed, an agent asks, a task stopped, a task is done. How each person is told is their own [notification settings](../using/for-me-and-notifications.md). |
| `agents_start` | `on`: subtasks a task agent proposes start at once, within slots and spending limits. Otherwise they wait in the backlog. |
| `queue_overlaps` | `apart` (default): when several tasks wait for a free slot, one that changes none of the files a running task changes starts first, so tasks on the same files run one after another. Priority still comes first, and overlapping tasks start when nothing else waits. `together`: priority and age only. |
| `statuses` | The columns of the board: Backlog, Queued, In progress, Needs you, Stopped and Done. *Display → Group by → Flow steps* lays the board out by the steps of the project's pipeline instead. See [Statuses and the board](./statuses.md). |
| `properties` | Fields of the project's tasks, such as priority and type. See [Task properties](./statuses.md#task-properties). |

### Prepare command

If the prepare command fails, the working copy is removed, the task stops with the output of the command, and
the next start begins the preparation again.

### Working copies on disk

A task that changes code works in its own copy of the repository, and the copy grows with what git ignores:
dependencies (`node_modules`, `.venv`), build output (`target`, `dist`). Once a task is done, DuckDock removes its
copy after `copy_days` days, with everything in it; the branch stays, so the merge can still be undone. A project
set to `keep` (every project made before this setting) keeps finished copies until you clean them up or turn the rule
on with *Remove after a day* in the same place. A merge step
set to remove the copy (*After merging*) does it at once.

A copy that still holds uncommitted work is never removed by the rule. The task's merge line says
*copy kept: it has uncommitted changes*, and *Settings › Project › Data › Task working copies* shows it in one
line with the space all task copies take. **Clean up** there removes the copies of every finished task now, and keeps
the uncommitted work of each as a snapshot (see *Snapshots*). The same are the commands `project.copies`, which lists
the copies with their size, and `project.copies_clean`, which the lead agent runs after asking you.

### Spending limits

Every model run is recorded with its kind, its project and the model it ran on. A project has three limits:
per task, per day and over the last seven days, all off by default. Before every run of a task agent DuckDock
checks them: past a limit the run does not start, the task stops with an explanation and waits for a person. A
run that crosses a limit while it works stops at its next tool call, and the task waits for you with the
reason; its session is kept, so after you raise the limit it goes on from where it stopped. The tokens of
sub-agents an agent starts count toward the same limits. Past the daily or weekly limit the lead agent does
not answer either, nor does the memory review of a conversation run: the chat says so in a line that costs
nothing. The board and the task panels still show what happened.

Limits count tokens by what they cost, and every run by the price of its own model. Spending is counted in the
tokens the model reports, never in estimated money. How the weights are set and where spending is shown is in
[Tokens and spending](./tokens-and-spend.md); the [Week view](../using/week.md) compares one week with the one
before.

### Slots

Agents and DuckDock's own steps queue separately. Agents take the project's `slots`. Checks, commands and
merges take the DuckDock setting <Setting>own_step_slots</Setting> (4 by default), so a long check does not hold an agent's
slot. On top of that, only <Setting>machine_checks</Setting> check steps (the project check, commands, sync and
merge, 1 by default) run at once on the whole machine, so tests do not take every core while you work. A step that
waits for a person takes no slot.

## Facts from the repository

What can be read from the repository is not asked of you. The command `project.repository` downloads nothing
and changes nothing: it reads the remote address, the default branch, how far the base branch is ahead of and
behind the remote as of the last fetch, and the prepare and check commands the files suggest.

### Rules files

Agents read the repository's `AGENTS.md` (or `.claude/AGENTS.md`) and `CLAUDE.md`, and the same files in
deeper folders. The files form one chain from the root of the repository down to the folder the agent works
in, root first: a deeper file applies to its own folder and wins where it says something else. A deeper folder
is read the first time the agent touches a file in it (reads it, changes it, or names it in a shell command),
and its rules come to the agent as a note beside the tool result, so the start of every request stays the
same. A runtime that reads some of these files by itself is not given them twice.

A task agent reads these files, the guides under `docs/agents` and the glossary as they are where its task
branched from the base branch, never as the task changed them. A change that rewrites `AGENTS.md` does not
change the rules its own coder and reviewer follow; the coder sees its edits to the file only as changes, and
they become rules once the change is merged. When a task changes `AGENTS.md` or `CLAUDE.md`, Claude Code and
Codex do not read those files themselves for that task: DuckDock gives them the base version, and the task feed
says so.

A file larger than 40 KB is cut there, and the task feed says which file was cut and how much the agents read;
`project.repository` lists such files at the root too.

## Statuses and the board

The engine has six task states. The statuses you see on the board are project data: a name, a colour and the
engine state the status stands for (*Means* in the settings). A pipeline step can name a status, so a task
shows that status while it stands on the step. See [Statuses and the board](./statuses.md).

## Project commands

A project can keep the commands you run all the time: a dev server, tests in watch mode, a build. Each has a
name and a shell line. Add them in the project settings, or ask the lead agent: "add a dev command that runs
`bun run dev`".

Under the chat, <Label>Commands</Label> lists them. <Label>Start</Label> runs a command in the project folder; DuckDock gives it a free
port in the `PORT` variable, keeps what it prints and shows its address. <Label>Output</Label> shows the last lines and
<Label>Stop</Label> ends it with everything it started. The same from a terminal:

```sh
duckdock run process.run project_id=<project id> name=dev
```

These commands run in the project's own folder, not in a task's working copy. An agent working on a task
starts what it needs inside its working copy instead.

## Reading the code

The <Label>Code</Label> view shows the project folder, or the working copy of a task, without leaving DuckDock. Open a
folder to load it, pick a file to read it with line numbers. Files that git ignores are not shown.

- A path in the chat or in a report, such as `src/cart.mjs:12-20`, is a link: it opens the file at those lines.
- Press <Label>Add the file to the chat</Label>, or select lines first, to attach them to your next message, the same as typing `@` and picking the file.

- The line under the source shows the current branch and the base branch.
- <Label>Changes</Label> lists the changed files with the lines added and removed. Compare with the last commit, or see
  the whole branch against the base branch. Pick a file to see the change in one column or side by side.
- In <Label>Files</Label>, changed files and the folders that hold them are marked.

The view is read-only. Changes are made by agents in a task, or by you in your own editor.

