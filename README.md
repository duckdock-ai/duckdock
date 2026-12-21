<p align="center">
  <img src="web/public/favicon.svg" alt="DuckDock" width="96">
</p>

<h1 align="center">DuckDock</h1>

<p align="center"><b>Agents do the work. You decide what ships.</b></p>

<p align="center">
  <a href="https://docs.duckdock.ai/"><img src="https://img.shields.io/badge/Docs-docs.duckdock.ai-FFD23F?style=for-the-badge" alt="Documentation"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/License-Sustainable%20Use-FFD23F?style=for-the-badge" alt="License: Sustainable Use"></a>
  <a href="https://github.com/duckdock-ai/duckdock/releases/latest"><img src="https://img.shields.io/github/v/release/duckdock-ai/duckdock?style=for-the-badge&label=Release&color=2ea44f" alt="Latest release"></a>
  <a href="https://github.com/duckdock-ai/duckdock/actions/workflows/check.yml"><img src="https://img.shields.io/github/actions/workflow/status/duckdock-ai/duckdock/check.yml?branch=main&style=for-the-badge&label=Check" alt="Check"></a>
</p>

<p align="center">
  <a href="https://github.com/duckdock-ai/duckdock/releases/latest">Download</a> ·
  <a href="https://duckdock.ai/">Website</a> ·
  <a href="https://docs.duckdock.ai/">Documentation</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

DuckDock is a desktop app and self-hosted server for handing work to AI coding agents. You don't sit
in a chat session with one agent: you describe a task, an agent does it in its own copy of the code,
and the result waits for you. You accept it or send it back with a note. Nothing reaches your code
without your decision.

A lead agent in the chat turns what you ask into tasks and gives each one to the agent that fits.
It never writes code itself. Agents, and the lead agent too, work with the model you already have:
Claude Code or Codex signed in on your machine, an API key, OpenRouter, an OpenAI-compatible server, or a
local Ollama or LM Studio.

> **Experimental.** Expect rough edges and changes between versions.

<table>
<tr><td><b>Agents first</b></td><td>A new project starts with three agents: Coder changes code, Reviewer checks a change, Researcher answers a question. Each task goes to one of them, and the task says why.</td></tr>
<tr><td><b>Its own copy of the code</b></td><td>A task that changes code gets its own git worktree and branch, so your copy is never touched and several tasks run at once. Reviewer and Researcher only read: a task of their own works in the project folder, with no worktree.</td></tr>
<tr><td><b>You decide what lands</b></td><td>Read the diff, the checks and the agent's report, then accept or send it back with a note. No agent can merge into your base branch.</td></tr>
<tr><td><b>A lead agent that shows its work</b></td><td>Ask in plain words. The lead agent reads the project, creates tasks and reports back. When it wants to change an agent, a skill, a pipeline or a project setting, it shows a draft: a pointer opens the form and fills it in, or lists the changes, and nothing is saved until you say yes.</td></tr>
<tr><td><b>Project knowledge</b></td><td>Decisions, rules and notes as pages that agents read before a task and search while they work. Every page shows who wrote it and where: the chat message or the task. What an agent wrote stays a note until a person confirms it.</td></tr>
<tr><td><b>Pipelines when you want them</b></td><td>No pipeline by default. When a task needs more steps (build, your check command, a review agent, your decision, a merge or a pull request that DuckDock watches until it is merged), draw a pipeline on the canvas, ask the lead agent to draft one, or start from a template. Ducks can run at the same time and meet at a join: three reviewers at once, or a council of models that answer blind and vote.</td></tr>
<tr><td><b>Rules and limits you set</b></td><td>Permissions say what agents do without asking, what they ask you about and what they never do; your answer can become a rule for the task, the project or yourself. Rules act on task events, such as accepting a small task whose criteria are met; the one set on by default, System problems, only pauses tasks that fail the same way and shows one problem instead. Token limits per task, per day and per week stop a run at its next tool call, and each model connection can carry a budget in dollars or tokens. Every question says why DuckDock asked and links to the rule.</td></tr>
<tr><td><b>Sandboxed by default</b></td><td>On every runtime, a task agent's shell runs in the operating system's sandbox on macOS and Linux: it writes only to its own worktree and cannot read DuckDock's data or your keys. An isolated project reaches only the hosts and local ports it lists, so a prepare step that runs <code>npm install</code> needs <code>registry.npmjs.org</code> on the list. A host an agent wants that isn't listed becomes a question to you: for this task, for the project, always for you, or refuse. Claude Code runs get no local ports at all, and unix sockets such as Docker's stay closed unless you list them. For a firmer wall, a task's agents can run in a Docker container.</td></tr>
<tr><td><b>Reach it from where you work</b></td><td>Chat with the lead agent in the terminal, work with one agent in your own folder with <code>duckdock here</code> (and take a turn back with <code>/undo</code>), use an agent from an editor over the Agent Client Protocol with <code>duckdock acp</code>, call agents from scripts through an OpenAI-compatible API, or start tasks from signed webhooks your services send.</td></tr>
<tr><td><b>Your process in the repository</b></td><td><code>duckdock process export</code> writes a project's settings, pipelines, rules, permissions and agents to <code>.duckdock/</code>, so they are reviewed in a pull request like code. Importing them back always shows the plan first; <code>duckdock process check</code> checks them in CI. The format is an open specification.</td></tr>
<tr><td><b>Cost and outcome</b></td><td>Each task shows what it cost, run by run, and how it ended: accepted the first time, after returns, returned, failed or undone. The Week view adds these up by agent, pipeline and model, and a connection with an API key shows what was spent through it against its budget.</td></tr>
<tr><td><b>Your models</b></td><td>Claude Code and Codex with their own sign-ins or API keys, OpenRouter, Ollama, LM Studio, or any OpenAI-compatible server through DuckDock's own agent runtime. Each run is weighed by the price of its own model, so a cheap model counts for less.</td></tr>
</table>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
    <img src="docs/images/board-light.webp" alt="A project's board beside the lead agent's chat: tasks in the backlog, one waiting for the person's decision, and the lead agent explaining what changed" width="100%">
  </picture>
