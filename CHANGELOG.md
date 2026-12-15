# Changelog

What changed for the people who use DuckDock, newest first. Each version has a tag `vX.Y.Z`; how a
version is cut is in `RELEASING.md`.

## Unreleased

- **Open DuckDock in one click.** The sign-in screen of a local DuckDock has one button that opens DuckDock in your default browser at a one-time link; the command and the pasted key are under Another way, and a pasted model key is refused on the spot instead of being sent. Settings › People lists the browsers signed in on this machine, with Sign out for each and everywhere, and shows where the key of this machine is.
- **A browser never holds the key of this machine.** Signing in a browser (by `duckdock dashboard`, the desktop app or the pasted key) now gives it a credential of its own, kept on the server only as a hash, ended by signing out or by `people.forgetBrowsers`; browsers signed in before must sign in once more. The cookie is Secure behind https, `duckdock dashboard` opens a private redirect page instead of putting the one-time link on a command line, and only loopback addresses and listed names count as this machine.
- **A decision before any agent ran opens cleanly.** A task that waits for a person before it has a working copy no longer asks for that copy's changes, so opening it on the board gives no error.
- **Editors over ACP.** `duckdock acp` speaks the Agent Client Protocol over stdio, so an editor such as Zed can use a DuckDock agent in a folder: answers and tool calls stream in, and each approval the agent needs is asked in the editor.
- **Signed inbound webhooks.** A project can take events its services push: each webhook has its own address and secret, checks GitHub's `X-Hub-Signature-256` or DuckDock's timed signature, refuses replays, stale and oversized deliveries, and starts a task that raises `service.event` for the project rules. Settings › Automation › Webhooks adds, copies, rotates and revokes them and shows recent deliveries.
- **An OpenAI-compatible API.** `POST /v1/chat/completions` (whole or streamed) and `GET /v1/models` let an editor or a script talk to the lead agent of a project or start a named agent as a task, with the rights of the person whose API token it uses. Tokens are made and revoked in Settings › Accounts › API tokens; callers cannot bring their own tools.
- **Cheaper, less forgetful compaction in DuckDock's own runtime.** Near the window the agent first loses only the text of old tool outputs, kept in files it can read again; a summary is written only when that is not enough. On the recall eval with a small local model it kept 94% of the planted facts against 39% for the summary.
- **Agents search the whole project, not only its pages.** Knowledge search now also covers the
  documents of the repository (README and `docs/`, in place, from the main branch), past tasks and
  earlier conversations with the lead agent. PDF and Word specifications are read, a finding in a PDF
  cites its page, and a scanned PDF without text is listed as left out with the reason; plugins add
  other formats. Every finding says whether it is a confirmed rule, a note to check or history.
- **Knowledge comes when it is needed.** A task starts with pointers to the sections related to it, an
  agent that opens a file gets the gotchas and decisions that name it, and a new conversation with the
  lead agent points to earlier ones on the same subject.
- **Search by meaning through a connection.** Vectors come from any connection with the OpenAI API
  (Ollama, LM Studio, vLLM or a cloud service) in batches, with a cache; a cloud connection is marked
  because the text of the knowledge goes there. The separate address setting is gone.
- **A Knowledge step in the first run** shows what agents could search and turns it on in one screen.
- **Text that gives orders to agents is marked** in findings and listed for a person.
- **The lead agent knows DuckDock itself.** It reads the built-in skill `duckdock`, references made from
  this documentation and the step types, before it proposes a pipeline, a rule, a permission or a kind of
  evidence, and `list_workflow` says what every step type and setting means. An agent on a pipeline step
  is told the step it is on and the steps after it.
- **Agents see their real limits.** An agent's first message names when the step started, its turns,
  the step timeout and what is left of the task's token budget; about every ten minutes it is told how
  much time has passed.
- **Agents report a broken task or environment without stopping.** `report_problem` is there for every
  agent; the reports reach *For me*, grouped per task and for the environment, with repeats counted.
