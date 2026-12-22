# Something does not work, provider limits, common questions, proposing an improvement to DuckDock

## Troubleshooting

Start with the health checks and the log. They name most problems directly.

```sh
duckdock doctor          # health checks of this machine and of DuckDock
duckdock doctor --fix    # apply the repairs the checks know
duckdock logs --follow   # watch DuckDock's log
duckdock server status   # the service, the ports and whether DuckDock answers
```

The logs are in `logs/` in the data folder: `~/.duckdock/logs` for a command-line install, the app's data
folder for the desktop app (see Where the data lives).

You can also ask the lead agent: "why is this task waiting?", "why did the check fail?". It reads the same
state you see.

### DuckDock does not start

| What you see | What to do |
|---|---|
| The browser shows *Open DuckDock* instead of the interface | The interface lets a browser in only with a one-time sign-in link or the key of this machine. Press *Open DuckDock*: it opens the interface in your default browser, signed in. Under *Another way*, run `duckdock dashboard` or paste the contents of `local.key` from the data folder; a model key does not go there, it is added in Settings › Models. See Opening the interface in a browser. |
| The page says *DuckDock isn’t running at this address* | The page is open but the DuckDock server behind it does not answer. Open the desktop app, or run `duckdock server start`, then press *Retry*. The sign-in comes back once the server answers. |
| The port is in use | Another program, or another DuckDock, holds `4400` or `4401`. Stop it, or give this one other ports: `duckdock server install --port 4410 --web-port 4411`, or `DUCKDOCK_PORT` and `DUCKDOCK_WEB_PORT`. |
| The data folder cannot be written | `duckdock doctor` names the folder. Fix its owner or rights, or set `DUCKDOCK_HOME` to a folder you own. |
| "This database was written by a newer DuckDock", or in the app *This data was made by a newer version of DuckDock. Install the newest version.* | The data folder was used by a newer version. Update DuckDock, or restore a copy made before the update from `backups/`. See Upgrades of the database. |
| "Database migration … failed and was rolled back" | Nothing was changed. Report it with the log; meanwhile run the previous version on a copy of the data folder. |
| `duckdock: command not found` | The installer links the command into Bun's folder of programs. Add `~/.bun/bin` to your PATH, or run `bun duckdock …` in the checkout. |
| The commands `projects`, `tasks`, `task …` are missing | They come from the running DuckDock and appear only when it answers. Start it with `duckdock server start` or `duckdock server run`. |

### The desktop app

| What you see | What to do |
|---|---|
| *DuckDock did not start* | The server didn't answer when the app opened. The window shows the last lines of its log; the causes are the ones above. |
| *DuckDock's server stopped* | The server stopped while the app was open. Your tasks and settings are safe. Press *Restart*, or *Open log* to see why it stopped. |
| The app asks before quitting | Agents are still working or the lead agent is still answering. *Quit anyway* stops them mid-task; *Keep running* leaves the app open. |
| The app does not open the first time | The builds are not signed yet. Follow Opening an unsigned build. On Linux, an AppImage that does not start may need `libfuse2`. |

The desktop app keeps its server on the same port between starts, so links to it keep working. If that port
is taken, it picks a new one and keeps that.

### A connection does not work

A connection counts only after the model answered a short request. When the check fails, the connection shows
one of these reasons:

| Reason | What to do |
|---|---|
| *Sign-in needed* | The sign-in expired or was never made. Open the connection and sign in again; for a program such as Claude Code, sign in to it in a terminal first. |
| *Key rejected* | The provider did not accept the key or token. Replace it. |
| *Billing problem* | The provider reports a balance or payment limit. Check the account with the provider. |
| *Limit reached* | The provider does not take requests for now. Wait, or connect another one. See Provider limits. |
| *Server unreachable* | Check the address and that the server runs: `ollama serve`, LM Studio's server switched on. |
| *No reply* | The model did not reply in time. Check again. |
| *Model not found* | The server does not know this model. Correct the list of models of the connection. |
| *Not working* | The details under the reason say what the provider answered. |

A Claude subscription works only through the Claude Code runtime, and a ChatGPT sign-in only through Codex.
API keys and your own addresses also work with DuckDock's own runtime. See
Providers and local models.

### An agent does not run