</p>

## Install

### From the command line

One line installs DuckDock and the `duckdock` command. The installer downloads the newest release, checks it
against the checksums the release publishes, and installs [Bun](https://bun.sh) first when it is missing.

macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/duckdock-ai/duckdock/main/install.ps1 | iex
```

Then run:

```sh
duckdock
```

The first run checks the machine, offers to start DuckDock whenever you log in, starts it, and opens the
interface in your browser, already signed in. It ends with what is left to set up. Later, `duckdock` in a
terminal talks to the lead agent, and `duckdock dashboard` opens the interface again.

- `duckdock service install` and `duckdock service uninstall` turn starting at login on and off (launchd on
  macOS, systemd on Linux, Task Scheduler on Windows; no administrator rights). *Settings → General →
  Start DuckDock when I log in* does the same.
- `duckdock update` moves to the newest release and restarts the service.

The browser needs a sign-in link: the first run opens the interface with one, and `duckdock dashboard` does
the same later. The link works once and the browser stays signed in with a credential of its own. A browser
opened at the plain address shows an **Open DuckDock** button, which opens a signed-in page in your default
browser. *Settings › People* lists the signed-in browsers and signs any of them out.

### Desktop app

| Platform | File |
|---|---|
| macOS (Apple silicon) | `DuckDock-macOS-arm64.dmg` |
| Windows | `DuckDock-Windows-Setup.exe` |
| Linux | `DuckDock-Linux.AppImage` |

Download from the [latest release](https://github.com/duckdock-ai/duckdock/releases/latest). The builds
are not signed yet, so the system asks once. On macOS press **Done** when it says it cannot check the app,
then **Open Anyway** in *System Settings → Privacy & Security*. On Windows press **More info**, then **Run
anyway**. On Linux make the AppImage executable and run it (Ubuntu 22.04 and later need FUSE 2: `libfuse2`, or `libfuse2t64` on 24.04). Details in [the desktop app](https://docs.duckdock.ai/getting-started/desktop).

The app checks for new releases: on Windows and Linux it installs them, on macOS it shows the download.
0.1.0 had no update address, so if you have it, download the newer version by hand once. To get daily
preview builds of `main`, turn on **Get preview versions** in *Settings → General → Updates*.

## Quick start

1. **Connect a model.** The introduction opens on the first start. It lists what it found on your
   machine first (a signed-in Claude Code or Codex, a key in the environment, a running Ollama) and
   checks the one you pick with a real request.
2. **Add a project.** A folder on your machine (a git repository or a plain folder), one of your GitHub
   repositories, any git address, or no code at all for research.
3. **Ask the lead agent.** For example: *"look around this project and tell me what you would fix
   first"*. It creates tasks and names the agent it picked for each.
4. **Decide.** When a task waits for you, read the result and press **Accept result** or
   **Apply changes**, or send it back with a note.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/introduction-dark.webp">
    <img src="docs/images/introduction-light.webp" alt="The introduction: welcome, how DuckDock works, then a model, a project and the first work" width="80%">
  </picture>
</p>

## How a task goes

1. You ask in the chat, or add a task to the board yourself.
2. The task takes a route: the pipeline or agent named for it (the lead agent names one and says why),
   else the pipeline of its type or of the project, else the first agent.
3. An agent that changes code works in its own worktree, then the project's check command runs. A
   reading agent works in the project folder.
4. If the route has a review step, a review agent passes the change or sends it back; the rounds are
   capped.
5. The task waits for you. Accept, and the change merges into your base branch, or opens a pull
   request when the pipeline has that step. Send it back with a note, and the agent goes again.

While a task runs you see a live feed of what the agent did, the diff, the checks and what it cost.
If the agent's actions are refused several times in a row, or it needs a network address the project
doesn't allow, the task stops and asks you instead of letting the agent look for a way around.

<table>
<tr>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/task-dark.webp"><img src="docs/images/task-light.webp" alt="A task waiting for the person: each step's state, the agent's report, the review and the Accept button"></picture></td>
<td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/step-panel-dark.webp"><img src="docs/images/step-panel-light.webp" alt="A pipeline on the canvas with the panel of its Build step open"></picture></td>
</tr>
<tr>
<td align="center">A task waiting for your decision</td>
<td align="center">An optional pipeline on the canvas</td>
</tr>
</table>

## Models and runtimes

Each agent runs on a runtime and a connection. You can mix them: Coder on Claude Code, Researcher on a
local model.

| Runtime | Connect with |
|---|---|
| **Claude Code** | The sign-in already on your machine, a token, or an Anthropic API key. An Anthropic-compatible address: OpenRouter, Ollama, LM Studio, DeepSeek, Z.ai · GLM, Moonshot · Kimi, or your own. |
| **Codex** | The sign-in already on your machine, or an OpenAI API key. |
| **DuckDock runtime** | DuckDock's own agent loop. An Anthropic or OpenAI API key, or an OpenAI-compatible address: OpenAI API · compatible, Ollama, LM Studio, vLLM, Groq, Mistral, Gemini · Google, Azure OpenAI. Its shell runs in `sandbox-exec` on macOS and bubblewrap on Linux. |

The lead agent picks its runtime the same way, so the chat works with only an OpenAI key or a local
server too. DuckDock ships the Claude Code it runs (2.1.327 or newer is required); the Codex runtime uses
the `codex` program on your machine. Whatever the runtime, every tool call passes DuckDock's checks, and the tokens count toward the
project's limits.

When a provider hits its limit, the connection is set aside until the reset and the next working
connection of the same runtime takes over. More in [agents and connections](https://docs.duckdock.ai/concepts/agents-and-connections)
and [isolation](https://docs.duckdock.ai/concepts/isolation).

## Command line

The interface, the lead agent, the command line and outside agents over MCP all call the same named
commands. Programs that speak the OpenAI chat completions API reach the agents at `/v1/chat/completions`
with an API token from *Settings › Accounts › API tokens*.

```sh
duckdock                         # first run: start DuckDock and open it; then talk to the lead agent here
duckdock here                    # work with one agent directly in this folder
duckdock dashboard               # open the interface, signed in
duckdock service install         # start DuckDock when you log in
duckdock acp                     # let an editor use an agent in a folder over ACP
duckdock process export          # write the project's process to .duckdock/ in its repository
duckdock status                  # what each project is doing
duckdock task create --project myproject --title "…" --start
duckdock doctor --fix            # health checks, repairs what it can
duckdock commands task           # every command of the running DuckDock
duckdock run task.approve id=…   # run any of them by name
```

See the [command-line reference](https://docs.duckdock.ai/reference/cli).

## Documentation

Everything is at **[docs.duckdock.ai](https://docs.duckdock.ai/)**:

| Section | What it covers |
|---|---|
| [Get started](https://docs.duckdock.ai/getting-started/install) | The command line or the desktop app, the introduction, the first project and task |
| [Concepts](https://docs.duckdock.ai/concepts/tasks) | Projects, tasks, agents and routes, the lead agent, pipelines, review, knowledge, skills and plugins, isolation, permissions, rules, tokens, spending and the score of a task |
| [Using DuckDock](https://docs.duckdock.ai/using/for-me-and-notifications) | Settings, For me and notifications, the Week view, code hosts and services, harness improvements, schedules and webhooks, execution places, updates |
| [Guides](https://docs.duckdock.ai/guides/pull-request-and-ci) | Providers and local models, pull requests and CI, schedules, provider limits, measuring pipelines with evals, writing a plugin |
| [Reference](https://docs.duckdock.ai/reference/cli) | The command line (with `duckdock here` and `duckdock acp`), the command API, the OpenAI-compatible API, the process file, step types, settings and environment variables |
| [Troubleshooting](https://docs.duckdock.ai/reference/troubleshooting) and [FAQ](https://docs.duckdock.ai/reference/faq) | When DuckDock does not start, a connection fails or a task waits |

For people working on DuckDock itself: [`docs/architecture.md`](docs/architecture.md) is the design and
[`docs/engineering.md`](docs/engineering.md) the rules for code.

## Contributing

Bugs and ideas go to [issues](https://github.com/duckdock-ai/duckdock/issues); for a feature, open an
issue before a pull request. [`CONTRIBUTING.md`](CONTRIBUTING.md) has the setup, the gate
(`bun run check`) and how a change lands. Contributions are accepted under the
[contributor licence agreement](CONTRIBUTOR_LICENSE_AGREEMENT.md). Report vulnerabilities privately:
see [`SECURITY.md`](SECURITY.md).

## Licence

DuckDock is [fair-code](https://faircode.io), under the [Sustainable Use License](LICENSE.md):

- **Source available**: read it, change it, build it.
- **Self-hosted**: use it for your own work, for yourself or inside your organisation.
- **Not for resale**: selling it, offering it to others as a hosted service or shipping it inside a
  paid product needs an agreement with DuckDock.

Files with `.ee.` in their name are under the [DuckDock Enterprise Licence](LICENSE_EE.md). The name,
the logo and the ducks are not part of either licence: see [`TRADEMARK.md`](TRADEMARK.md). Components of
other authors keep their licences: [`THIRD_PARTY.md`](THIRD_PARTY.md).