- **Delegation when it pays off.** Workers and the lead agent read what they need themselves and hand a
  study away only when it is a separate question, instead of a fixed count of files.
- **Fewer tokens per request in DuckDock's own runtime.** Rarely used tools, every tool of a connected
  tool server and the DuckDock tools a step does not load at start, are no longer sent in full. The agent
  sees their names, loads the definitions it needs with `ToolSearch` and calls them with `ToolCall`. A work
  step sends about 4,300 fewer tokens of tool definitions with every request, and the prompt cache stays
  valid because the tool list never changes during a run.
- **Spending limits hold during a run.** A run that crosses the task, daily or new weekly limit stops at
  its next tool call, and the task waits for you with the reason and its session kept. Tokens of
  sub-agents count toward the limits, and each run is weighed by the price of the model it ran on.
- **What a run did, in numbers.** The task feed shows how long each tool call took. A tool that keeps
  failing gets a note on the third failure in a row and ends the run on the twentieth. The spending of
  a task lists every run with its model, its tokens by kind, the time and failures of each tool, and
  what each sub-agent cost.
- **Codex runs under DuckDock's limits.** Every Codex tool call passes DuckDock's guard, the turn
  limit and the repeat limits; in an isolated or read-only run Codex works inside DuckDock's sandbox
  with the project's hosts, and its tokens count toward budgets and summaries. A step whose runtime
  cannot hold a limit it needs is refused with the plain reason before the work starts.
- **Safety checks fail closed.** A plugin check that breaks, or a Claude Code guard hook that fails,
  now refuses the call instead of letting it run. A review step, or any agent that may only read, is
  write-protected by the system sandbox even in a project with isolation off, and it cannot start
  host processes. Outside tool servers' read-only hints are not trusted, each tool server call has
  its own time limit, and DuckDock's own tool servers limit how often one run or person calls them.
- **The lead agent works with any model connection.** It runs on Claude Code, on DuckDock's own runtime
  or on Codex, chosen in *Settings → Models → Models by role*; when its account does not fit that runtime,
  it moves to DuckDock's own. So the chat works with only an OpenAI key or your own OpenAI-compatible
  server, with streaming, questions, drafts, steering and compaction. Background work (the doubter,
  the digest, the memory and improvement reviews, the writing help) also runs on any working connection.
- **The lead agent asks before what widens access.** Changing DuckDock's own settings, sending
  notifications to a chat service, importing a project with its settings, and installing or turning on
  plugins, marketplaces and MCP servers are asked about every time, in every mode. The question also
  comes when one command runs another inside it, and one answer covers the whole call.
- **Chat with the lead agent in a terminal.** `duckdock` with no command opens the project's
  conversation in the terminal: the answer as it is written, each step with ✓ or ✗, the agent's
  questions and drafts answered in place, a status line with the time, the model and the context.
  Enter queues a message while the agent works, Tab sends it at once, Esc stops; `/tasks`, `/board`,
  `/approve`, `/return`, `/model` and `/help` reach the rest. It works against a remote DuckDock too.
- **The desktop app updates itself.** It looks for a new version in the newest GitHub release a few
  seconds after it starts and then once a day. *Settings → General → Updates* shows the version, the
  state of the check or the download, **Check for updates**, **Check automatically** and **Get preview
  versions**; a calm notice in the corner offers the restart or the download.
- **Preview versions.** A canary build of `main` is published about once a day as a pre-release. Turn
  on **Get preview versions** in *Settings → General → Updates* to receive them; everyone else keeps
  getting only stable versions.

## 0.1.0 — 2026-12-13

DuckDock is an experimental harness for AI coding agents, built on a different approach. Instead of
sitting in a chat session with an agent, you hand it a task. Each task gets its own copy of your code
and goes through a route of steps you set up: the agent writes the code, your project's checks run,
another agent reviews, and you decide. Nothing reaches your code until you accept it.

This is the first public version. Expect rough edges and changes between versions.

### What's in it

