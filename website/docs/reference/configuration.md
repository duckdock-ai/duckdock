---
title: Configuration
description: The environment variables DuckDock reads, the settings it stores, and what it keeps in its data folder.
---

# Configuration

DuckDock is configured in three places:

- **environment variables** say where it runs: ports, the address, the data folder;
- **settings** stored in the database say how it behaves, and are changed with `duckdock config`;
- **project settings** belong to each project and are described in [Projects](../concepts/projects.md#settings).

## Environment variables

### Where DuckDock runs

| Variable | Default | What it is |
|---|---|---|
| `DUCKDOCK_PORT` | `4400` | Port of the server. The server listens on this machine only. |
| `DUCKDOCK_WEB_PORT` | `4401` | Port of the interface. |
| `DUCKDOCK_HOST` | `127.0.0.1` | Address the interface listens on. |
| `DUCKDOCK_HOME` | `~/.duckdock` | The data folder: the database, working copies of tasks, backups. |
| `DUCKDOCK_ALLOWED_HOSTS` | empty | Host names the interface accepts requests for, separated by commas. Needed when it is reached under a name of its own. The same as `--allowed-hosts` of `duckdock server`. |

`duckdock server install` writes the ports, the address, the allowed host names and the data folder into the
service definition, and remembers them in `service.json` in the data folder. A variable set in the shell wins
over that file.

:::warning `DUCKDOCK_HOST` opens the interface to a network
Whether people must sign in is a separate decision from the address. With the interface on a network and
DuckDock not open to people by invite, everyone who reaches it controls it. The command line warns about
it, and `duckdock doctor` reports it.
:::

### The command line

| Variable | What it is |
|---|---|
| `DUCKDOCK_PROFILE` | The profile in use. `duckdock --profile <name>` sets it, and with it the data folder `~/.duckdock-<name>` unless `DUCKDOCK_HOME` is set. |
| `DUCKDOCK_URL` | The address of the server the command line talks to. Default: this machine at `DUCKDOCK_PORT`. |
| `DUCKDOCK_DEBUG` | `1` prints the stack of an unexpected failure. |
| `NO_COLOR` | Any value turns colour off. |
| `BUN_INSTALL` | Where Bun is installed; `duckdock link` puts the command into its `bin` folder. |

### The installer

| Variable | Default | What it is |
|---|---|---|
| `DUCKDOCK_DIR` | `~/.duckdock/app` | Where the installer keeps DuckDock. |
| `DUCKDOCK_REPO` | the DuckDock repository | The address the installer clones from. |

### The desktop app

| Variable | What it is |
|---|---|
| `DUCKDOCK_HOME` | Set when starting the app, the data folder instead of the app's own (see [The desktop app](../getting-started/desktop.md#where-the-data-lives)). |
| `DUCKDOCK_UPDATE_URL` | The update feed instead of the one built into the app. |

### Running the server from a build

These are set by the desktop app and its build; you need them only to run a packaged server by hand.

| Variable | What it is |
|---|---|
| `DUCKDOCK_WEB_DIST` | A folder with the built interface. When set, the server serves the interface itself on `DUCKDOCK_WEB_PORT`, so the interface, the API and the event stream share one address. |
| `DUCKDOCK_SERVER_FILES` | The folder with the files the server reads at run time: the built-in skills, the Claude Code program and the browser server for agents. Started from source, the server finds them in the repository. |

### Other

| Variable | What it is |
|---|---|
| `DUCKDOCK_LICENSE_CERT` | A licence certificate given at start. When set, the certificate cannot be changed from the interface. See [Licence](../project/licence.md#the-certificate). |
| `JAVA_HOME` | Where DuckDock looks for Java first, for the [model check](../concepts/step-types.md#model). It needs Java 11 or newer. |
| `DUCKDOCK_GITHUB_CLIENT_ID`, `DUCKDOCK_GITHUB_APP_SLUG`, `DUCKDOCK_GITLAB_CLIENT_ID` | For development of DuckDock only: a GitHub App or GitLab application of your own instead of DuckDock's. See [Code hosts and services](../using/code-hosts-and-services.md). |
| `DUCKDOCK_GITHUB_API` | For development of DuckDock only: the address of the GitHub API, so tests can answer in its place. Unset, it is `https://api.github.com`. |

## Settings {#settings}

Settings of DuckDock itself are kept in the database and checked by the server before they are saved.

```sh
duckdock config get                       # all settings with their descriptions
duckdock config get own_step_slots
duckdock config set own_step_slots 8
duckdock config unset own_step_slots      # back to the default
```

Only a person who manages DuckDock may change a setting.

| Key | Default | What it is |
|---|---|---|
| `theme` | `system` | The colour scheme of the interface for everyone: `system` (follow the computer), `dark` or `light`. |
| `language` | `ru` | Language of the interface and of what DuckDock writes: `ru` or `en`. On a first start DuckDock takes it from the system language. |
| `host` | `localhost` | The name or address of the machine as people reach it. The addresses of the processes DuckDock starts for tasks are built from it. |
| `own_step_slots` | `4` | How many of DuckDock's own steps (checks, commands, merges) run at once in one project, 1 to 32. Agents have their own limit: the project's slots. |
| `chat_model` | empty | Model the lead agent runs on. Empty means the default of its runtime. |
| `chat_effort` | empty | How hard the lead agent thinks: `low`, `medium`, `high`, `xhigh` or `max`. Empty leaves it to the model. |
| `chat_connection` | empty | The connection (id) the lead agent and the writing help run on. Empty picks the first working one of their runtime. |
| `doubt_model` | empty | Model the doubter runs on. Empty means the default of its runtime. |
| `doubt_connection` | empty | The connection the doubter runs on. Empty picks the first working one. |
| `learning` | `on` | Whether DuckDock learns from the work of its agents: `on` or `off`. |
| `learning_interval` | `10` | How many tool calls of the agents of one task pass between two background reviews of its work. `0` leaves only the review a person starts by hand. |
| `improvement_days` | `7` | How many days pass between two [improvement reviews](../using/improvements.md) of a project. A review runs only when agents worked since the last one. `0` leaves only the review a person starts. |
| `chat_memory_interval` | `10` | How many messages of a person in one conversation pass between two background reviews of that conversation. `0` leaves only the review a person starts by hand. |
| `knowledge_terms_model` | `haiku` | Model that writes search terms for every section of a knowledge page. A small model is enough. Empty turns this off. |
| `knowledge_terms_connection` | empty | The connection that writes the search terms. Empty picks the first working one. |
| `knowledge_embed_model` | empty | Model that turns knowledge pages into vectors for search by meaning. Empty means search by words only. |
| `knowledge_embed_url` | `http://127.0.0.1:11434` | Address of the embedding service, which speaks the Ollama API. Used only when the embedding model is set. |
| `setup_later` | `off` | Whether [the introduction](../getting-started/introduction.md) is finished or put away. `off` shows it. |

`duckdock config file` prints where the settings are kept.

## The data folder

Everything DuckDock keeps is under `DUCKDOCK_HOME`. The parts you are most likely to meet:

| Path | What it is |
|---|---|
| `duckdock.db` | The database. |
| `service.json` | Ports and address of the installed service. |
| `local.key` | The key of this machine. Whoever reads it controls DuckDock. |
| `secret.key` | The key the stored secrets of connections are encrypted with. A copy of the database without it cannot read the keys; `duckdock backup create` puts it into the archive. |
| `worktrees/` | The working copies of tasks, one folder per project. |
| `repos/` | Repositories DuckDock cloned for projects added by address. |
| `logs/` | The log files, and the output of the background service. |
| `backups/` | Copies of the database and backup archives. |
| `plugins/` | Plugins, one folder each. |
| `skills/` | The skill library. |
| `accounts/` | The settings folders of connections that have their own account. |
| `shadows/` | The history DuckDock keeps for projects on a plain folder. |
| `workspaces/` | The repositories of projects without a folder. |
| `files/` | Files attached to tasks and pictures in documents. |
| `artifacts/` | What agents' browsers saved for a task: screenshots, traces. |
| `tools/` | Programs DuckDock downloaded itself, such as the checker for the model check. |
| `quarantine/` | Skills being inspected before they are installed. |
| `plugin-data/` | The data of each plugin. |

### Upgrades of the database

The database keeps a journal of the migrations applied to it. On start DuckDock applies the missing ones in
order, each in its own transaction; a migration that fails is rolled back and DuckDock does not start. Before a
non-empty database is upgraded, a copy of it is made in `backups/`.

- A database written by a newer DuckDock (it has migrations this build does not know) is not opened: update
  DuckDock, or put back a copy made before the update.
- Going back to an older version after an upgrade means restoring the copy made before it.

## Profiles

A profile is a second DuckDock on the same machine, with its own data folder and its own service.

```sh
duckdock --profile work setup
duckdock --profile work status
```

The data folder of the profile `work` is `~/.duckdock-work`. Give a profile its own ports when another DuckDock
runs on the same machine:

```sh
duckdock --profile work server install --port 4410 --web-port 4411
```
