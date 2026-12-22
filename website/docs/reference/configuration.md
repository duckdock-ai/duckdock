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
| `DUCKDOCK_ALLOWED_HOSTS` | empty | Host names and addresses the interface accepts requests for, separated by commas. Needed when it is reached by anything but `localhost` or a loopback address. The same as `--allowed-hosts` of `duckdock server`. |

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
| `DUCKDOCK_DIR` | `~/.local/share/duckdock`; `%LOCALAPPDATA%\DuckDock` on Windows | Where the installer keeps DuckDock. |
| `DUCKDOCK_BIN_DIR` | `~/.local/bin` | Where `install.sh` puts the `duckdock` command. |
| `DUCKDOCK_RELEASES` | the releases of the DuckDock repository | Where the installer and `duckdock update` look for releases. |
| `DUCKDOCK_DOWNLOAD_URL` | none | A folder or server holding `DuckDock-source.tar.gz` and `SHA256SUMS`, taken instead of a release by the installer and `duckdock update`. |

### The desktop app

| Variable | What it is |
|---|---|
| `DUCKDOCK_HOME` | Set when starting the app, the data folder instead of the app's own (see [The desktop app](../getting-started/desktop.md#where-the-data-lives)). |
| `DUCKDOCK_UPDATE_URL` | A folder served over HTTP with update descriptions (`latest*.yml`, or `canary*.yml` for preview versions) and packages, read instead of the GitHub releases of DuckDock. For trying an update build. |

### Running the server from a build

These are set by the desktop app and its build; you need them only to run a packaged server by hand.

| Variable | What it is |
|---|---|
| `DUCKDOCK_WEB_DIST` | A folder with the built interface. When set, the server serves the interface itself on its own port, `DUCKDOCK_PORT`, so the interface, the API and the event stream share one address; `DUCKDOCK_WEB_PORT` is not used then. From the source, `bun run build` at the root of the repository builds it into `web/dist`. |
| `DUCKDOCK_SERVER_FILES` | The folder with the files the server reads at run time: the built-in skills, the Claude Code program and the browser server for agents. Started from source, the server finds them in the repository. |

### Other

