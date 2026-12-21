---
title: CLI
sidebar_label: CLI commands
description: Every command of the duckdock program, with its options and exit codes.
---

# The `duckdock` command

`duckdock` runs DuckDock and talks to the running one. Its commands come from two places:

- **commands of the program itself**: setup, the server and its service, health checks, logs, backups;
- **commands of the running DuckDock** (projects, tasks, pipelines, knowledge), which show up once it answers.

In a clone of the repository the same commands are `bun duckdock …`.

```sh
duckdock --help
duckdock <command> --help
```

## Global options

| Option | What it does |
|---|---|
| `--profile <name>` | Use the DuckDock kept in `~/.duckdock-<name>`. A profile name is lower-case letters, digits and dashes. |
| `--no-color` | No colour in the output. The `NO_COLOR` variable does the same. |
| `-V`, `--version` | Print the version and the commit. |
| `--json` | On most commands: print JSON instead of text. |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Done. |
| `1` | Failed. |
| `2` | Incomplete: something is left to do, or a check itself could not run. |

With `--json`, a failure is printed as `{ "ok": false, "error": { "type", "message" } }`. Set `DUCKDOCK_DEBUG=1` to
print the stack of an unexpected failure.

## chat

```sh
duckdock
duckdock chat [--project <name>]
```

