<p align="center">
  <img src="web/public/favicon.svg" alt="DuckDock" width="96">
</p>

<h1 align="center">DuckDock</h1>

<p align="center"><b>A control room for AI coding agents.</b></p>

<p align="center">
  <a href="https://github.com/duckdock-ai/duckdock/releases/latest">Download</a> ·
  <a href="https://docs.duckdock.ai/">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="LICENSE.md">Licence</a>
</p>

<p align="center">
  <a href="https://github.com/duckdock-ai/duckdock/actions/workflows/check.yml"><img alt="check" src="https://github.com/duckdock-ai/duckdock/actions/workflows/check.yml/badge.svg"></a>
  <a href="https://github.com/duckdock-ai/duckdock/actions/workflows/desktop.yml"><img alt="desktop" src="https://github.com/duckdock-ai/duckdock/actions/workflows/desktop.yml/badge.svg"></a>
  <a href="LICENSE.md"><img alt="Licence: Sustainable Use" src="https://img.shields.io/badge/licence-Sustainable%20Use-FFD23F"></a>
</p>

> **Experimental.** DuckDock is an experimental agent harness built on a different approach: you
> don't sit in a chat session with an agent, you hand it a task. Each task has its own copy of the
> code, its own route of steps and a result you accept or send back. Expect rough edges and changes
> between versions.