| Variable | What it is |
|---|---|
| `DUCKDOCK_LICENSE_CERT` | A licence certificate given at start. When set, the certificate cannot be changed from the interface. See [Licence](../project/licence.md#the-certificate). |
| `JAVA_HOME` | Where DuckDock looks for Java first, for the [model check](../concepts/step-types.md#model). It needs Java 11 or newer. |
| `DUCKDOCK_GITHUB_CLIENT_ID`, `DUCKDOCK_GITHUB_APP_SLUG`, `DUCKDOCK_GITLAB_CLIENT_ID` | For development of DuckDock only: a GitHub App or GitLab application of your own instead of DuckDock's. See [Code hosts and services](../using/code-hosts-and-services.md). |
| `DUCKDOCK_GITHUB_API` | For development of DuckDock only: the address of the GitHub API, so tests can answer in its place. Unset, it is `https://api.github.com`. |
| `DUCKDOCK_NO_DIALOGS` | `1` keeps DuckDock from opening anything on the screen: no folder chooser behind **Folder on this machine** (the folder is typed instead), no browser tab from **Open DuckDock** or `duckdock dashboard`, no file manager for a working copy. What would have opened is kept for tests to check. The smoke run, the evals and the programs task agents run set it. A test run (`NODE_ENV=test`), `CI` and a session over SSH count the same. |
| `DUCKDOCK_PICK_ANSWER` | For tests only: with the windows of the system off, the folder the chooser answers with; empty answers as a cancelled choice. |

## Settings {#settings}

Settings of DuckDock itself are kept in the database and checked by the server before they are saved.

```sh
duckdock config get                       # all settings with their descriptions
duckdock config get own_step_slots
duckdock config set own_step_slots 8
duckdock config unset own_step_slots      # back to the default
```

A stored value can still fail its check, for example after a value was written by hand or by an older
version. DuckDock then leaves that value as it is and works with the default. `duckdock config get` shows the
stored value as `kept`, and the Settings page lists each such key with the default in use. Set the key again
to replace it.

Only a person who manages DuckDock may change a setting. Most of them also have a place in the interface
([Settings](../using/settings.md)); the table gives every key, its default and what it does.

<!-- settings -->
| Key | Default | What it is |
|---|---|---|
| <Setting>theme</Setting> | `system` | The colour scheme of the interface for everyone of this DuckDock: `system` (follow the computer), `dark` or `light`. |
| <Setting>host</Setting> | `localhost` | The name or address of the machine as people reach it. The addresses of the processes DuckDock starts for tasks are built from it. |
| <Setting>own_step_slots</Setting> | `4` | How many of DuckDock's own steps (checks, commands, merges) run at once in one project, 1 to 32. Agents have their own limit: the project's slots. |
| <Setting>machine_slots</Setting> | empty | How many agents run at once on this whole machine, across every project, on top of each project's slots, 1 to 64. Empty follows the memory of the machine: one agent per gigabyte, at least 2 and at most 8. |
| <Setting>machine_own_steps</Setting> | empty | How many of DuckDock's own steps run at once on this whole machine, on top of `own_step_slots` of each project, 1 to 128. Empty is twice the agents at once on the machine. |
| <Setting>machine_checks</Setting> | `1` | How many of DuckDock's check steps (the project check, a command step, a sync and a merge, which run the project's tests and builds) run at once on this whole machine, across every project, 1 to 64. One by default, so the tests of one task do not take every core while you work. The commands an agent runs inside its own step are not counted. |
| <Setting>memory_floor_mb</Setting> | empty | Free memory of the machine, in megabytes, below which no new agent or own step starts; the task waits and says why in its feed. Empty is 2048: room for one more agent, counted at 1 GB, and 1 GB left for the rest of the machine, whatever the size of its memory. |
| <Setting>model_proxy_local</Setting> | `off` | Whether agents on this machine reach their model through DuckDock's model proxy, so the model key stays in DuckDock and never enters the agent's process: `on` or `off`. A place that is not this machine, such as a Docker container, always uses the proxy. |
| <Setting>sandbox_sockets</Setting> | empty | Unix sockets a sandboxed agent, check or command step may connect to, one absolute path per line, such as `/var/run/docker.sock` for Docker or the path in `SSH_AUTH_SOCK` for ssh-agent. Empty lets none, so no run reaches Docker, ssh-agent, gpg-agent or another service of this machine over a socket. A socket listed here is open to every sandboxed run on this machine. On Linux the sandbox cannot tell sockets apart by path, so any line opens every socket the run can see. |
| <Setting>hold_repeat_limit</Setting> | `2` | After how many identical stops in a row (the same step waiting for a person for the same reason, numbers and ids aside) a task waits as "same again" in For me and announces `hold.repeated`, 1 to 20. Moving to another step starts the count again. |
| <Setting>agent_max_loops</Setting> | `2` | How many times a task with a single agent and no pipeline goes back to its agent for rework (a failed check, a return by a person) before it waits for a person to decide, 0 to 10. |
| <Setting>learning</Setting> | `off` | Whether DuckDock learns from the work of its agents: after an agent run, a background review reads the conversation and works what it taught into the skill library. `on` or `off`. Off by default: it is background model work you turn on. |
| <Setting>learning_interval</Setting> | `10` | How many tool calls of the agents of one task pass between two background reviews of its work. `0` leaves only the review a person starts by hand. |
| <Setting>improvement_days</Setting> | `7` | How many days pass between two [improvement reviews](../using/improvements.md) of a project. A review runs only when tasks were worked on since the last one. `0` leaves only the review a person starts. |
| <Setting>chat_memory_interval</Setting> | `0` | How many messages of a person in one conversation with the lead agent pass between two background reviews of that conversation, which keep the standing facts said in it. `0`, the default, turns the review off and leaves only the one a person starts by hand. What it writes into the project knowledge waits for a person to confirm it. |
| <Setting>knowledge_pictures_cap</Setting> | `20` | How many pictures and scanned pages of one document the pictures model reads without asking. A document with more waits in <Label>Knowledge</Label> → search with its estimated price until a person allows it (`knowledge.document_read`). A picture already read is never read again. |
| <Setting>knowledge_embed_model</Setting> | empty | Model that turns knowledge into vectors for search by meaning, as the connection names it (for example `bge-m3`). Empty means search by words only. Changed with `knowledge.vectors`, which checks the model with a real request first. |
| <Setting>knowledge_embed_connection</Setting> | empty | Connection with the OpenAI API (Ollama, LM Studio, vLLM or a cloud service) that computes the vectors. A connection that is not on this machine receives the text of the knowledge. |
| <Setting>setup_later</Setting> | `off` | Whether [the introduction](../getting-started/introduction.md) is finished or put away. `off` shows it; `on` leaves only the setup list in <Label>Settings › General</Label>. |
| <Setting>desktop_update_check</Setting> | `on` | Whether the desktop app looks for a new version by itself: a short while after it starts, then every hour. `off` leaves only <Label>Check for updates</Label>. See [Updates](../using/updates.md). |
| <Setting>local_engine</Setting> | `off` | Whether the engine that runs downloaded models on this computer starts with DuckDock: `on` after starting it from Settings → Models, `off` after turning it off, which frees all the memory the models held. |
| <Setting>desktop_update_preview</Setting> | `off` | Whether the desktop app is offered preview versions: the canary builds of `main`, about once a day and tested less. `off` offers only stable versions. |
| <Setting>chat_connection</Setting> | empty | The connection (id) the lead agent and the writing help run on. Empty picks the first working one of their runtime. A task agent with no connection and no model of its own runs on it too while it works. |
| <Setting>chat_model</Setting> | empty | Model the lead agent runs on. Empty means the default of its runtime. A task agent with no connection and no model of its own runs on it too, on the lead's connection. |
| <Setting>chat_effort</Setting> | empty | How hard the lead agent thinks: `low`, `medium`, `high`, `xhigh` or `max`. Empty leaves it to the model. |
| <Setting>chat_runtime</Setting> | `claude-code` | The runtime the lead agent runs on: `claude-code`, `codex` or `duckdock` (DuckDock's own). When its connection cannot serve that runtime, or the program is missing, the lead agent moves to DuckDock's own runtime, then to the runtime of the connection. See [The lead agent](../concepts/lead-agent.md#where-it-runs). |
| `service_<role>_model`, `service_<role>_connection` | empty | The model and the account of a piece of background work. The roles: `terms` (the search terms of the knowledge, `haiku` by default, off while empty, and on a connection that does not serve it its cheapest model), `doubt` (the doubter, the separate agent that challenges the result of a step), `writing` (the writing help), `digest` (the opening of the daily digest), `improvement` (the improvement review), `memory` (the review of a conversation, `haiku` by default), `research` (the Researcher agent's work; model only; `haiku` by default, and a research run moves once to the agent's own model when it goes to the web, runs out of turns or ends without a report, with the reason in the task's feed; empty keeps the agent's own model), `lessons` (the lesson review; model only, it goes on in the agent's own session), `commits` (the messages of DuckDock's commits after a step), `pictures` (the reading of pictures, screenshots and scanned pages in the documents of the repository) and `compaction` (the summary DuckDock's own runtime writes near the end of the model's window). Empty runs the work on the model and account of the lead agent (doubt, writing, digest, improvement, memory), or of the run itself (research, lessons, compaction); `terms`, `commits` and `pictures` are off while empty. `serviceModel.list` shows every role with its model, its default and what empty means. Commit messages are written only once a model or an account is chosen for `commits`; until then, and when an answer breaks the commit rules, a commit takes the task's title. Pictures are read only once a model or an account is chosen for `pictures`, and the model must see pictures. Changed with `serviceModel.set`. |
| <Setting>model_request_capture</Setting> | `off` | For debugging DuckDock's own runtime: `on` writes the body of every request it sends to a model over the Anthropic protocol to `captures/<session>.jsonl` in the data folder, with anything shaped like a key hidden. The files hold the conversations as sent: keep them on this machine and delete them when done. |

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
| `desktop-port.json` | Only in the desktop app's data folder: the port its server listens on. The app keeps it between starts and takes a new one only when that port is taken. |
| `plugin-data/` | The data of each plugin. |

### Upgrades of the database

The database keeps a journal of the migrations applied to it. On start DuckDock applies the missing ones in
order, each in its own transaction; a migration that fails is rolled back and DuckDock does not start. Before a
non-empty database is upgraded, a copy of it is made in `backups/`.

- A database written by a newer DuckDock (it has migrations this build does not know) is not opened: update
  DuckDock, or put back a copy made before the update. The server then exits with code 76, and the desktop app
  says so in one sentence with a button to the releases page.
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