`duckdock` with no command first makes sure DuckDock runs and is set up: while DuckDock does not answer or a
required setup step is left, it runs [`setup`](#setup), which starts DuckDock and opens the interface in the
browser, signed in. Once everything is set up it opens, in a terminal, the conversation with the lead agent of the project whose
folder holds the current folder (`duckdock chat --project <name>` opens another): the same conversation as in the app. The answer
is printed as it is written, each step with ✓ or ✗, and questions, confirmations and drafts are answered in place,
by option number or in your own words. It talks to the server only over HTTP, so a remote DuckDock works the same.
Lines read from a pipe are sent one by one.

| Key | What it does |
|---|---|
| Enter | Send; while the agent works, the message waits in the queue. |
| Tab | Complete a command; while the agent works, send at once. |
| Esc | Stop the agent; waiting messages come back to the input. |
| Ctrl+J, Alt+Enter | A new line. |
| Ctrl+C | Clear the input, stop, leave. |

| Command | What it does |
|---|---|
| `/tasks` | Open tasks of the project. |
| `/task <id>` | A task and what is known about it. |
| `/board` | The board by state. |
| `/approve [id]` | Accept a task that waits for you. |
| `/return [id] <what to change>` | Send a task back for rework. |
| `/new` | Start a new conversation. |
| `/model [id]` | The model of the lead agent. |
| `/settings [key [value]]` | Read or change a setting. |
| `/status`, `/copy`, `/help`, `/quit` | Server, project and context; copy the last answer; help; leave. |

Any other `/command` goes to the lead agent as it is (for example `/compact`).

## here

```sh
duckdock here [--continue] [--runtime <id>] [--model <id>]
```

Work with one agent directly in the current folder, turn by turn, with approvals and diffs. The folder is your
own: no working copy is made, and the agent may commit there. Its hooks and git config stay closed to it.
`--continue` goes on with the last session in this folder; `--runtime` (`claude-code`, `codex` or `duckdock`) and
`--model` choose what the session runs on.

Each question the agent asks shows why DuckDock asked and a link to the rule, and takes an answer by number or by
letter: `y` once, `s` for this session, `p` for the project, `a` always for you, `n` to refuse. The approval mode
(Shift+Tab or `/mode`) is `ask` (ask each time), `edits` (allow edits) or `all` (allow all in this folder).

| Command | What it does |
|---|---|
| `/undo` | Take back the file changes of the agent's last turn. It lists what changed (`+` added, `~` changed, `-` removed) and asks; `y` puts the files back as they were before the turn and removes the files it added. Your own changes from before the turn stay, and files git ignores are left alone. The next turn is told which files were put back. Only the last turn, and not while the agent works. |
| `/task [what to do]` | Hand the conversation to a task on the board, in its own working copy. |
| `/check` | Run the project check in this folder. |
| `/review` | A reviewer reads the uncommitted change. |
| `/mode [ask\|edits\|all]` | When to ask for approval. |
| `/model [id]`, `/runtime [id]` | The model or the runtime of the next turn. |
| `/new`, `/copy`, `/status`, `/help`, `/quit` | A new session in this folder; copy the last answer; folder, project, runtime and model; help; quit. |

Any other `/command` goes to the agent as it is. Editors reach the same sessions with [`duckdock acp`](#acp).
Without a terminal, `duckdock` on a set-up DuckDock opens the interface instead, as [`dashboard`](#dashboard) does.

## setup

```sh
duckdock setup [options]
```

First-time setup: checks this machine, starts DuckDock, verifies the agent connection with a real request and
shows what is left. Walked through in [Set up](../getting-started/setup.md).

| Option | What it does |
|---|---|
| `--non-interactive` | Ask nothing; decide with the flags below. |
| `--service` | Install and start the background service without asking. |
| `--no-service` | Do not install the background service. |
| `--no-open` | Do not open the interface in a browser. |
| `--no-check` | Do not send real requests to verify the steps. |
| `--json` | Print one JSON document. |

In a terminal, when you decline the service, `setup` runs DuckDock in that terminal until Ctrl+C.

## service

```sh
duckdock service install [--port <port>] [--web-port <port>] [--host <address>] [--force] [--json]
duckdock service status [--no-probe] [--json]
duckdock service uninstall [--json]
```

Start DuckDock when you log in: a launchd agent on macOS, a systemd user unit on Linux, a Task Scheduler task
of your user on Windows (a script in the Startup folder when Windows refuses the task). None needs
administrator rights. `install` also starts DuckDock now; `uninstall` stops it and removes what starts it,
and the data stays. The options of `install` are those of [`server install`](#options-of-server-run-and-server-install).
*Settings → General → Start DuckDock when I log in* and the `startAtLogin.set` command do the same from the
interface and for the lead agent.

## server

Run DuckDock, and manage it as a service of this system: launchd on macOS, systemd on Linux, Task Scheduler on
Windows.

| Command | What it does |
|---|---|
| `server run` | Run DuckDock in this terminal until it is stopped. |
| `server install` | Install DuckDock as a service and start it. |
| `server start` | Start the installed service. |
| `server stop` | Stop the service. |
| `server restart` | Stop the service and start it again. |
| `server status` | The service, the ports and whether DuckDock answers. |
| `server uninstall` | Stop DuckDock and remove its service. The data stays. |

### Options of `server run` and `server install`

| Option | What it does |
|---|---|
| `--port <port>` | Port of the server. |
| `--web-port <port>` | Port of the interface. |
| `--host <address>` | Address the interface listens on. Default `127.0.0.1`. |
| `--allowed-hosts <names>` | Host names the interface answers to besides its address, separated by commas: for when it is reached under a name of its own. |
| `--force` | On `run`: listen beyond this machine even when DuckDock is not open to people by invite. On `install`: also replace an installed service. |
| `--json` | On `install`: print JSON. |

`server install` remembers the ports, the address and the allowed host names in `service.json` in the data
folder, so later commands find the same DuckDock and the service keeps answering to the same names.

:::warning Listening beyond this machine
With a `--host` other than this machine, and DuckDock not open to people by invite, everyone who reaches the
address would control it. `server run` and `server install` refuse this unless `--force` is given, and
`duckdock doctor` reports it.
:::

### Options of `server status`

| Option | What it does |
|---|---|
| `--no-probe` | Do not ask the server. |
| `--require-rpc` | Exit with an error when the server does not answer. |
| `--json` | Print JSON. |

`server start`, `stop`, `restart` and `uninstall` take `--json`.

## status

```sh
duckdock status [--json]
```

What DuckDock is doing: each project with its tasks counted by state (Running, Queued, Needs you, Stopped,
Backlog, Done), and the people here now when DuckDock is open to people. Exits with `1` when DuckDock does not
answer.

## doctor

```sh
duckdock doctor [options]
```

Health checks and quick fixes for the DuckDock on this machine.

| Option | What it does |
|---|---|
| `--fix`, `--repair` | Apply the repairs the checks know. |
| `--deep` | Also check the database file. |
| `--lint` | Exit `1` when something is found, `2` when a check itself failed. |
| `--severity-min <level>` | What counts for `--lint`: `info`, `warning` or `error`. Default `warning`. |
| `--only <id...>` | Run only these checks. |
| `--skip <id...>` | Leave these checks out. |
| `--json` | Print JSON. |

### The checks

| Id | What it looks at |
|---|---|
| `bun-runtime` | Bun is 1.3 or newer. |
| `tools` | `bun` and `git` are in PATH. |
| `claude-cli` | The `claude` program is in PATH. |
| `programs` | Programs that features need, as the running DuckDock reports them. |
| `data-folder` | The data folder can be written. |
| `local-key` | The key of this machine cannot be read by other users. Repairable. |
| `interface-build` | The interface is built. Repairable. |
| `server-service` | The service is installed, up to date and running. Repairable. |
| `server-health` | DuckDock answers, and its port is not taken by something else. |
| `open-door` | The interface does not listen beyond this machine without invites. |
| `backups` | A copy of the database exists and is less than 24 hours old. Repairable while DuckDock runs. |
| `disk-space` | At least 1 GB is free where DuckDock keeps its data. |
| `database-integrity` | The database file is whole. Runs only with `--deep`. |

## logs

```sh
duckdock logs [options]
```

DuckDock's log, through the running server. When DuckDock does not run, it prints the end of the newest log
file instead.

| Option | What it does |
|---|---|
| `--limit <lines>` | How many lines from the end. Default `200`. |
| `--follow` | Keep printing new lines. |
| `--interval <ms>` | How often to ask when following. Default `1000`. |
| `--plain` | Lines as written, without colour. |
| `--json` | One JSON record per line. |

## config

DuckDock's own settings. Every key, with its default, is listed in [Configuration](./configuration.md#settings).

| Command | What it does |
|---|---|
| `config get [key]` | One setting, or all of them with their descriptions. |
| `config set <key> <value>` | Change a setting. The server checks the value. |
| `config unset <key>` | Put a setting back to its default. |
| `config file` | Where the settings are kept. |

All four take `--json`.

## backup

Create, verify and restore backup archives. An archive holds the database and the files that belong to it.

| Command | What it does |
|---|---|
| `backup create` | Make an archive. |
| `backup list` | Archives in the data folder. |
| `backup verify <archive>` | Check that an archive unpacks and its database is whole. |
| `backup restore <archive>` | Put a DuckDock back to what an archive holds. What is there now is set aside, not deleted. |

| Option | On | What it does |
|---|---|---|
| `--output <file>` | `create` | Where to write the archive. Default: `backups/` in the data folder. |
| `--verify` | `create` | Check the archive after writing it. |
| `--yes` | `restore` | Do not ask. Without it, `restore` only says what it would replace. |
| `--json` | `create`, `list`, `verify` | Print JSON. |

`backup restore` refuses while DuckDock is running: stop it first with `duckdock server stop`. What was there
before the restore is moved into a `before-restore-<time>` folder in the data folder.

## users

People of this DuckDock. These commands matter when DuckDock is open to people by invite; otherwise there is
one person on this machine and nobody signs in.

| Command | What it does |
|---|---|
| `users list` | People, their roles and who is here now. Takes `--json`. |
| `users invite --role <role>` | Make a sign-in link for one person. `--note <text>` says who it is for. Takes `--json`. |
| `users approve <id>` | Let in a person who came by an invite and waits. |
| `users set-role <id> <role>` | Change a person's role. |
| `users remove <id>` | Remove a person. Their sessions end at once. |

An invite link works once and is shown only when it is made.

## plugins

Plugins of this DuckDock. See [Writing a plugin](../guides/write-a-plugin.md).

| Command | What it does |
|---|---|
| `plugins list` | Every plugin with its state and what it adds, and the data removed plugins left behind. Takes `--json`. |
| `plugins install <source>` | Put a plugin into the plugins folder from a folder or a git address. It stays off until enabled. `--ref <ref>` takes a branch, tag or commit of a git address; a full commit id pins the plugin. `--link` links a folder instead of copying it. |
| `plugins enable <id>` | Turn a plugin on. Its code then runs inside the DuckDock server with everything the server can reach. |
| `plugins disable <id>` | Turn a plugin off. What it added goes away at once. |
| `plugins reload <id>` | Read a plugin that is on again after its code changed. |
| `plugins update <id>` | Bring a plugin installed from git to a newer commit, or to `--ref <ref>`. A version that does not load is rolled back. |
| `plugins remove <id>` | Turn a plugin off and delete it from the plugins folder. `--with-data` deletes its database, state, task values and settings too; `--keep-data` keeps them for a reinstall. One of them is required. |
| `plugins forget-data <id>` | Delete the data a removed plugin left behind. |
| `plugins check <folder>` | Try a plugin folder without installing it. |
| `plugins init <id>` | Write a new plugin with one step and one command. `--dir <folder>` says where. |

Each takes `--json`.

## dashboard

```sh
duckdock dashboard [--no-open] [--json]
```

Open the interface in a browser, signed in as the owner of this machine. `--no-open` only prints the
address. The link signs you in once: on this machine only it is valid for fifteen minutes, and when DuckDock is
open to people for seven days. The link is written to a page in the data folder that only you can read, and that
page is opened, so the link never shows on a command line. The browser then holds a credential of its own, never
the key of this machine. A browser opened at the address without the link shows <Label>Open DuckDock</Label>,
which does the same from the sign-in screen.

## commands and run

```sh
duckdock commands [about] [--json]
duckdock run <command> [fields...] [options]
```

`commands` lists everything the running DuckDock can do, as named commands: the same ones the interface and
the lead agent use. A word narrows the list.

`run` runs one of them by name, as the owner of this machine.

| Option | What it does |
|---|---|
| `--shape` | Show the input the command takes and do not run it. |
| `--input <json>` | The whole input as one JSON object. |
| `--json` | Print JSON. |

Fields are written as `name=value`. A value is read as JSON when it is JSON, so `start=true` is a boolean and
`slots=3` a number; anything else is text. Fields given this way are laid over `--input`.

```sh
duckdock commands task
duckdock run task.approve --shape
duckdock run task.approve id=<task id>
```

More in [The command API](./command-api.md).

## update {#update}

```sh
duckdock update [--dry-run] [--no-restart] [--json]
duckdock update status [--json]
```

Update DuckDock to the newest stable release, or along the git branch its checkout follows, then install
dependencies, build the interface and restart the running service. An installed copy downloads the release,
checks it against the release's `SHA256SUMS`, installs it next to the running version and switches `current`
to it; `DUCKDOCK_DOWNLOAD_URL` takes the release from another folder or server. On a release, only stable versions
(`vX.Y.Z`) count: a release candidate (`vX.Y.Z-rc.N`) or a preview build (`vX.Y.Z-canary.<stamp>`) is never
taken. Preview builds reach only the desktop app; see [Updates](../using/updates.md).

| Option | What it does |
|---|---|
| `--dry-run` | Say what would happen and change nothing. |
| `--no-restart` | Leave the running service as it is. |
| `--json` | Print JSON. |

In a clone, `update` refuses when the checkout has changes of its own, or follows nothing to update from.
`update status` exits with `2` when there is something to update to.

## acp

```sh
duckdock acp [--runtime <id>] [--model <id>]
```

Speak the [Agent Client Protocol](https://agentclientprotocol.com) (version 1) over standard input and
output, so an editor that supports it (Zed, for example) can use a DuckDock agent in a folder. Each session the
editor opens is a `duckdock here` session in that folder: the same agent, the same approval modes, the same
questions. Standard output carries only JSON-RPC.

| Protocol | What DuckDock does |
|---|---|
| `initialize` | Version 1, no session loading, text and embedded context in prompts, no images. |
| `session/new` | Opens a session in `cwd` (an absolute path). MCP servers the editor offers are not added: the agent keeps DuckDock's tools. |
| `session/prompt` | Sends the text, links and embedded files of the prompt and answers with `end_turn`, or `cancelled` after a cancel. |
| `session/cancel` | Stops the turn, as Esc does in `duckdock here`. |
| `session/update` | Each message of the agent as `agent_message_chunk`; each tool as `tool_call`, then `tool_call_update` when it ends. |
| `session/request_permission` | Each question of the session, with its options (once, this session, the project, always, no). The answer goes back through `ask.answer`; a cancelled request is a refusal. |

`--runtime` and `--model` set the runtime and the model of every session, as in `duckdock here`.

In the editor, add a custom agent server whose command is `duckdock` with the argument `acp`.

## link

```sh
duckdock link [--dir <folder>] [--remove] [--json]
```

Put the `duckdock` command on PATH: a link from Bun's folder of programs to this checkout. `--dir` chooses
another folder, `--remove` takes the link away. A file that is not the link DuckDock made is left alone.

## completion

```sh
duckdock completion [--shell <shell>] [--install]
```

Generate a shell completion script for `zsh`, `bash` or `fish`. Without `--shell` it takes the shell from the
`SHELL` variable. `--install` adds the script to the shell's profile.

## process

```sh
duckdock process export [folder] [--project <name>] [--json]
duckdock process check [folder]
duckdock process import [folder] [--project <name>] [--apply] [--also <ids>] [--json]
```

The process of a project as files in its repository, under `.duckdock/`; see
[the process file](./process-file.md).

- `export` writes the files of a project into the folder.
- `check` reads the files of the folder and imports them as a trial into a new, empty DuckDock that it
  starts itself. It prints the plan and every refusal, and exits with `1` on a refusal. It needs no
  running DuckDock, so CI can run it.
- `import` shows the plan of bringing the files into a project; `--apply` changes the project, and
  `--also` names the other projects a shared pipeline or agent may change too.

The project is the one of the current folder unless `--project` names one.

## Commands of the running DuckDock

When DuckDock answers, its own commands are added to the program: the tools of its connection for outside
programs, with `_` read as a space (`task_create` is `task create`). Each takes its fields as options, and the
values of the required options may be given in order instead. Run any of them with `--help` to see its
options.

| Command | What it does |
|---|---|
| `projects` | List projects with their repository, base branch, slots, check command and task counts by status. |
| `tasks [project]` | List the tasks of a project. `--status` filters: `backlog`, `ready`, `running`, `review`, `done`. |
| `task <id>` | One task in detail, with its latest events. |
| `task create` | Create a task. `--project`, `--title`, `--description`, `--pipeline`, `--start`. |
| `task start` | Queue a backlog task. |
| `task message` | Send a message to the task as the operator. |
| `task stop` | Stop the agent that is working on the task. The task stays, with its working copy. |
| `task diff` | The full change of a task against the base branch. |
| `agents` | List the agents DuckDock can run. |
| `workflow` | How a project works: its statuses, every pipeline step by step, and the step types. |
| `statuses save` | Change the statuses of a project. |
| `pipeline save` | Create a pipeline, or replace the steps of one. |
| `memory list`, `memory search`, `memory read` | Read the project knowledge. |
| `memory save`, `memory move`, `memory edit-section` | Change the project knowledge. |

```sh
duckdock tasks myproject --status review
duckdock task create --project myproject --title "…" --description "…" --start
```

When DuckDock does not answer, these commands are absent, and the help says so.
