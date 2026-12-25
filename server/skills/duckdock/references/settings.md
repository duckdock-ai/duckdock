# DuckDock and project settings, task properties, spending limits and tokens

## Settings

*Settings* on the side rail opens the settings home. When a model connection is broken, the
same button opens *Models* instead, and when someone waits to be let in, *People*.

### The settings home

The home is a list of sections in four groups. Each row has a short hint and, where it helps, the current
value on the right; a row opens its section.

| Group | Rows |
|---|---|
| *You and this DuckDock* | *General* (the row shows the language), *Notifications* and *Trash* (see Undo, redo and the trash). |
| *Projects* | One row per project, with its folder and base branch. It opens the project's settings. |
| *People and access* | *People*, *Accounts* and *Permissions* (see Permissions and questions). |
| *Models and extensions* | *Models* (a red mark when a connection fails), *Connections*, *Skills* and *Plugins*. |

At the bottom the home shows the version of the desktop app and, when a newer one is found, a button that
opens Updates.

### Moving around

- **Breadcrumbs.** Every page has a trail at the top, such as *Settings › Project settings › Code and checks*.
  Each part of the trail before the last opens that level.
- **Escape** goes one level up, unless you are typing in a field or a menu is open.
- **Search.** *Search settings* is on every page. It finds sections, projects, the pages of the
  project you are in, and single settings by their name: *Base branch*,
  *Theme*, *Updates*. Picking a setting opens its page, scrolls to it and marks it
  for a moment. Arrow keys move through the results and Enter opens one.

### General

| Group | What it holds |
|---|---|
| *Look* | *Theme*. |
| *Updates* | The version, *Check for updates*, *Check automatically* and *Get preview versions*. See Updates. |
| *Lead agent* | What the lead agent remembers about you. |
| *Execution places* | Where task agents run: this machine or a Docker container, *Agents on this machine reach the model through DuckDock*, and *Sockets open to agents*. See Running in a Docker container. |
| *Advanced* | Folded by default: *Introduction and setup*, *Left by deleted projects* (data a removed project left on disk), and where the data lives. |

*Notifications*, *People*, *Accounts* and *Models* are
described in For me and notifications,
Code hosts and services and
Agents and connections. *Model for each kind of work* on the
*Models* page lists the account and model of each kind of DuckDock's own work: the lead agent (and its
runtime) first, then the search terms of the knowledge, the doubt checks, the writing help, the digest, the improvement
review, the review of a conversation, the lesson review, commit messages, compaction and the research of the
Researcher agent, which starts on a small model (Haiku) and moves once to the agent's own model when it goes to the
web, runs out of turns or ends without a report. Empty means the main model of the role (the lead agent's, or the task agent's for the work of a run); search terms, commit messages and pictures are off while empty. See Configuration.

*People* also lists the *Browsers signed in on this machine*, with
*Sign out* for each and *Sign out everywhere*. *Accounts* holds
*API tokens* for programs that use the OpenAI-compatible API: a token
is shown once when it is made and can be revoked. On *Models*, a connection with an API key shows
what was spent through it and its budget; see Tokens and spend.

### Project settings

A project's page is a home of its own, in four groups. With more than one project, a picker at the top
switches between them.

| Group | Page | What it holds |
|---|---|---|
| *Project* | *Basics* | *Name* and icon, *Slots* (agents at once), *Base branch*, *Default pipeline* and *Archive finished tasks after, days*. |
| | *Data* | *Process in the repository* (see The process file), *Work of deleted tasks* (kept for 30 days, brought back as a branch), *Hand the project over* (a project file) and *Remove project from DuckDock*. |
| *How work runs* | *Code and checks* | *Preparing the working copy*, *Project check*, *Project commands*, *Files outside git* and *Decision criteria* (what must be true to accept a task without a pipeline). |
| | *Automation* | *Agents start their subtasks*, *Release*, *Starts* (scheduled tasks), *Rules*, *Sets of rules*, *Sensitive places* and *Webhooks*. See Rules and evidence and Signed inbound webhooks. |
| | *Fields and statuses* | *Task statuses*, *Task properties* and *Linked projects*. |
| *Access* | *Access and environments* | *Agent isolation*, *Where agents work*, *Claude Code settings from the repository* and *Environments*. |
| *Money and attention* | *Spending* | Token limits per task, per day and per week. See Tokens and spend. |
| | *Notifications* | *What the lead agent hears about*: which events of this project's tasks reach the lead agent. |

