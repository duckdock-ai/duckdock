---
title: Troubleshooting
description: What to do when DuckDock does not start, a connection fails, an agent does not run or a task waits.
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
| The browser shows <Label>Open DuckDock</Label> instead of the interface | The interface lets a browser in only with a one-time sign-in link or the key of this machine. Press <Label>Open DuckDock</Label>: it opens the interface in your default browser, signed in. Under <Label>Another way</Label>, run `duckdock dashboard` or paste the contents of `local.key` from the data folder; a model key does not go there, it is added in Settings › Models. See [Opening the interface in a browser](../getting-started/install.md#opening-the-interface-in-a-browser). |
| The page says <Label>DuckDock isn’t running at this address</Label> | The page is open but the DuckDock server behind it does not answer. Open the desktop app, or run `duckdock server start`, then press <Label>Retry</Label>. The sign-in comes back once the server answers. |
| The port is in use | Another program, or another DuckDock, holds `4400` or `4401`. Stop it, or give this one other ports: `duckdock server install --port 4410 --web-port 4411`, or `DUCKDOCK_PORT` and `DUCKDOCK_WEB_PORT`. |
| The data folder cannot be written | `duckdock doctor` names the folder. Fix its owner or rights, or set `DUCKDOCK_HOME` to a folder you own. |
| "This database was written by a newer DuckDock", or in the app <Label>This data was made by a newer version of DuckDock. Install the newest version.</Label> | The data folder was used by a newer version. Update DuckDock, or restore a copy made before the update from `backups/`. See [Upgrades of the database](./configuration.md#upgrades-of-the-database). |
| "Database migration … failed and was rolled back" | Nothing was changed. Report it with the log; meanwhile run the previous version on a copy of the data folder. |
| `duckdock: command not found` | The installer links the command into Bun's folder of programs. Add `~/.bun/bin` to your PATH, or run `bun duckdock …` in the checkout. |
| The commands `projects`, `tasks`, `task …` are missing | They come from the running DuckDock and appear only when it answers. Start it with `duckdock server start` or `duckdock server run`. |

## The desktop app

| What you see | What to do |
|---|---|
| <Label>DuckDock did not start</Label> | The server didn't answer when the app opened. The window shows the last lines of its log; the causes are the ones above. |
| <Label>DuckDock's server stopped</Label> | The server stopped while the app was open. Your tasks and settings are safe. Press <Label>Restart</Label>, or <Label>Open log</Label> to see why it stopped. |
| The app asks before quitting | Agents are still working or the lead agent is still answering. <Label>Quit anyway</Label> stops them mid-task; <Label>Keep running</Label> leaves the app open. |
| The app does not open the first time | The builds are not signed yet. Follow [Opening an unsigned build](../getting-started/desktop.md#opening-an-unsigned-build). On Linux, an AppImage that does not start may need `libfuse2`. |

The desktop app keeps its server on the same port between starts, so links to it keep working. If that port
is taken, it picks a new one and keeps that.

## A connection does not work

A connection counts only after the model answered a short request. When the check fails, the connection shows
one of these reasons:

| Reason | What to do |
|---|---|
| <Label>Sign-in needed</Label> | The sign-in expired or was never made. Open the connection and sign in again; for a program such as Claude Code, sign in to it in a terminal first. |
| <Label>Key rejected</Label> | The provider did not accept the key or token. Replace it. |
| <Label>Billing problem</Label> | The provider reports a balance or payment limit. Check the account with the provider. |
| <Label>Limit reached</Label> | The provider does not take requests for now. Wait, or connect another one. See [Provider limits](../guides/provider-limits.md). |
| <Label>Server unreachable</Label> | Check the address and that the server runs: `ollama serve`, LM Studio's server switched on. |
| <Label>No reply</Label> | The model did not reply in time. Check again. |
| <Label>Model not found</Label> | The server does not know this model. Correct the list of models of the connection. |
| <Label>Not working</Label> | The details under the reason say what the provider answered. |

A Claude subscription works only through the Claude Code runtime, and a ChatGPT sign-in only through Codex.
API keys and your own addresses also work with DuckDock's own runtime. See
[Providers and local models](../guides/providers-and-local-models.md).

## An agent does not run

| What you see | What to do |
|---|---|
| "Claude Code … is too old" | DuckDock passes Claude Code its settings and sandbox off the command line, which needs Claude Code 2.1.327 or newer. The desktop app and a fresh install ship one. A server run from a checkout needs `duckdock update`; a Docker image needs a newer `claude`. |
| A Claude Code agent cannot reach a service on `localhost` | Claude Code runs get no port of this machine, whatever <Label>Allowed hosts</Label> says. Run the agent on DuckDock's own runtime or on Codex, which open this machine port by port. See [Allowed hosts](../concepts/isolation.md#allowed-hosts). |
| An agent cannot reach Docker, ssh-agent or another socket | Sandboxed runs reach no unix socket unless it is listed in `sandbox_sockets`. See [Unix sockets](../concepts/isolation.md#unix-sockets). |
| The task is in Stopped with "Did not start" | The agent's run was refused before it began: its connection is down, its budget is spent, or its runtime cannot work in the task's folder. The bar names the reason; nothing ran, so there is nothing to accept and the task is not counted in the week's score. Fix the cause, then press <Label>Start</Label>. |
| The task waits, and no model is connected | Connect one in <Label>Settings › Models</Label>. Agents wait for a working connection. |
| "This step needs a sandbox" | With isolation on, the shell of a task agent runs in a sandbox, and the run never goes without it. On Linux, install bubblewrap (`bwrap`) with user namespaces allowed. Or, knowingly, turn isolation off for the project, or give the agent the Claude Code runtime. See [Sandbox and isolation](../concepts/isolation.md#the-sandbox-on-each-system). |
| "The DuckDock runtime works with an API key or an own model address" | The agent is on DuckDock's own runtime, and its connection is a subscription sign-in. Give the agent the Claude Code or Codex runtime, or a connection with a key or an address. |
| "DuckDock did not start the work: the model runs with a context of … tokens" | A local model's window is under 32,768 tokens. Raise it (Ollama: `num_ctx` or `OLLAMA_CONTEXT_LENGTH`; LM Studio: *Context Length*) and reload the model, or choose a larger one. See [The minimum window](../guides/providers-and-local-models.md#the-minimum-window). |
| The task waits with <Label>Reach an address</Label> | The agent wants a host that isn't on the project's list. Answer in the task: <Label>For this task</Label>, <Label>For the project</Label>, <Label>Always for me</Label> or <Label>Refuse</Label>. See [When an agent needs a host that isn't listed](../concepts/isolation.md#when-an-agent-needs-a-host-that-isnt-listed). |
| The prepare command fails to download packages | In an isolated project the prepare command reaches only the hosts on the project's list, and nobody is asked. Add the registry it needs to <Label>Allowed hosts</Label>, such as `registry.npmjs.org` for `npm install`. See [Allowed hosts](../concepts/isolation.md#allowed-hosts). |
| The task stopped after refused actions | The agent's actions were refused 3 times in a row or 20 in all. Read the refused actions in the task, then choose <Label>Continue</Label>, <Label>Return with a note</Label> or <Label>Stop</Label>. |
| The step stopped at the turn limit | That is the step's budget, not a failure. Start the task again: it continues in the same session. Raise the agent's <Label>Turn limit</Label> if it happens often. |
| The run does not start, or stopped in the middle, because of a token limit | The task or the project reached its limit for the task, the day or the week. Raise it in the project settings and start the task again: it goes on in the same session. Or wait until the day or the week spent less. Past the project's daily or weekly limit the lead agent doesn't answer either. |
| The model call failed after retries | The task's feed names the kind of failure and quotes the provider. See [When a model call fails](../guides/providers-and-local-models.md#when-a-model-call-fails). |

## A task waits or stops

| What you see | What to do |
|---|---|
| <Label>Needs you</Label> | An agent asked a question, the work waits for your decision, a person step was reached, an outcome has no line, or DuckDock could not go further. The task says which. |
| The <Label>Project check</Label> step was passed by, and broken code reached review | The project has no check command, so the step has nothing to run. Set one in the project settings; DuckDock suggests it from the repository. |
| The agent cannot run the tests | Set the prepare command (for example `bun install` or `npm ci`) so dependencies are installed in every new working copy. |
| Files such as `.env` are missing in the working copy | Add their paths to the project's carried files. Only files git ignores are carried. |
| The pull request or CI step waits | The `gh` program is not installed on the machine DuckDock runs on, or nothing gives it access. Install `gh`, then connect GitHub in DuckDock (the task author's own connection or a shared one is used), or run `gh auth login`. See [Code hosts and services](../using/code-hosts-and-services.md). |
| The model check step waits | The model check needs Java 11 or newer, from your system or `JAVA_HOME`. The step's panel installs the checker program with one button. |
| The merge step waits | Your own checkout stands on the target branch and has changes that overlap the merge. Commit or put them aside, then run the step again. |
| The rework rounds are used up | The reviewer and the worker did not agree within the pipeline's <Label>Revision rounds</Label>. Read the last review and decide. |

## A code host does not work

| What you see | What to do |
|---|---|
| <Label>DuckDock cannot reach this repository</Label> | The DuckDock app is not installed on that repository, or you did not choose it. Press <Label>Add it on GitHub</Label> (or <Label>Change repositories</Label> in the connection) and tick it. |
| <Label>Reconnect required</Label> | The access expired or was revoked. Press <Label>Reconnect</Label>: GitHub or GitLab shows a code again, and the chosen repositories stay as they are. |
| A push fails though the connection works | Knowing your account does not prove write access. Check that you, and the app, may push to that repository. |
| GitLab reaches more projects than you want | A GitLab sign-in sees every project you can reach. To limit it, paste a project or group access token instead. |

## The interface on another machine

The server listens on this machine only. To open the interface from another machine, start DuckDock with
`--host 0.0.0.0` (or `DUCKDOCK_HOST`) and list the name or address you reach it by with
`--allowed-hosts` (or `DUCKDOCK_ALLOWED_HOSTS`, separated by commas); only loopback addresses count without it. Open DuckDock to people by invite
first: otherwise everyone who reaches it controls it. `duckdock server run` refuses to listen beyond this
machine until then, and `duckdock doctor` warns about it.

## Questions

Common questions have their own page: [FAQ](./faq.md).
