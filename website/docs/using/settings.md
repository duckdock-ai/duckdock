---
title: Settings
description: How the settings are laid out, how to find one by searching, and what each project page holds, including task statuses, task properties and trusting the settings of a repository.
---

# Settings

<Label>Settings</Label> on the side rail opens the settings home. When a model connection is broken, the
same button opens <Label>Models</Label> instead, and when someone waits to be let in, <Label>People</Label>.

## The settings home

The home is a list of sections in four groups. Each row has a short hint and, where it helps, the current
value on the right; a row opens its section.

| Group | Rows |
|---|---|
| <Label>You and this DuckDock</Label> | <Label>General</Label> (the row shows the language), <Label>Notifications</Label> and <Label>Trash</Label> (see [Undo, redo and the trash](./undo-and-trash.md)). |
| <Label>Projects</Label> | One row per project, with its folder and base branch. It opens the project's settings. |
| <Label>People and access</Label> | <Label>People</Label>, <Label>Accounts</Label> and <Label>Permissions</Label> (see [Permissions and questions](../concepts/permissions.md)). |
| <Label>Models and extensions</Label> | <Label>Models</Label> (a red mark when a connection fails), <Label>Connections</Label>, <Label>Skills</Label> and <Label>Plugins</Label>. |

At the bottom the home shows the version of the desktop app and, when a newer one is found, a button that
opens [Updates](./updates.md).

## Moving around

- **Breadcrumbs.** Every page has a trail at the top, such as <Label>Settings › Project settings › Code and checks</Label>.
  Each part of the trail before the last opens that level.
- **Escape** goes one level up, unless you are typing in a field or a menu is open.
- **Search.** <Label>Search settings</Label> is on every page. It finds sections, projects, the pages of the
  project you are in, and single settings by their name: <Label>Base branch</Label>,
  <Label>Theme</Label>, <Label>Updates</Label>. Picking a setting opens its page, scrolls to it and marks it
  for a moment. Arrow keys move through the results and Enter opens one.

## General