*Default pipeline* can be *No pipeline: a single agent*, which is how a new project
starts: a task goes to one agent and ends with its result. See
Agents and routes.

Changes on a project page are kept until you save them: a bar at the bottom says
*You have unsaved changes* and has *Save*. Switches such as
*Agent isolation* take effect at once.

#### Task statuses

*Task statuses* are the columns of the board, in order. Each row has a colour, a name and the
state it stands for, under *Means*: *Backlog*, *Queued*,
*In progress*, *Needs you*, *Stopped* or *Done*.

- The state decides what DuckDock does with a task; the name and colour are only what you see.
- The first status of a state takes the tasks in that state. Other statuses of the same state are given to
  pipeline steps in the pipeline editor, so a task at that step shows them.
- Drag a status by its handle to reorder it, or press Enter on the handle and use the arrow keys.
- *Status* at the bottom adds one. A status can be deleted only while another status has the
  same state: every state keeps at least one.

Who moves a task from one status to another is on Statuses.

#### Task properties

*Task properties* are the fields of this project's tasks: priority, area, due date. They appear
on the task page, as table columns and filters, and agents see them.

- Each property is a row: its kind, the first few choices and how many tasks use it. A row opens to change
  the *Name* and the *Kind*: *Choice*, *Text*,
  *Number*, *Date* or *Checkbox*.
- A *Choice* property has a list of *Choices*, each with a colour. Their order is the
  order when sorting, and the queue follows the first property named "priority". Enter on the last choice
  adds the next one.
- A property that came from a plugin is shown with *from the plugin example* and changes only in
  that plugin.
- The property with the id `type` also gets *Flow for each type*: the pipeline a new task of each
  type takes, or the project's own pipeline.

#### Claude Code settings from the repository

A repository can carry its own `.claude/settings.json`: hooks, permissions, environment variables, skills,
commands and subagents. By default agents do not load it; they read only the `CLAUDE.md` and `AGENTS.md`
instructions of the repository.

*Trust the settings of the repository* turns loading on. Hooks from that file run outside the
sandbox of the task, so turn it on only for a repository you trust.

Only a person can change this switch. The lead agent and task agents are refused, even when you said yes to
a draft of the lead agent that holds it.

## Configuration

DuckDock is configured in three places:

- **environment variables** say where it runs: ports, the address, the data folder;
- **settings** stored in the database say how it behaves, and are changed with `duckdock config`;
- **project settings** belong to each project and are described in Projects.

### Environment variables

#### Where DuckDock runs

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

**`DUCKDOCK_HOST` opens the interface to a network.**
Whether people must sign in is a separate decision from the address. With the interface on a network and
DuckDock not open to people by invite, everyone who reaches it controls it. The command line warns about
it, and `duckdock doctor` reports it.

#### The command line

| Variable | What it is |
|---|---|
| `DUCKDOCK_PROFILE` | The profile in use. `duckdock --profile <name>` sets it, and with it the data folder `~/.duckdock-<name>` unless `DUCKDOCK_HOME` is set. |
| `DUCKDOCK_URL` | The address of the server the command line talks to. Default: this machine at `DUCKDOCK_PORT`. |
| `DUCKDOCK_DEBUG` | `1` prints the stack of an unexpected failure. |
| `NO_COLOR` | Any value turns colour off. |
| `BUN_INSTALL` | Where Bun is installed; `duckdock link` puts the command into its `bin` folder. |

#### The installer

