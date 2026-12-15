---
title: Set up
sidebar_label: duckdock setup
description: What duckdock setup checks, how DuckDock is started and where it keeps its data.
---

# Set up with `duckdock setup`

For a [command-line install](./install.md#the-command-line). `duckdock setup` checks the machine, starts
DuckDock, verifies the agent connection with a real request, opens the interface and tells you what is left.
The interface then shows [the introduction](./introduction.md), where you connect a model and add a project.
The desktop app does not need this page.

```sh
duckdock setup
```

## What it does, in order

1. **This machine.** It checks Bun, git, the `claude` program and that the data folder can be written. An
   error here stops the setup; `duckdock doctor --fix` repairs what it can.
2. **DuckDock.** If DuckDock does not run yet, it asks whether to install it as a background service of the
   system, so that it starts at login. Without a service, run DuckDock in a terminal with `duckdock server run`.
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

## The background service

The service is a launchd agent on macOS and a systemd user unit on Linux. It restarts DuckDock when it stops
and writes its output to `logs/server.log` and `logs/server.err.log` in the data folder.

```sh
duckdock server install     # install the service and start it
duckdock server status      # the service, the ports and whether DuckDock answers
duckdock server stop
duckdock server restart
duckdock server uninstall   # stop and remove the service; the data stays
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