| Group | What it holds |
|---|---|
| <Label>Look</Label> | <Label>Theme</Label>. |
| <Label>Updates</Label> | The version, <Label>Check for updates</Label>, <Label>Check automatically</Label> and <Label>Get preview versions</Label>. See [Updates](./updates.md). |
| <Label>Lead agent</Label> | What the lead agent remembers about you. |
| <Label>Execution places</Label> | Where task agents run: this machine or a Docker container, <Label>Agents on this machine reach the model through DuckDock</Label>, and <Label>Sockets open to agents</Label>. See [Running in a Docker container](../concepts/isolation.md#running-in-a-docker-container). |
| <Label>Advanced</Label> | Folded by default: <Label>Introduction and setup</Label>, <Label>Left by deleted projects</Label> (data a removed project left on disk), and where the data lives. |

<Label>Notifications</Label>, <Label>People</Label>, <Label>Accounts</Label> and <Label>Models</Label> are
described in [For me and notifications](./for-me-and-notifications.md),
[Code hosts and services](./code-hosts-and-services.md) and
[Agents and connections](../concepts/agents-and-connections.md). <Label>Model for each kind of work</Label> on the
<Label>Models</Label> page lists the account and model of each kind of DuckDock's own work: the lead agent (and its
runtime) first, then the search terms of the knowledge, the doubt checks, the writing help, the digest, the improvement
review, the review of a conversation, the lesson review, commit messages, compaction and the research of the
Researcher agent, which starts on a small model (Haiku) and moves once to the agent's own model when it goes to the
web, runs out of turns or ends without a report. Empty means the main model of the role (the lead agent's, or the task agent's for the work of a run); search terms, commit messages and pictures are off while empty. See [Configuration](../reference/configuration.md#settings).

<Label>People</Label> also lists the <Label>Browsers signed in on this machine</Label>, with
<Label>Sign out</Label> for each and <Label>Sign out everywhere</Label>. <Label>Accounts</Label> holds
<Label>API tokens</Label> for programs that use the [OpenAI-compatible API](../reference/openai-api.md): a token
is shown once when it is made and can be revoked. On <Label>Models</Label>, a connection with an API key shows
what was spent through it and its budget; see [Tokens and spend](../concepts/tokens-and-spend.md).

## Project settings

A project's page is a home of its own, in four groups. With more than one project, a picker at the top
switches between them.

| Group | Page | What it holds |
|---|---|---|
| <Label>Project</Label> | <Label>Basics</Label> | <Label>Name</Label> and icon, <Label>Slots</Label> (agents at once), <Label>Base branch</Label>, <Label>Default pipeline</Label> and <Label>Archive finished tasks after, days</Label>. |
| | <Label>Data</Label> | <Label>Process in the repository</Label> (see [The process file](../reference/process-file.md)), <Label>Work of deleted tasks</Label> (kept for 30 days, brought back as a branch), <Label>Hand the project over</Label> (a project file) and <Label>Remove project from DuckDock</Label>. |
| <Label>How work runs</Label> | <Label>Code and checks</Label> | <Label>Preparing the working copy</Label>, <Label>Project check</Label>, <Label>Project commands</Label>, <Label>Files outside git</Label> and <Label>Decision criteria</Label> (what must be true to accept a task without a pipeline). |
| | <Label>Automation</Label> | <Label>Agents start their subtasks</Label>, <Label>Release</Label>, <Label>Starts</Label> (scheduled tasks), <Label>Rules</Label>, <Label>Sets of rules</Label>, <Label>Sensitive places</Label> and <Label>Webhooks</Label>. See [Rules and evidence](../concepts/rules.md) and [Signed inbound webhooks](../concepts/schedules.md#signed-inbound-webhooks). |
| | <Label>Fields and statuses</Label> | <Label>Task statuses</Label>, <Label>Task properties</Label> and <Label>Linked projects</Label>. |
| <Label>Access</Label> | <Label>Access and environments</Label> | <Label>Agent isolation</Label>, <Label>Where agents work</Label>, <Label>Claude Code settings from the repository</Label> and <Label>Environments</Label>. |
| <Label>Money and attention</Label> | <Label>Spending</Label> | Token limits per task, per day and per week. See [Tokens and spend](../concepts/tokens-and-spend.md). |
| | <Label>Notifications</Label> | <Label>What the lead agent hears about</Label>: which events of this project's tasks reach the lead agent. |

<Label>Default pipeline</Label> can be <Label>No pipeline: a single agent</Label>, which is how a new project
starts: a task goes to one agent and ends with its result. See
[Agents and routes](../concepts/agents-and-routes.md).

Changes on a project page are kept until you save them: a bar at the bottom says
<Label>You have unsaved changes</Label> and has <Label>Save</Label>. Switches such as
<Label>Agent isolation</Label> take effect at once.

### Task statuses {#statuses}

<Label>Task statuses</Label> are the columns of the board, in order. Each row has a colour, a name and the
state it stands for, under <Label>Means</Label>: <Label>Backlog</Label>, <Label>Queued</Label>,
<Label>In progress</Label>, <Label>Needs you</Label>, <Label>Stopped</Label> or <Label>Done</Label>.

- The state decides what DuckDock does with a task; the name and colour are only what you see.
- The first status of a state takes the tasks in that state. Other statuses of the same state are given to
  pipeline steps in the pipeline editor, so a task at that step shows them.
- Drag a status by its handle to reorder it, or press Enter on the handle and use the arrow keys.
- <Label>Status</Label> at the bottom adds one. A status can be deleted only while another status has the
  same state: every state keeps at least one.

Who moves a task from one status to another is on [Statuses](../concepts/statuses.md).

### Task properties {#properties}

<Label>Task properties</Label> are the fields of this project's tasks: priority, area, due date. They appear
on the task page, as table columns and filters, and agents see them.

- Each property is a row: its kind, the first few choices and how many tasks use it. A row opens to change
  the <Label>Name</Label> and the <Label>Kind</Label>: <Label>Choice</Label>, <Label>Text</Label>,
  <Label>Number</Label>, <Label>Date</Label> or <Label>Checkbox</Label>.
- A <Label>Choice</Label> property has a list of <Label>Choices</Label>, each with a colour. Their order is the
  order when sorting, and the queue follows the first property named "priority". Enter on the last choice
  adds the next one.
- A property that came from a plugin is shown with <Label>from the plugin example</Label> and changes only in
  that plugin.
- The property with the id `type` also gets <Label>Flow for each type</Label>: the pipeline a new task of each
  type takes, or the project's own pipeline.

### Claude Code settings from the repository {#repository-settings}

A repository can carry its own `.claude/settings.json`: hooks, permissions, environment variables, skills,
commands and subagents. By default agents do not load it; they read only the `CLAUDE.md` and `AGENTS.md`
instructions of the repository.

<Label>Trust the settings of the repository</Label> turns loading on. Hooks from that file run outside the
sandbox of the task, so turn it on only for a repository you trust.

Only a person can change this switch. The lead agent and task agents are refused, even when you said yes to
a draft of the lead agent that holds it.
