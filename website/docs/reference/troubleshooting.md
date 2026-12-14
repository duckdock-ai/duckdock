---
title: Troubleshooting
description: What to do when DuckDock does not start, a connection fails, an agent does not run or a task waits, and answers to common questions.
---

# Troubleshooting

Start with the health checks and the log. They name most problems directly.

```sh
duckdock doctor          # health checks of this machine and of DuckDock
duckdock doctor --fix    # apply the repairs the checks know
duckdock logs --follow   # watch DuckDock's log
duckdock server status   # the service, the ports and whether DuckDock answers
```

The logs are in `logs/` in the data folder: `~/.duckdock/logs` for a command-line install, the app's data
folder for the desktop app (see [Where the data lives](../getting-started/desktop.md#where-the-data-lives)).

You can also ask the lead agent: "why is this task waiting?", "why did the check fail?". It reads the same
state you see.

## DuckDock does not start

| What you see | What to do |
|---|---|
| The port is in use | Another program, or another DuckDock, holds `4400` or `4401`. Stop it, or give this one other ports: `duckdock server install --port 4410 --web-port 4411`, or `DUCKDOCK_PORT` and `DUCKDOCK_WEB_PORT`. |
| The data folder cannot be written | `duckdock doctor` names the folder. Fix its owner or rights, or set `DUCKDOCK_HOME` to a folder you own. |
| "This database was written by a newer DuckDock" | The data folder was used by a newer version. Update DuckDock, or restore a copy made before the update from `backups/`. See [Upgrades of the database](./configuration.md#upgrades-of-the-database). |
| "Database migration … failed and was rolled back" | Nothing was changed. Report it with the log; meanwhile run the previous version on a copy of the data folder. |
| The desktop app says "DuckDock did not start" | It shows the last lines of the server's log. The causes are the same as above. |
| `duckdock: command not found` | The installer links the command into Bun's folder of programs. Add `~/.bun/bin` to your PATH, or run `bun duckdock …` in the checkout. |
| The commands `projects`, `tasks`, `task …` are missing | They come from the running DuckDock and appear only when it answers. Start it with `duckdock server start` or `duckdock server run`. |

## The app does not open (macOS, Windows, Linux)

The builds are not signed yet. Follow [Opening an unsigned build](../getting-started/desktop.md#opening-an-unsigned-build).
On Linux, an AppImage that does not start may need `libfuse2`.

## A connection does not work

A connection counts only after the model answered a short request. When the check fails, the connection shows
one of these reasons:

| Reason | What to do |
|---|---|
| Sign-in needed | The sign-in expired or was never made. Open the connection and sign in again; for a program such as Claude Code, sign in to it in a terminal first. |
| Key rejected | The provider did not accept the key or token. Replace it. |
| Billing problem | The provider reports a balance or payment limit. Check the account with the provider. |
| Limit reached | The provider does not take requests for now. Wait, or connect another one. See [Provider limits](../guides/provider-limits.md). |
| Server unreachable | Check the address and that the server runs: `ollama serve`, LM Studio's server switched on. |
| No reply | The model did not reply in time. Check again. |
| Model not found | The server does not know this model. Correct the list of models of the connection. |
| Not working | The details under the reason say what the provider answered. |

A subscription sign-in (Claude, ChatGPT) works through its own program on this machine. API keys work through
any runtime; see [Runtimes](../concepts/agents-and-connections.md#runtimes).

## An agent does not run

| What you see | What to do |
|---|---|
| The task waits, and no model is connected | Connect one under *Models*. Agents wait for a working connection. |
| The agent run ends because the sandbox could not start | With isolation on, the shell of a task agent runs in the sandbox of the operating system, and the run does not go without it. The sandbox is available on macOS and Linux. Install what the error names, or, knowingly, turn isolation off for the project. See [Sandbox and isolation](../concepts/isolation.md). |
| A network request of an agent is refused | The host is not on the project's list. Add it to *allowed hosts* in the project settings; the refusal is in the task's feed. |
| The step stopped at the turn limit | That is the step's budget, not a failure. Start the task again: it continues in the same session. Raise the agent's turn limit if it happens often. |
| The run does not start, or stopped in the middle, because of the spending limit | The task or the project reached its limit in tokens for the task, the day or the week. Raise it in the project settings and start the task again: it goes on in the same session. Or wait until the day or the week spent less. |

## A task waits or stops

| What you see | What to do |
|---|---|
| *Needs you* | An agent asked a question, a person step was reached, an outcome has no line, or DuckDock could not go further. The task's report says which. |
| The *Project check* step was passed by, and broken code reached review | The project has no check command, so the step has nothing to run. Set one in the project settings; DuckDock suggests it from the repository. |
| The agent cannot run the tests | Set the prepare command (for example `bun install` or `npm ci`) so dependencies are installed in every new working copy. |
| Files such as `.env` are missing in the working copy | Add their paths to the project's carried files. Only files git ignores are carried. |
| The pull request or CI step waits | The `gh` program is not installed on the machine DuckDock runs on, or nothing gives it access. Install `gh`, then connect GitHub in DuckDock (the task author's own connection or a shared one is used), or run `gh auth login`. See [Code hosts and services](../using/code-hosts-and-services.md). |
| The model check step waits | The model check needs Java 11 or newer, from your system or `JAVA_HOME`. The step's panel installs the checker program with one button. |
| The merge step waits | Your own checkout stands on the target branch and has changes that overlap the merge. Commit or put them aside, then run the step again. |
| The rework rounds are used up | The reviewer and the worker did not agree within the pipeline's `max_loops`. Read the last review and decide. |

## A code host does not work

| What you see | What to do |
|---|---|
| *DuckDock cannot reach this repository* | The DuckDock app is not installed on that repository, or you did not choose it. Press **Add it on GitHub** (or **Change repositories** in the connection) and tick it. |
| *Reconnect required* | The access expired or was revoked. Press **Reconnect**: GitHub or GitLab shows a code again, and the chosen repositories stay as they are. |
| A push fails though the connection works | Knowing your account does not prove write access. Check that you, and the app, may push to that repository. |
| GitLab reaches more projects than you want | A GitLab sign-in sees every project you can reach. To limit it, paste a project or group access token instead. |

## The interface on another machine

The server listens on this machine only. To open the interface from another machine, start DuckDock with
`--host 0.0.0.0` (or `DUCKDOCK_HOST`) and, when you reach it under a name of its own, list that name with
`--allowed-hosts` (or `DUCKDOCK_ALLOWED_HOSTS`). Open DuckDock to people by invite first: otherwise everyone who
reaches it controls it. `duckdock doctor` warns about that.

## Questions

Common questions have their own page: [FAQ](./faq.md).