- **A task board.** Every task runs in its own git worktree and branch. For each task you see what the
  agent did, the diff, the checks, the cost and a report.
- **Pipelines of ducks.** The steps a task goes through: work, the project check, review by an agent, a
  person's decision, merge, pull request, CI checks and more. Your first project comes with one
  pipeline, "Regular task". You can draw your own on the canvas or ask the lead agent to build one.
- **A lead agent in the chat.** It reads your project, creates tasks, chooses a pipeline and reports
  back. It can't write files or run commands itself.
- **Project knowledge.** Pages that agents read before a task and search while they work. When a task
  teaches something new, it comes back to you as a proposal to accept.
- **Skills** that agents load when they fit, with lessons written back into them after a task. Every
  change is kept in a journal and can be rolled back.
- **Schedules, plugins and connections:** schedules that start tasks on their own, connections to
  GitHub, GitLab, trackers and chats, and tool servers over MCP.
- **Notifications, a daily digest and a weekly review.** Choose what reaches you and where (the bell,
  a desktop notification or a chat), set quiet hours, get a summary of the day, and see how the week
  went: what was done, what got stuck, returns and their reasons, and tokens by role.
- **Your own code host access.** Give DuckDock access to the repositories you choose on GitHub's own
  page (the DuckDock AI app), or connect GitLab with a code. Each person on a team connects their own
  account, and tasks push and open pull requests as their author.
- **A canvas like a workflow editor.** Group steps, pin a step's output, and try a pipeline on a sample
  task before it runs for real.
- **The harness improves itself.** It collects signals from its own runs and proposes changes with
  evidence, which you accept or drop.
- **Safety.** Task agents run their shell in an operating-system sandbox. They write only to their own
  copy and reach only the addresses the project allows. Reviewing steps can't write, and merging is up
  to you.

### Install

Download the file for your system from the assets below. The builds are not signed with a paid
certificate yet, so the system asks for confirmation the first time you open DuckDock.

**macOS (Apple Silicon)**: `DuckDock-macOS-arm64.dmg`

1. Open the `.dmg` and drag DuckDock into Applications.
2. Open DuckDock. macOS says it can't check the app for malicious software. Press **Done**.
3. Open **System Settings → Privacy & Security**, scroll down to the note about DuckDock and press
   **Open Anyway**. Confirm with your password or Touch ID.
4. From then on DuckDock opens normally.

There is no build for Intel Macs in this version.

**Windows**: `DuckDock-Windows-Setup.exe`

1. Run the installer.
2. If SmartScreen says "Windows protected your PC", press **More info**, then **Run anyway**.
3. DuckDock installs for your user and starts.

**Linux**: `DuckDock-Linux.AppImage`

1. Make the file executable: `chmod +x DuckDock-Linux.AppImage`
2. Run it: `./DuckDock-Linux.AppImage`

On Ubuntu 22.04 and later, AppImages need FUSE 2: `sudo apt install libfuse2` (on 24.04 the package is
called `libfuse2t64`).

**Command line (macOS and Linux)**: to run DuckDock as a server instead of the desktop app, use
`install.sh` and then `duckdock setup`. The steps are in the README.

### Connect a model

DuckDock doesn't include a model. Agents use the one you connect. On first start, the introduction
shows what it found on your machine and checks the connection with one short request. You can
connect:

- **Claude Code** or **Codex**, if it's already signed in on this machine
- an **API key** from Anthropic or OpenAI
- **OpenRouter**
- a local model server: **Ollama** or **LM Studio**
- your own server with an Anthropic-compatible API

Next, add a project: a folder on your machine, one of your GitHub repositories, or any git address.

### Known limits

- **Unsigned builds.** Each system asks for confirmation the first time, as described above.
- **No automatic updates yet.** The app reports updates as not configured. To update, download the
  next version from the releases page.
- **macOS:** Apple Silicon only.
- **GitLab** gives access to every project you can reach; to limit it to chosen projects, use a
  project access token.
- **Your data is local.** DuckDock keeps it on your machine. There is no cloud version yet.
