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
| Repository | A branch and a working copy per task, and a merge into the base branch. |
| Plain folder | DuckDock keeps a shadow repository in its own data folder (`shadows/`), without creating a `.git` in your folder. The state of the folder is recorded as a commit before a working copy is created, before the base is brought in and before a merge. |
| No folder | DuckDock keeps an ordinary repository for the project in its data folder (`workspaces/`). |

Because all three end as a repository, the diff, acceptance, rollback and a branch per task work the same way
everywhere.

Deleting a project does not touch your disk. What DuckDock kept on its side is listed by the command
`leftovers.list` and removed, one record at a time, with `leftovers.remove`.

## Settings

Project settings are changed in the interface or with the `project.update` command. Only what is given changes.

| Setting | What it is |
|---|---|
| `name`, `icon` | The name, and one emoji shown beside it. |
| `base_branch` | The branch tasks start from and are merged into. |
| `pipeline_id` | The default pipeline of the project. |
| `slots` | How many agents work at once in this project. |
| `prepare_command` | Run once in the fresh working copy of every task before its first agent, for example to install dependencies. |
| `check_command` | What the *Check* step runs. |
| `carried` | Paths inside the repository that git ignores, such as `.env`, copied into the fresh working copy of every task before the prepare command. A path git does not ignore is not copied. |
| `task_budget_tokens`, `daily_budget_tokens`, `weekly_budget_tokens` | Limits in tokens weighted by the price of each run's model, for one task, for the project per day and for the project over the last seven days; `0` means none. A run does not start past a limit, and a running one stops at its next tool call. |
| `isolation` | `on` or `off`. See [Sandbox and isolation](./isolation.md). |
| `hosts` | Names the shell of an isolated agent may reach, such as `registry.npmjs.org` or `*.github.com`, and ports of this machine, such as `localhost:5432` or `localhost:*`. |
| `archive_days` | How long finished tasks stay on the board; `0` for always. |
| `notify` | Which task events the lead agent hears about with the person's next message: a decision is needed, an agent asks, a task stopped, a task is done. How each person is told is their own [notification settings](../using/for-me-and-notifications.md). |
| `agents_start` | `on`: subtasks a task agent proposes start at once, within slots and spending limits. Otherwise they wait in the backlog. |
| `statuses` | The columns of the board. By default: Backlog, Queued, In progress, Needs you (your decision or answer), Done, and Stopped while a task is stopped. A task in a pipeline shows its step as a label on its card; *Display → Group by steps* lays the board out by the steps of the project's pipeline instead. |

### Prepare command

If the prepare command fails, the working copy is removed, the task stops with the output of the command, and
the next start begins the preparation again.

### Spending limits

Every model run is recorded with its kind, its project and the model it ran on. A project has three limits:
per task, per day and over the last seven days. Before every run of a task agent DuckDock checks them: past a
limit the run does not start, the task stops with an explanation and waits for a person. A run that crosses a
limit while it works stops at its next tool call, and the task waits for you with the reason; its session is
kept, so after you raise the limit it goes on from where it stopped. The tokens of sub-agents an agent starts
count toward the same limits. Past the daily or weekly limit the lead agent does not answer either, nor does
the memory review of a conversation run: the chat says so in a line that costs nothing. The board and the task
panels still show what happened. All three limits are off by default.

Limits count tokens by what they cost, and every run by the price of its own model. The unit is a fresh input
token of Claude Opus 5.5: on that model a write to the prompt cache counts 1.25, a read from it 0.05 and
output 5; on a cheaper model everything counts less (on Claude Sonnet 5.5 half, on Claude Haiku 5.5 about a
fortieth), and a free local model nothing. A model without a known price counts as Claude Opus 5.5. The short
count on a task and in the bottom line uses the same weights. Spending is counted in the tokens the model
reports, never in estimated money: with a subscription a price means nothing. *Settings → Project → Spending*
shows today and the last seven days by kind of run; the [Week view](../using/week.md) compares one week with
the one before.

Each run keeps a record: which model ran, its tokens by kind, how long each tool call took, which calls failed,
and what each sub-agent cost. Ask the lead agent for the spending of a task, or read it with `spend.task` and
`task.report`. The task feed shows how long each tool call took.

### Slots

Agents and DuckDock's own steps queue separately. Agents take the project's `slots`. Checks, commands and
merges take the DuckDock setting `own_step_slots` (4 by default), so a long check does not hold an agent's
slot. A step that waits for a person takes no slot.

## Facts from the repository

What can be read from the repository is not asked of you. The command `project.repository` downloads nothing
and changes nothing: it reads the remote address, the default branch, how far the base branch is ahead of and
behind the remote as of the last fetch, and the prepare and check commands the files suggest.

## Statuses and the board

The engine has six task states. The statuses you see on the board are project data: a name, a colour and the
state the status means (*Means* in the settings). By default they are Backlog, Queued, In progress, Needs you,
Stopped and Done, in that order; the Stopped column stays in its place even when it is empty. A pipeline step
can name a status, so a task shows that status while it stands on the step. Under the list the settings show
the project's rules as sentences. See [Tasks](./tasks.md#states) and [Who moves a task](./tasks.md#who-moves-a-task).

## Project commands

A project can keep the commands you run all the time: a dev server, tests in watch mode, a build. Each has a
name and a shell line. Add them in the project settings, or ask the lead agent: "add a dev command that runs
`bun run dev`".

Under the chat, **Commands** lists them. *Start* runs a command in the project folder; DuckDock gives it a free
port in the `PORT` variable, keeps what it prints and shows its address. *Output* shows the last lines and
*Stop* ends it with everything it started. The same from a terminal:

```sh
duckdock run process.run project_id=<project id> name=dev
```

These commands run in the project's own folder, not in a task's working copy. An agent working on a task
starts what it needs inside its working copy instead.

## Reading the code

The **Code** view shows the project folder, or the working copy of a task, without leaving DuckDock. Open a
folder to load it, pick a file to read it with line numbers. Files that git ignores are not shown.

- A path in the chat or in a report, such as `src/cart.mjs:12-20`, is a link: it opens the file at those lines.
- Press **Add the file to the chat**, or select lines first, to attach them to your next message, the same as typing `@` and picking the file.

- The line under the source shows the current branch and the base branch.
- **Changes** lists the changed files with the lines added and removed. Compare with the last commit, or see
  the whole branch against the base branch. Pick a file to see the change in one column or side by side.
- In **Files**, changed files and the folders that hold them are marked.

The view is read-only. Changes are made by agents in a task, or by you in your own editor.