| What you see | What to do |
|---|---|
| "Claude Code … is too old" | DuckDock passes Claude Code its settings and sandbox off the command line, which needs Claude Code 2.1.327 or newer. The desktop app and a fresh install ship one. A server run from a checkout needs `duckdock update`; a Docker image needs a newer `claude`. |
| A Claude Code agent cannot reach a service on `localhost` | Claude Code runs get no port of this machine, whatever *Allowed hosts* says. Run the agent on DuckDock's own runtime or on Codex, which open this machine port by port. See Allowed hosts. |
| An agent cannot reach Docker, ssh-agent or another socket | Sandboxed runs reach no unix socket unless it is listed in `sandbox_sockets`. See Unix sockets. |
| The task is in Stopped with "Did not start" | The agent's run was refused before it began: its connection is down, its budget is spent, or its runtime cannot work in the task's folder. The bar names the reason; nothing ran, so there is nothing to accept and the task is not counted in the week's score. Fix the cause, then press *Start*. |
| The task waits, and no model is connected | Connect one in *Settings › Models*. Agents wait for a working connection. |
| "This step needs a sandbox" | With isolation on, the shell of a task agent runs in a sandbox, and the run never goes without it. On Linux, install bubblewrap (`bwrap`) with user namespaces allowed. Or, knowingly, turn isolation off for the project, or give the agent the Claude Code runtime. See Sandbox and isolation. |
| "The DuckDock runtime works with an API key or an own model address" | The agent is on DuckDock's own runtime, and its connection is a subscription sign-in. Give the agent the Claude Code or Codex runtime, or a connection with a key or an address. |
| "DuckDock did not start the work: the model runs with a context of … tokens" | A local model's window is under 32,768 tokens. Raise it (Ollama: `num_ctx` or `OLLAMA_CONTEXT_LENGTH`; LM Studio: *Context Length*) and reload the model, or choose a larger one. See The minimum window. |
| The task waits with *Reach an address* | The agent wants a host that isn't on the project's list. Answer in the task: *For this task*, *For the project*, *Always for me* or *Refuse*. See When an agent needs a host that isn't listed. |
| The prepare command fails to download packages | In an isolated project the prepare command reaches only the hosts on the project's list, and nobody is asked. Add the registry it needs to *Allowed hosts*, such as `registry.npmjs.org` for `npm install`. See Allowed hosts. |
| The task stopped after refused actions | The agent's actions were refused 3 times in a row or 20 in all. Read the refused actions in the task, then choose *Continue*, *Return with a note* or *Stop*. |
| The step stopped at the turn limit | That is the step's budget, not a failure. Start the task again: it continues in the same session. Raise the agent's *Turn limit* if it happens often. |
| The run does not start, or stopped in the middle, because of a token limit | The task or the project reached its limit for the task, the day or the week. Raise it in the project settings and start the task again: it goes on in the same session. Or wait until the day or the week spent less. Past the project's daily or weekly limit the lead agent doesn't answer either. |
| The model call failed after retries | The task's feed names the kind of failure and quotes the provider. See When a model call fails. |

### A task waits or stops