| Variable | Default | What it is |
|---|---|---|
| `DUCKDOCK_DIR` | `~/.local/share/duckdock`; `%LOCALAPPDATA%\DuckDock` on Windows | Where the installer keeps DuckDock. |
| `DUCKDOCK_BIN_DIR` | `~/.local/bin` | Where `install.sh` puts the `duckdock` command. |
| `DUCKDOCK_RELEASES` | the releases of the DuckDock repository | Where the installer and `duckdock update` look for releases. |
| `DUCKDOCK_DOWNLOAD_URL` | none | A folder or server holding `DuckDock-source.tar.gz` and `SHA256SUMS`, taken instead of a release by the installer and `duckdock update`. |

#### The desktop app

| Variable | What it is |
|---|---|
| `DUCKDOCK_HOME` | Set when starting the app, the data folder instead of the app's own (see The desktop app). |
| `DUCKDOCK_UPDATE_URL` | A folder served over HTTP with update descriptions (`latest*.yml`, or `canary*.yml` for preview versions) and packages, read instead of the GitHub releases of DuckDock. For trying an update build. |

#### Running the server from a build

These are set by the desktop app and its build; you need them only to run a packaged server by hand.

| Variable | What it is |
|---|---|
| `DUCKDOCK_WEB_DIST` | A folder with the built interface. When set, the server serves the interface itself on its own port, `DUCKDOCK_PORT`, so the interface, the API and the event stream share one address; `DUCKDOCK_WEB_PORT` is not used then. From the source, `bun run build` at the root of the repository builds it into `web/dist`. |
| `DUCKDOCK_SERVER_FILES` | The folder with the files the server reads at run time: the built-in skills, the Claude Code program and the browser server for agents. Started from source, the server finds them in the repository. |

#### Other

| Variable | What it is |
|---|---|
| `DUCKDOCK_LICENSE_CERT` | A licence certificate given at start. When set, the certificate cannot be changed from the interface. See Licence. |
| `JAVA_HOME` | Where DuckDock looks for Java first, for the model check. It needs Java 11 or newer. |
| `DUCKDOCK_GITHUB_CLIENT_ID`, `DUCKDOCK_GITHUB_APP_SLUG`, `DUCKDOCK_GITLAB_CLIENT_ID` | For development of DuckDock only: a GitHub App or GitLab application of your own instead of DuckDock's. See Code hosts and services. |
| `DUCKDOCK_GITHUB_API` | For development of DuckDock only: the address of the GitHub API, so tests can answer in its place. Unset, it is `https://api.github.com`. |
| `DUCKDOCK_NO_DIALOGS` | `1` keeps DuckDock from opening anything on the screen: no folder chooser behind **Folder on this machine** (the folder is typed instead), no browser tab from **Open DuckDock** or `duckdock dashboard`, no file manager for a working copy. What would have opened is kept for tests to check. The smoke run, the evals and the programs task agents run set it. A test run (`NODE_ENV=test`), `CI` and a session over SSH count the same. |
| `DUCKDOCK_PICK_ANSWER` | For tests only: with the windows of the system off, the folder the chooser answers with; empty answers as a cancelled choice. |

### Settings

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
(Settings); the table gives every key, its default and what it does.