You hand out the work, agents do it. Every task goes to the agent that fits it, or through **your
pipeline** (an agent builds, the project's checks run, another agent reviews, you decide); code changes happen
in **their own git worktree**, so your copy is never touched. Agents read the **project's knowledge** before they start and add to it as they go.
Nothing lands in your code until **you approve it**.

DuckDock is self-hosted: a desktop app for macOS, Windows and Linux, or a server you install from the
command line. Agents think with the model you bring: **Claude Code** or **Codex** already signed in on
your machine, an **API key**, OpenRouter, or a local **Ollama** or LM Studio. The source is open under a
fair-code licence.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
    <img src="docs/images/board-light.webp" alt="A project's board beside the lead agent's chat: three tasks in the backlog, one waiting for the person's decision, and the lead agent explaining what changed and recommending to accept" width="100%">
  </picture>
</p>

## What it does

<table>
<tr><td><b>A board of tasks</b></td><td>Every task has its own branch and worktree, a live feed of what the agent did, the diff, the checks, the cost and a report. Several tasks run at once without stepping on each other.</td></tr>
<tr><td><b>Pipelines of ducks</b></td><td>A task walks through steps called ducks: an agent builds, the project's check command runs, another agent reviews, a person decides, the change merges or opens a pull request and waits for CI. A new project starts with three agents and no pipeline: each task goes to one agent; draw a pipeline on the canvas or ask the lead agent to build one when you want more steps.</td></tr>
<tr><td><b>A lead agent in the chat</b></td><td>Tell it what you want in plain words. It reads the repository, splits the work into tasks, picks a pipeline for each and reports back. It never writes code itself: it has no file writes and no shell.</td></tr>
<tr><td><b>Project knowledge</b></td><td>Decisions, rules and notes of the project as pages. Agents get them before a task and search them while they work; what a task teaches comes back to you as a proposal.</td></tr>
<tr><td><b>Skills that learn</b></td><td>Instructions for a kind of work in the standard <code>SKILL.md</code> format, loaded when they fit. After a task DuckDock writes what it taught into the skill, with a journal and a rollback.</td></tr>
<tr><td><b>You approve what lands</b></td><td>Read the diff and the review, then accept or send it back with a note. Merging into your base branch is yours: an agent cannot do it.</td></tr>
<tr><td><b>Safe by default</b></td><td>A task agent's shell runs in a sandbox of the operating system: it writes only to its worktree, cannot read DuckDock's data or your keys, and reaches only the addresses the project allows.</td></tr>
<tr><td><b>Connected</b></td><td>GitHub and GitLab, trackers and chats as connections; tool servers over MCP; schedules that start tasks on their own; plugins that add steps, tools and screens. Outside agents reach DuckDock over MCP too.</td></tr>
</table>

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/task-dark.webp"><img src="docs/images/task-light.webp" alt="A task waiting for the person: the pipeline run with each duck's state, the worker's report, the review and the Accept button"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-panel-dark.webp"><img src="docs/images/step-panel-light.webp" alt="A pipeline on the canvas with the step panel of its Build duck open"></picture></td>
</tr>
<tr>
<td align="center">A task and its pipeline run</td>
<td align="center">The pipeline and the step panel</td>
</tr>
</table>

## Quick start

### 1. Download the app

| Platform | File |
|---|---|
| macOS (Apple silicon) | `DuckDock-macOS-arm64.dmg` |
| Windows | `DuckDock-Windows-Setup.exe` |
| Linux | `DuckDock-Linux.AppImage` |

Get it from the [latest release](https://github.com/duckdock-ai/duckdock/releases/latest). The builds are
not signed yet, so the system asks once: on macOS right-click DuckDock in Applications and choose
**Open**; on Windows press **More info**, then **Run anyway**; on Linux make the AppImage executable and
run it. More in [the desktop app](https://docs.duckdock.ai/getting-started/desktop).

### 2. Connect a model

The introduction opens on the first start. It finds what is already on your machine (a signed-in
Claude Code or Codex, an API key in the environment, a running Ollama) and checks the one you pick with
a single real request.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/introduction-dark.webp">
    <img src="docs/images/introduction-light.webp" alt="The introduction: welcome, how DuckDock works, then a model, a project and the first work" width="80%">
  </picture>
</p>

### 3. Add a project

A folder on your machine (a git repository or a plain folder), one of your GitHub repositories, any git
address, or no code at all for research. In a git repository agents work in separate worktrees and
never touch your copy.

### 4. Give it the first task

Ask the lead agent, *"look around this project and tell me what you would fix first"*, or create a
task on the board and start it. Watch it walk through the ducks, read the diff and the review, and
accept it when it is right.

### Or install from the command line

macOS and Linux, with [git](https://git-scm.com) and [Bun](https://bun.sh) 1.3 or newer:

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh
duckdock setup
```

`setup` checks the machine, starts DuckDock, verifies the agent connection with a real request and
opens the interface at `http://127.0.0.1:4401`. It asks whether to install DuckDock as a background
service; without one, run `duckdock server run` in a terminal. `duckdock update` moves to a newer
release.

```sh
duckdock status                  # what each project is doing
duckdock task create --project myproject --title "…" --start
duckdock doctor --fix            # health checks, repairs what it can
duckdock commands task           # every command of the running DuckDock
duckdock run task.approve id=…   # run any of them by name
```

The interface, the lead agent, the command line and outside agents all call the same named commands.
See the [command-line reference](https://docs.duckdock.ai/reference/cli).

## How a task goes

1. You ask in the chat, or create a task on the board.
2. The task takes a pipeline: the one named, else the one of its type, else the project's.
3. An agent builds in a worktree of its own; the project's check command runs.
4. A reviewing agent reads the change and passes it or sends it back; the rounds are limited.
5. The task waits for you. Accept and it merges, or opens a pull request; send it back with a note and
   the agent goes again.

## Documentation

Everything is at **[docs.duckdock.ai](https://docs.duckdock.ai/)**:

| Section | What it covers |
|---|---|
| [Get started](https://docs.duckdock.ai/getting-started/install) | The desktop app or the command line, the introduction, the first project and task |
| [Concepts](https://docs.duckdock.ai/concepts/tasks) | Projects, tasks, pipelines and ducks, agents and connections, review, knowledge, skills and plugins, isolation |
| [Using DuckDock](https://docs.duckdock.ai/using/for-me-and-notifications) | For me and notifications, the Week view, the pipeline editor, code hosts and services, harness improvements, schedules |
| [Guides](https://docs.duckdock.ai/guides/pull-request-and-ci) | Pull requests and CI, schedules, provider limits, writing a plugin |
| [Reference](https://docs.duckdock.ai/reference/cli) | Step types, expressions, the command line, the command API, settings and environment variables |
| [Troubleshooting](https://docs.duckdock.ai/reference/troubleshooting) and [FAQ](https://docs.duckdock.ai/reference/faq) | When DuckDock does not start, a connection fails or a task waits; common questions |

For people working on DuckDock itself: [`docs/architecture.md`](docs/architecture.md) is the design and
[`docs/engineering.md`](docs/engineering.md) the rules for code.

## Contributing

Bugs and ideas go to [issues](https://github.com/duckdock-ai/duckdock/issues); for a feature, open an
issue before a pull request. [`CONTRIBUTING.md`](CONTRIBUTING.md) has the setup, the gate
(`bun run check`) and how a change lands. Contributions are accepted under the
[contributor licence agreement](CONTRIBUTOR_LICENSE_AGREEMENT.md). Vulnerabilities are reported
privately: see [`SECURITY.md`](SECURITY.md).

## Licence

DuckDock is [fair-code](https://faircode.io), under the [Sustainable Use License](LICENSE.md):

- **Source available**: read it, change it, build it.
- **Self-hosted**: use it for your own work, inside your organisation or for yourself.
- **Not for resale**: selling it, offering it to others as a hosted service or shipping it inside a
  paid product needs an agreement with DuckDock.

Files with `.ee.` in their name are under the [DuckDock Enterprise Licence](LICENSE_EE.md). The name,
the logo and the ducks are not part of either licence: see [`TRADEMARK.md`](TRADEMARK.md). Components of
other authors keep their licences: [`THIRD_PARTY.md`](THIRD_PARTY.md).