| What you see | What to do |
|---|---|
| *Needs you* | An agent asked a question, the work waits for your decision, a person step was reached, an outcome has no line, or DuckDock could not go further. The task says which. |
| The *Project check* step was passed by, and broken code reached review | The project has no check command, so the step has nothing to run. Set one in the project settings; DuckDock suggests it from the repository. |
| The agent cannot run the tests | Set the prepare command (for example `bun install` or `npm ci`) so dependencies are installed in every new working copy. |
| Files such as `.env` are missing in the working copy | Add their paths to the project's carried files. Only files git ignores are carried. |
| The pull request or CI step waits | The `gh` program is not installed on the machine DuckDock runs on, or nothing gives it access. Install `gh`, then connect GitHub in DuckDock (the task author's own connection or a shared one is used), or run `gh auth login`. See Code hosts and services. |
| The model check step waits | The model check needs Java 11 or newer, from your system or `JAVA_HOME`. The step's panel installs the checker program with one button. |
| The merge step waits | Your own checkout stands on the target branch and has changes that overlap the merge. Commit or put them aside, then run the step again. |
| The rework rounds are used up | The reviewer and the worker did not agree within the pipeline's *Revision rounds*. Read the last review and decide. |

### A code host does not work

| What you see | What to do |
|---|---|
| *DuckDock cannot reach this repository* | The DuckDock app is not installed on that repository, or you did not choose it. Press *Add it on GitHub* (or *Change repositories* in the connection) and tick it. |
| *Reconnect required* | The access expired or was revoked. Press *Reconnect*: GitHub or GitLab shows a code again, and the chosen repositories stay as they are. |
| A push fails though the connection works | Knowing your account does not prove write access. Check that you, and the app, may push to that repository. |
| GitLab reaches more projects than you want | A GitLab sign-in sees every project you can reach. To limit it, paste a project or group access token instead. |

### The interface on another machine

The server listens on this machine only. To open the interface from another machine, start DuckDock with
`--host 0.0.0.0` (or `DUCKDOCK_HOST`) and list the name or address you reach it by with
`--allowed-hosts` (or `DUCKDOCK_ALLOWED_HOSTS`, separated by commas); only loopback addresses count without it. Open DuckDock to people by invite
first: otherwise everyone who reaches it controls it. `duckdock server run` refuses to listen beyond this
machine until then, and `duckdock doctor` warns about it.

### Questions

Common questions have their own page: FAQ.

## FAQ

**Does DuckDock send my code anywhere?**
Only to the model provider you connected, as part of the agents' requests, and to the services you connected
for the steps you placed. DuckDock has no server of its own that receives your data. With a local model
(Ollama, LM Studio, vLLM) nothing leaves your machine for the model.

**Can an agent push or merge on its own?**
No. An agent's shell refuses `git push`, however the command spells it. DuckDock merges at a merge step, after
your decision. See Review and acceptance.

**Does accepting a task merge it?**
Only when its route merges. A task whose route merges its changes or opens a pull request offers
*Apply changes*. A task with nothing to merge (a review, an answer to a question, or work that
changed no files) offers *Accept result* and simply ends.

**Which pipelines come with DuckDock?**
None. DuckDock comes with three agents (Coder, Reviewer, Researcher), and each task goes to one of them. Every
pipeline is one you draw or ask the lead agent to build. See Agents and routes
and Pipelines.

**Can I use DuckDock without git?**
Yes. A plain folder works: DuckDock keeps its history in its own data folder. A project without a folder works
too, for research and texts.

**Can I use my Claude or ChatGPT subscription?**
Yes, through its own program signed in on this machine: Claude Code for a Claude subscription, Codex for
ChatGPT. DuckDock's own runtime doesn't take a subscription; it works with API keys and model servers. See
Providers and local models.

**Can I use a local model?**
Yes. Connect Ollama, LM Studio or vLLM in *Settings › Models*. On DuckDock's own runtime the model
needs a context window of at least 32,768 tokens; raise Ollama's `num_ctx` if it starts smaller. See
Local models.

**Which providers work besides Anthropic and OpenAI?**
OpenRouter, DeepSeek, Z.ai and Moonshot through their Anthropic-compatible APIs, and Groq, Mistral, Gemini,
Azure OpenAI and any other OpenAI-compatible server through DuckDock's own runtime.

**Is the agents' shell sandboxed on Linux?**
Yes. DuckDock's own runtime uses bubblewrap on Linux and `sandbox-exec` on macOS. Without a working sandbox a
step that needs one doesn't run. See Sandbox and isolation.

**Can an agent read my SSH keys or other projects?**
Not in an isolated project. The sandbox closes your home folder except the toolchain places a run needs, and
always hides `.ssh`, `.aws`, `.gnupg` and other key folders, for every runtime: Codex too runs inside it (see
Codex).

**Do I need GitHub or GitLab?**
No. A local repository is enough. Connect a code host when you want pull requests, CI checks, issues or private
clones. See Code hosts and services.

**Can each person on a team use their own GitHub account?**
Yes. When you connect GitHub or GitLab, choose *For me*. Your tasks then push and open pull
requests in your name. A connection made *For everyone* is used for tasks whose author has none of
their own.

**How much does it cost to run?**
DuckDock counts the tokens the model reports, split into new input, cached input and output. Token limits per
task and per day count them weighted by price. See Tokens and spend and the
Week view.

**Will DuckDock change its own pipelines or prompts?**
Not by itself. The improvement loop proposes changes; nothing applies until a person accepts. See
Improving the harness.

**Where do I report a bug?**
In the [repository's issues](https://github.com/duckdock-ai/duckdock/issues), with the output of
`duckdock doctor` and the relevant lines of the log. A vulnerability goes by the
Security page instead.

## What happens at a provider limit

A subscription or a key has limits. When a provider stops accepting requests until a limit resets, DuckDock
does not fail the task. It marks the connection as limited until a time, moves the work to another connection
when one fits, and otherwise makes the task wait and go on by itself.

### How DuckDock learns about a limit

A limited connection carries a time: *limited until*. Two sources set it.

| Source | What it tells |
|---|---|
| The runtime, during a run | An event that the provider refused the request by limit, with the reset time when the provider gives one. On the DuckDock runtime, a short rate limit is retried first; only a limit that resets later than in a minute ends the turn as limited (see Providers and local models). |
| Plan usage | A usage window that is used up completely. |

When a run fails with the reason *limit* and no reset time came with it, DuckDock reads the plan usage again
to find the time.

### What happens to the connection

A limited connection **stays working**: it is not broken and needs no repair. It is only not given to an
agent until the time has passed.

The limit lifts:

- on its own, when the time has passed;
- at once, after a successful check of the connection.

### What happens to the task

DuckDock looks for another connection the agent can use.

| The agent | Where its run can move |
|---|---|
| has no connection of its own | The next working connection of the same runtime, in the order the connections were added (the lead's connection is tried first while it works). |
| has its own connection | Another working connection of the same provider. |

Then one of two things happens, and the task's feed says which:

- **Another connection fits.** The step goes on with it:

  > Step "Build": the connection hit the provider limit. Going on with another connection of the same
  > provider.

- **None fits.** The task is parked until the earliest reset among the limited connections, takes no slot,
  and goes on by itself:

  > Step "Build": the connection hit the provider limit. The task goes on by itself at 14/12/2026, 18:00,
  > when the limit resets.

A wait for a limit is not a failure. The tries of the step's policy are not spent on it, and the task is not
stopped for a person.

### What you can do

- **Wait.** Nothing is lost; the task continues after the reset.
- **Add a second account.** A connection flagged as having its own account keeps its own sign-in beside the
  one on the machine. With two connections of one provider, work moves to the other when one is limited. See
  A second account.
- **Check the connection** after the provider lets you in again. A successful check lifts the limit at once.
- **Look at the usage.** The connection's card in *Settings › Models* shows the
  *5 hours* and *Week* windows with how much is left and when they reset. A limited
  connection shows until when.

### Limits that are yours, not the provider's

Three other things stop a run. They look similar and are not the same.

| What | Where it is set | What happens |
|---|---|---|
| The token limit of a task, or of a project per day or per week | Project settings | The run does not start, or a running one stops at its next tool call; the task stops with an explanation and waits for a person. Past the daily or weekly limit the lead agent doesn't answer either, until the window frees up or the limit is raised. The limits count tokens weighted by price; see Tokens and spend. |
| *Budget* of a connection | The connection, until the budget renews or is raised | The connection is not given to an agent; the run moves to the next one that fits. |
| The turn limit of an agent | The agent | The step goes on hold with the session kept; a repeated start continues from the same place. |

### Sign-in expiry

The expiry of a sign-in comes from the sign-in program. Three days before it, the account card warns.

## Improving the harness

Lessons improve skills from one task. The
improvement loop looks across the work of a whole project and proposes changes to DuckDock's setup itself:
pipelines and what each is for, agent prompts, skills, and the tools of a step. **Nothing changes until a person
accepts.**

### Where proposals come from

- **A review of the work.** Once a week (the setting `improvement_days`), and only when agents
  worked since the last one, a model reads what DuckDock recorded over the last 14 days. It reads where review returned work,
  why people rejected it, which steps were held, failed or retried, which tool calls were refused or failed,
  how many tokens each step took, which skills lessons changed, and which tasks the lead agent routed to the
  wrong pipeline. It proposes a change only when it is fairly sure (confidence 0.7 or more) and has evidence.
  Most reviews propose nothing.
- **The lead agent.** When a missing tool, a rule or a pipeline stands in its way, it files a proposal that
  says what it was trying to do.
- **By hand.** Ask the lead agent to review the work, or press *Review the work* beside open
  proposals. The review is recorded as a run of the kind *Harness improvement*, so you see what it
  cost.

### The inbox

Proposals wait in *Harness improvements* on the *For me* page, and as an
*Improvement proposed* notice. The section is shown only while a proposal is open. A proposal is
folded to its kind, title, the first line of why and *Accept*; a click opens:

- what kind of change it is: *Pipeline*, *Pipeline purpose*, *Agent prompt*,
  *Skill*, *Tools*, *Missing* or *Rule in the way*;
- *Why*, and for one from the lead agent *What was being attempted*;
- *Evidence*: the signal, how many times it happened, and links to the tasks;
- *What runs on acceptance*: the exact commands, from a fixed list (pipeline, agent, skill and project
  changes). A proposal with no command says so, and accepting it puts a task for it on the board.

### Decide

| Button | What happens |
|---|---|
| *Accept* | DuckDock runs the commands in order, on your behalf, so the pipeline history and the skill log name you. If a command fails, the proposal is marked *Did not apply*, with the reason. |
| *Accept without eval* | For a change to prompts, skills or tools that has not been judged yet. Then it is your call. |
| *Reject…* | Opens a field for the reason; *Reject* sends it. The reason is kept: the same change is not proposed again, and the next review reads it. |

A change to prompts, skills or tools is first judged by the evals battery on real tasks: better, same or
worse. Until then it shows *Waits for evals*. After *evals: worse*, only
*Accept without eval* applies it.

Decided proposals stay below the open ones, with who decided and when. The lead agent may accept or reject
only after asking you.

### Settings and commands

The review is model work that runs on its own: unlike lessons and the review of a conversation, it is on by
default, once a week, and only after agents have worked. `improvement_days` sets the days
between reviews (7 by default; `0` runs it only by hand). See
Configuration.

| Command | What it does |
|---|---|
| `improvement.list` | Open and decided proposals of a project. |
| `improvement.review` | Run a review now. |
| `improvement.signals` | The counts a review reads. |
| `improvement.accept` | Accept a proposal; `without_eval` to skip the evals. |
| `improvement.reject` | Reject with a reason. |