<!-- settings -->
| Key | Default | What it is |
|---|---|---|
| `theme` | `system` | The colour scheme of the interface for everyone of this DuckDock: `system` (follow the computer), `dark` or `light`. |
| `host` | `localhost` | The name or address of the machine as people reach it. The addresses of the processes DuckDock starts for tasks are built from it. |
| `own_step_slots` | `4` | How many of DuckDock's own steps (checks, commands, merges) run at once in one project, 1 to 32. Agents have their own limit: the project's slots. |
| `machine_slots` | empty | How many agents run at once on this whole machine, across every project, on top of each project's slots, 1 to 64. Empty follows the memory of the machine: one agent per gigabyte, at least 2 and at most 8. |
| `machine_own_steps` | empty | How many of DuckDock's own steps run at once on this whole machine, on top of `own_step_slots` of each project, 1 to 128. Empty is twice the agents at once on the machine. |
| `machine_checks` | `1` | How many of DuckDock's check steps (the project check, a command step, a sync and a merge, which run the project's tests and builds) run at once on this whole machine, across every project, 1 to 64. One by default, so the tests of one task do not take every core while you work. The commands an agent runs inside its own step are not counted. |
| `memory_floor_mb` | empty | Free memory of the machine, in megabytes, below which no new agent or own step starts; the task waits and says why in its feed. Empty is 2048: room for one more agent, counted at 1 GB, and 1 GB left for the rest of the machine, whatever the size of its memory. |
| `model_proxy_local` | `off` | Whether agents on this machine reach their model through DuckDock's model proxy, so the model key stays in DuckDock and never enters the agent's process: `on` or `off`. A place that is not this machine, such as a Docker container, always uses the proxy. |
| `sandbox_sockets` | empty | Unix sockets a sandboxed agent, check or command step may connect to, one absolute path per line, such as `/var/run/docker.sock` for Docker or the path in `SSH_AUTH_SOCK` for ssh-agent. Empty lets none, so no run reaches Docker, ssh-agent, gpg-agent or another service of this machine over a socket. A socket listed here is open to every sandboxed run on this machine. On Linux the sandbox cannot tell sockets apart by path, so any line opens every socket the run can see. |
| `hold_repeat_limit` | `2` | After how many identical stops in a row (the same step waiting for a person for the same reason, numbers and ids aside) a task waits as "same again" in For me and announces `hold.repeated`, 1 to 20. Moving to another step starts the count again. |
| `agent_max_loops` | `2` | How many times a task with a single agent and no pipeline goes back to its agent for rework (a failed check, a return by a person) before it waits for a person to decide, 0 to 10. |
| `learning` | `off` | Whether DuckDock learns from the work of its agents: after an agent run, a background review reads the conversation and works what it taught into the skill library. `on` or `off`. Off by default: it is background model work you turn on. |
| `learning_interval` | `10` | How many tool calls of the agents of one task pass between two background reviews of its work. `0` leaves only the review a person starts by hand. |
| `improvement_days` | `7` | How many days pass between two improvement reviews of a project. A review runs only when tasks were worked on since the last one. `0` leaves only the review a person starts. |
| `chat_memory_interval` | `0` | How many messages of a person in one conversation with the lead agent pass between two background reviews of that conversation, which keep the standing facts said in it. `0`, the default, turns the review off and leaves only the one a person starts by hand. What it writes into the project knowledge waits for a person to confirm it. |
| `knowledge_pictures_cap` | `20` | How many pictures and scanned pages of one document the pictures model reads without asking. A document with more waits in *Knowledge* → search with its estimated price until a person allows it (`knowledge.document_read`). A picture already read is never read again. |
| `knowledge_embed_model` | empty | Model that turns knowledge into vectors for search by meaning, as the connection names it (for example `bge-m3`). Empty means search by words only. Changed with `knowledge.vectors`, which checks the model with a real request first. |
| `knowledge_embed_connection` | empty | Connection with the OpenAI API (Ollama, LM Studio, vLLM or a cloud service) that computes the vectors. A connection that is not on this machine receives the text of the knowledge. |
| `setup_later` | `off` | Whether the introduction is finished or put away. `off` shows it; `on` leaves only the setup list in *Settings › General*. |
| `desktop_update_check` | `on` | Whether the desktop app looks for a new version by itself: a short while after it starts, then every hour. `off` leaves only *Check for updates*. See Updates. |
| `local_engine` | `off` | Whether the engine that runs downloaded models on this computer starts with DuckDock: `on` after starting it from Settings → Models, `off` after turning it off, which frees all the memory the models held. |
| `desktop_update_preview` | `off` | Whether the desktop app is offered preview versions: the canary builds of `main`, about once a day and tested less. `off` offers only stable versions. |
| `chat_connection` | empty | The connection (id) the lead agent and the writing help run on. Empty picks the first working one of their runtime. A task agent with no connection and no model of its own runs on it too while it works. |
| `chat_model` | empty | Model the lead agent runs on. Empty means the default of its runtime. A task agent with no connection and no model of its own runs on it too, on the lead's connection. |
| `chat_effort` | empty | How hard the lead agent thinks: `low`, `medium`, `high`, `xhigh` or `max`. Empty leaves it to the model. |
| `chat_runtime` | `claude-code` | The runtime the lead agent runs on: `claude-code`, `codex` or `duckdock` (DuckDock's own). When its connection cannot serve that runtime, or the program is missing, the lead agent moves to DuckDock's own runtime, then to the runtime of the connection. See The lead agent. |
| `service_<role>_model`, `service_<role>_connection` | empty | The model and the account of a piece of background work. The roles: `terms` (the search terms of the knowledge, `haiku` by default, off while empty, and on a connection that does not serve it its cheapest model), `doubt` (the doubter, the separate agent that challenges the result of a step), `writing` (the writing help), `digest` (the opening of the daily digest), `improvement` (the improvement review), `memory` (the review of a conversation, `haiku` by default), `research` (the Researcher agent's work; model only; `haiku` by default, and a research run moves once to the agent's own model when it goes to the web, runs out of turns or ends without a report, with the reason in the task's feed; empty keeps the agent's own model), `lessons` (the lesson review; model only, it goes on in the agent's own session), `commits` (the messages of DuckDock's commits after a step), `pictures` (the reading of pictures, screenshots and scanned pages in the documents of the repository) and `compaction` (the summary DuckDock's own runtime writes near the end of the model's window). Empty runs the work on the model and account of the lead agent (doubt, writing, digest, improvement, memory), or of the run itself (research, lessons, compaction); `terms`, `commits` and `pictures` are off while empty. `serviceModel.list` shows every role with its model, its default and what empty means. Commit messages are written only once a model or an account is chosen for `commits`; until then, and when an answer breaks the commit rules, a commit takes the task's title. Pictures are read only once a model or an account is chosen for `pictures`, and the model must see pictures. Changed with `serviceModel.set`. |
| `model_request_capture` | `off` | For debugging DuckDock's own runtime: `on` writes the body of every request it sends to a model over the Anthropic protocol to `captures/<session>.jsonl` in the data folder, with anything shaped like a key hidden. The files hold the conversations as sent: keep them on this machine and delete them when done. |

`duckdock config file` prints where the settings are kept.

### The data folder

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

#### Upgrades of the database

The database keeps a journal of the migrations applied to it. On start DuckDock applies the missing ones in
order, each in its own transaction; a migration that fails is rolled back and DuckDock does not start. Before a
non-empty database is upgraded, a copy of it is made in `backups/`.

- A database written by a newer DuckDock (it has migrations this build does not know) is not opened: update
  DuckDock, or put back a copy made before the update. The server then exits with code 76, and the desktop app
  says so in one sentence with a button to the releases page.
- Going back to an older version after an upgrade means restoring the copy made before it.

### Profiles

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

## Projects

A project is one body of work the agents act on: a repository, a folder, or only tasks and knowledge. It owns
its tasks, its knowledge pages, its board and its settings.

### Where the work is kept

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

### The state of a project

*State* under *More sections* on the rail (<kbd>G</kbd> then <kbd>S</kbd>) answers "where are we" without asking anyone:

- four counts at the top: running, waiting for a person, stuck, and done of total; each opens its place;
- *Where the work is*: every epic with done of total and its tasks, the ones someone has to act on
  first, done tasks folded away, and the tasks in no epic. An epic that holds tasks of other projects is shown
  whole, each such task with its project's name;
- *In epics of other projects*: the tasks of this project that belong to an epic of another
  project, under that epic;
- *Agents now*: each running task with its agent, step, time and what it does;
- *Waiting for a person*: what is stuck or waits, and for what;
- *What exists*: the plan, the knowledge areas with their pages, the latest decisions and the diagrams;
- *What changed* in the last seven days: tasks done, decisions made, diagrams drawn or updated.

Every row opens its place, and a diagram opens full screen. Ask the lead agent "where are we?" and it answers
from the same data (`report.state`) and opens the screen beside the chat.

With several projects, one line in the header counts over all of them: running, waiting for you and stuck. A
count that is zero is left out, and the line disappears when all are. It opens a list by project, and each count
opens its place in that project.

*For me* and *State* also have a switch at the top, *This project* or
*All projects*. Over all projects, For me lists what waits for you project by project, and State shows
the work of every project with the counts added up and every running agent and waiting task named with its project.
A task of another project, opened from anywhere, opens in the panel beside what you look at; the window stays in
its project, and so does the chat.

### Settings

Project settings are changed in *Settings › Project*, grouped into *Basics*,
*Code and checks*, *Access and environments*, *Automation*,
*Spending*, *Notifications*, *Fields and statuses* and *Data*,
or with the `project.update` command. Only what is given changes. The lead agent cannot save a project setting
itself: it proposes the change as a draft and saves it only when you say yes.

| Setting | What it is |
|---|---|
| `name`, `icon` | The name, and one emoji shown beside it. |
| `base_branch` | The branch tasks start from and are merged into. |
| `pipeline_id` | The default pipeline of the project. None by default: tasks go to one agent. See Agents and routes. |
| `slots` | How many agents work at once in this project. |
| `prepare_command` | Run once in the fresh working copy of every task before its first agent, for example to install dependencies. |
| `check_command` | What the *Check* step runs. |
| `carried` | Paths inside the repository that git ignores, such as `.env`, copied into the fresh working copy of every task before the prepare command. A path git does not ignore is not copied. |
| `task_budget_tokens`, `daily_budget_tokens`, `weekly_budget_tokens` | Limits in tokens weighted by the price of each run's model, for one task, for the project per day and for the project over the last seven days; `0` means none. A run does not start past a limit, and a running one stops at its next tool call. See Tokens and spending. |
| `isolation` | `on` or `off`. See Sandbox and isolation. |
| `hosts` | Names the shell of an isolated agent may reach, such as `registry.npmjs.org` or `*.github.com`, and ports of this machine, such as `localhost:5432` or `localhost:*`. When an agent needs another host, it asks you. |
| `repo_settings` | `off` (default) or `on`. On: agents load the repository's `.claude/settings.json`, with its hooks, permissions, environment variables, skills, commands and subagents. Hooks run outside the sandbox of the task, so they are loaded only as the base branch has them: when a task changed `.claude/` or `.mcp.json` in its working copy, its next run starts without the repository settings, and the task feed says so. Off: agents read only the repository's `AGENTS.md` and `CLAUDE.md`. Only a person can change it; the lead agent and task agents are refused, even from a confirmed draft. |
| `archive_days` | How long finished tasks stay on the board; `0` for always. |
| `copy_days` | How many days the working copy of a finished task stays on this machine; `0` removes it at once, `keep` never by age. One day for a new project; a project made before the setting existed keeps its copies until you turn the rule on. See Working copies on disk. |
| `notify` | Which task events the lead agent hears about with the person's next message: a decision is needed, an agent asks, a task stopped, a task is done. How each person is told is their own notification settings. |
| `agents_start` | `on`: subtasks a task agent proposes start at once, within slots and spending limits. Otherwise they wait in the backlog. |
| `queue_overlaps` | `apart` (default): when several tasks wait for a free slot, one that changes none of the files a running task changes starts first, so tasks on the same files run one after another. Priority still comes first, and overlapping tasks start when nothing else waits. `together`: priority and age only. |
| `statuses` | The columns of the board: Backlog, Queued, In progress, Needs you, Stopped and Done. *Display → Group by → Flow steps* lays the board out by the steps of the project's pipeline instead. See Statuses and the board. |
| `properties` | Fields of the project's tasks, such as priority and type. See Task properties. |

#### Prepare command

If the prepare command fails, the working copy is removed, the task stops with the output of the command, and
the next start begins the preparation again.

#### Working copies on disk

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

#### Spending limits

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
Tokens and spending; the Week view compares one week with the one
before.

#### Slots

Agents and DuckDock's own steps queue separately. Agents take the project's `slots`. Checks, commands and
merges take the DuckDock setting `own_step_slots` (4 by default), so a long check does not hold an agent's
slot. On top of that, only `machine_checks` check steps (the project check, commands, sync and
merge, 1 by default) run at once on the whole machine, so tests do not take every core while you work. A step that
waits for a person takes no slot.

### Facts from the repository

What can be read from the repository is not asked of you. The command `project.repository` downloads nothing
and changes nothing: it reads the remote address, the default branch, how far the base branch is ahead of and
behind the remote as of the last fetch, and the prepare and check commands the files suggest.

#### Rules files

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

### Statuses and the board

The engine has six task states. The statuses you see on the board are project data: a name, a colour and the
engine state the status stands for (*Means* in the settings). A pipeline step can name a status, so a task
shows that status while it stands on the step. See Statuses and the board.

### Project commands

A project can keep the commands you run all the time: a dev server, tests in watch mode, a build. Each has a
name and a shell line. Add them in the project settings, or ask the lead agent: "add a dev command that runs
`bun run dev`".

Under the chat, *Commands* lists them. *Start* runs a command in the project folder; DuckDock gives it a free
port in the `PORT` variable, keeps what it prints and shows its address. *Output* shows the last lines and
*Stop* ends it with everything it started. The same from a terminal:

```sh
duckdock run process.run project_id=<project id> name=dev
```

These commands run in the project's own folder, not in a task's working copy. An agent working on a task
starts what it needs inside its working copy instead.

### Reading the code

The *Code* view shows the project folder, or the working copy of a task, without leaving DuckDock. Open a
folder to load it, pick a file to read it with line numbers. Files that git ignores are not shown.

- A path in the chat or in a report, such as `src/cart.mjs:12-20`, is a link: it opens the file at those lines.
- Press *Add the file to the chat*, or select lines first, to attach them to your next message, the same as typing `@` and picking the file.

- The line under the source shows the current branch and the base branch.
- *Changes* lists the changed files with the lines added and removed. Compare with the last commit, or see
  the whole branch against the base branch. Pick a file to see the change in one column or side by side.
- In *Files*, changed files and the folders that hold them are marked.

The view is read-only. Changes are made by agents in a task, or by you in your own editor.

## Tokens and spending

DuckDock counts what agents use in the tokens the model reports, never in estimated money. A subscription has
no price per token, and a price is not something the model returns. But tokens are not all equal, so DuckDock
keeps them apart and weighs them the way providers bill them.

### Four kinds of token

Every run records what the model reported for it:

| Kind | What it is |
|---|---|
| Fresh input | Input the model read for the first time. |
| Cache write | Input written to the prompt cache, so the next turn can read it cheaply. |
| Cache read | Input read back from the prompt cache. |
| Output | What the model wrote. |

The runs add up to the task and to its pipeline step with the same split. Hover a number of tokens anywhere in
DuckDock to see all four kinds.

### The weights

DuckDock shows two numbers, and each is labelled.

- **Tokens** are new input and output: what the model read for the first time or wrote to the cache, plus
  what it wrote. Cache reads are left out and shown beside it where the detail is shown. A task, its summary,
  a run and its steps, the board, the live view and the status line show this number, so they always agree.
- **Weighted tokens** are for comparing cost. A cache read costs a small part of fresh input, output costs
  several times more, and a small model costs less than a large one. So the limits, a connection's budget in
  tokens, the project spending and the score of a task weigh every run by the price of the model it ran on.
  The unit is one fresh input token of Claude Opus 5.5, the reference model. On that model:

| Kind | Weight |
|---|---|
| Fresh input | 1 |
| Cache write, five minutes | 1.25 |
| Cache write, one hour | 2 |
| Cache read | 0.05, about a twentieth |
| Output | 5 |

A cheaper model counts less: about half of these on Claude Sonnet 5.5, about a fortieth on Claude Haiku 5.5,
and nothing on a free local model. A model without a known price counts as Claude Opus 5.5. The prices come
from the model catalog that ships with DuckDock.

A cache write that lasts an hour costs more than one that lasts five minutes, and it is counted at the hour
weight. DuckDock asks for the hour on Anthropic models only where a pause is likely: a turn of the
lead agent after more than five minutes of quiet, and a task agent that goes on after it
waited for a person. Other turns keep the usual five minutes.

### Where you see it

- **While an agent works**, its run shows a pulse: when it began, output tokens so far (*↓ 120 tokens*),
  and whether it is thinking. The number grows at the end of each model message, not letter by letter.
- **The status line** at the bottom shows today's tokens and, apart, what was read from the cache,
  as in *Today 1.2M tokens · 3.4M cached*. Click it for *Tokens today*: the total by
  agent and the four kinds.
- **A task** shows what it spent under *Spent*, split by kind of run when there is more than one.
  Every run of it keeps a record: the model it ran on, its tokens by kind, how long each tool call took,
  which calls failed, and what each sub-agent cost. The task feed shows how long each tool call took. Ask the
  lead agent for the spending of a task, or read it with `spend.task` and `task.report`.
- ***Settings › Project settings › Spending*** shows today and the last seven days in weighted tokens, by kind of run:
  *Work*, *Review*, *Doubt*, *Lessons*,
  *Lead agent*, *Memory of the conversation*.
- **Background work** is recorded too, each call as a run on the connection it went through: connection
  checks, the writing help, search terms for knowledge, the daily digest, memory reviews, commit messages and
  harness improvements. It counts in the connection's spend and against its budget, and the
  Week view shows it as one line, *Background work*.
- **The Week view** compares one week with the one before, by role and by pipeline step.
- **The daily digest** compares the last day with the
  day before.

The command `spend.project` gives the same numbers for a project, `spend.task` for a task, and `spend.people`
what the work each person started cost, for those who manage DuckDock.

### How a task ended

Spend says what work cost; the score says what it bought. When a task ends, DuckDock reads how from what it already
recorded, with no model call and nothing extra to pay:

| Outcome | When |
|---|---|
| *Accepted the first time* | Accepted with no return from a person or a review step. A task done by its pipeline with no person step counts here too. |
| *Accepted after returns* | Accepted after one or more returns. |
| *Returned* | A person sent it back and it is not accepted yet. |
| *Failed* | It stopped on a failed step. |
| *Undone* | Its merge was taken back. |

Next to the outcome come the facts behind it: the number of returns, whether it was accepted despite the criteria,
whether it was merged, failed checks, stops in a row, weighted tokens and the time from the request to the outcome.
A task shows it under *Outcome*, and every run of a pipeline shows its steps, returns, failed steps,
tokens and time in its record.

Over a period the scores add up: the share accepted the first time, returns per task, spend per accepted task (all
the spend over the accepted tasks, so failed work is paid for by what landed) and the median time. The
Week view shows them for a project, with the same numbers by agent, pipeline and model, and an
agent's page shows them for that agent over 30 days, by project and model when there is more than one. The
commands are `report.week`, `spend.project`, `spend.agent` and `spend.task`; rules read the score too.

### Limits

A project has three limits, in *Settings › Project settings › Spending*, all off by default:

| Limit | What happens past it |
|---|---|
| *Weighted token limit for a task* (`task_budget_tokens`) | The task's run stops and the task waits for you. |
| *Weighted token limit for a day* (`daily_budget_tokens`) | Every task's run in the project stops, and the lead agent does not answer until tomorrow or until the limit is raised. |
| *Weighted token limit for a week* (`weekly_budget_tokens`) | The same, over the last seven days. |

`0` means no limit. The limits count weighted tokens, with cache reads included at their small weight, and the
tokens of sub-agents an agent starts count toward them too. DuckDock checks them before a run starts and
before a turn of the lead agent. A run that crosses a limit while it works stops at its next tool call; the
task waits for you with the reason and keeps its session, so after you raise the limit it goes on from where
it stopped.

A connection has its own budget, set on its row in *Settings › Models*: an amount, in dollars
for an API key or a model server and in weighted tokens for a subscription, that never renews or renews every
day or every month, from an optional start day. DuckDock checks it before every run through the connection;
past it, new runs wait. The row shows the bar with what is left, and for a connection billed per use what
DuckDock spent through it today, this month and in total
(see Usage and limits).

When a project passes 80% of its daily or weekly limit, and again when it uses all of it, you get a
*Token budget* notice, once per level a day. Where it reaches you is in your
notification settings.
