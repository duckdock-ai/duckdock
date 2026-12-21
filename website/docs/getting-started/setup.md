---
title: Set up
sidebar_label: duckdock setup
description: What duckdock setup checks, how DuckDock is started and where it keeps its data.
---

# Set up with `duckdock setup`

For a [command-line install](./install.md#the-command-line). `duckdock setup` checks the machine, starts
DuckDock, verifies the agent connection with a real request, opens the interface and tells you what is left.
`duckdock` with no arguments runs the same steps until everything is set up.
The interface then shows [the introduction](./introduction.md), where you connect a model and add a project.
The desktop app does not need this page.

```sh
duckdock setup
```

## What it does, in order

1. **This machine.** It checks Bun, git, the `claude` program and that the data folder can be written. An
   error here stops the setup; `duckdock doctor --fix` repairs what it can.
2. **DuckDock.** If DuckDock does not run yet, it asks whether to start it now and whenever you log in, as a
   background service of the system. If you say no, it runs DuckDock in this terminal until you press Ctrl+C.
3. **Setup steps.** It lists the steps the server knows (agent connection, project, search terms, vectors, and
   the programs some features need) with their state: done, to do, or optional. A step that can be checked is
   checked with a real request: the connection answers a short request.
4. **The interface.** It opens the interface in a browser and prints its address and what is left to do.

The command exits with `0` when everything required is ready, `2` when something is left to do, and `1` when
a machine check failed.

## Options

| Option | What it does |
|---|---|
| `--service` | Install and start the background service without asking. |
| `--no-service` | Do not install the background service. |
| `--non-interactive` | Ask nothing; decide with the flags above. |
| `--no-open` | Do not open the interface in a browser. |
| `--no-check` | Do not send real requests to verify the steps. |
| `--json` | Print one JSON document instead of text. |

Without a terminal there are no questions: `--service` and `--no-service` decide.

## Where DuckDock runs

| Setting | Default | What it is |
|---|---|---|
| `DUCKDOCK_PORT` | `4400` | The server. `0` takes any free port; the server writes the port it got to `listening.json` in `DUCKDOCK_HOME`. If the port is taken, the server ends with exit code 3. |
| `DUCKDOCK_WEB_PORT` | `4401` | The interface. |
| `DUCKDOCK_HOME` | `~/.duckdock` | The database, working copies of tasks, backups. |

The interface opens at `http://127.0.0.1:4401`; `duckdock dashboard` opens it signed in. All of these are described in
[Configuration](../reference/configuration.md).

## Start at login

DuckDock can start by itself when you log in, in the background, and start again when it stops. No
administrator rights are needed on any system.

| System | How |
|---|---|
| macOS | A launchd agent in `~/Library/LaunchAgents`. |
| Linux | A systemd user unit in `~/.config/systemd/user`. On a machine nobody logs in to, `loginctl enable-linger` keeps it running. |
| Windows | A Task Scheduler task of your user that runs at logon, hidden. When Windows refuses the task, a script in the Startup folder does the same. |

```sh
duckdock service install     # start DuckDock at every login, and now
duckdock service status      # whether it starts at login, and whether it runs
duckdock service uninstall   # stop it and no longer start it at login; the data stays
```

*Settings → General → Start DuckDock when I log in* turns the same thing on and off from the interface, and the
lead agent can do it too (the `startAtLogin.set` command). Turning it off there leaves the DuckDock that runs
now as it is.

The service writes its output to `logs/server.log` and `logs/server.err.log` in the data folder. The `server`
commands manage it as well:

```sh
duckdock server install     # the same as service install
duckdock server status      # the service, the ports and whether DuckDock answers
duckdock server stop
duckdock server restart
duckdock server uninstall   # the same as service uninstall
```

## If something is wrong

```sh
duckdock doctor          # health checks
duckdock doctor --fix    # apply the repairs the checks know
duckdock logs --follow   # watch DuckDock's log
```

## Next

Open the interface (`duckdock dashboard`) and follow [the introduction](./introduction.md), or go straight to
[your first project](./first-project.md).
