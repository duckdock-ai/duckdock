# What agents may do: permission rules, rule sets, questions, the sandbox, allowed hosts

## Permissions and questions

The sandbox decides where a command runs. Permissions decide which actions an agent takes
without asking, which ones it asks you about, and which ones it may never take.

### Three layers

| Layer | What it is | Can it be changed? |
|---|---|---|
| **The hard floor** | Commands refused in every project: `sudo` and the like, erasing a disk or the home folder, code downloaded or decoded and run by a shell, `git push`, power off, reading the keychain. | No. |
| **Rules** | Allow, ask or deny for a command, an edit, an address, a tool or a DuckDock action. | Yes: in **Settings › Permissions**, or by answering a question. |
| **Your answer** | What you decide when an agent asks. | It becomes a rule of the scope you pick. |

Commands are read the way the shell reads them, so quoting or escaping a name does not get around a rule.

### When an agent asks

A question shows what the agent wants to do, the risk in plain words, the agent's reason, and where it runs.
It also says why DuckDock asked: the rule that matched (from a rule set, a person, or the session's mode), the
default for that kind of action, or a run of refused actions. **Open the rule** takes you to that rule in
**Settings › Permissions**, where you can change or revoke it. The same line shows on the chat card and in
`duckdock here`, where it is a link to the rule.

You answer with one of:

| Answer | What it does |
|---|---|
| Once | Allows this exact action one time. |
| For this task / for this conversation | Allows it until the task or the conversation ends. |
| For the project | A rule for every agent of the project. DuckDock shows the pattern it will keep, such as `bun run build *`. In a shared installation only a manager can give this answer. |
| Always for me | A rule for your own work, in every project. |
| Refuse | The agent does not do it. A note you add goes to the agent. |

- A task that asks waits for you, and the agent spends nothing while it waits. It goes on in the same session
  with your answer.
- When the task stops waiting without your answer (you send it back to work, move it, accept or stop it), its open
  questions close as unanswered: they leave **For me**, and the task history says so. If the agent needs the same
  thing again, it asks anew.
- If the lead agent or an agent in a folder asks while you are away, the question stays open under **For me**
  and as a notice. Your answer reaches the agent when you give it.
- Some actions are never remembered and are asked every time: publishing a package, dropping a database,
  cloud commands, and commands whose effect cannot be read (code inside a string, a script, a program named by a
  variable).
- A rule made by an answer never lifts a rule that denies.

### Presets

A preset is a ready set of rules. A project always has one; you pick it in **Settings › Permissions** and can
change it rule by rule. Your own rules stay when you pick another preset.

| Preset | What an agent may do without asking |
|---|---|
| **Read only** | Read the project, read web pages and search the web, and report. It changes no file: the sandbox closes writing too. Every command but reading asks. |
| **Ask** | Read the project and run read-only commands. Any other command, a web page or a search of a site that is not listed, and an address the shell reaches, ask first. |
| **Auto** | The default. Work inside the sandbox: edit its working copy, run the project's checks and commands, reach the public internet from the shell (install packages, download files), read web pages and search the web; each address is written down in what ran without asking. The private network stays closed: loopback, private ranges, link-local and cloud metadata addresses, CGNAT, unique-local and the like are refused, checked on the address a name resolves to. Still asked: uploading files, copying to another machine, raw sockets, secrets and tokens going out, publishing, cloud and database commands, rewriting history outside the sandbox. Pushes stay refused. |
| **Full access** | Fewer questions: only publishing, cloud and database commands ask, and the shell reaches any address. The sandbox and the hard floor still hold. |

Reading a web page here means DuckDock's own page tool fetching it, or the agent's browser opening it. The shell,
`git` and the package managers keep to the project's list of addresses: under **Auto** they still ask about a new
one, and the task says that the shell asked, with the command. Pages never reach the private network on their own:
this machine, private addresses (10.x, 172.16–31.x, 192.168.x, link-local) and `.local` names, also behind a public
name, are open only on the ports and hosts the project lists, and anything else there is asked about.

A task or an agent can have its own preset: pick it under **What agents may do** in the task panel. The task's
preset wins over its agent's, and the agent's over the project's. Picking one needs the right to manage the
project, the same as changing its rules.

#### Ran without asking

Whenever a rule lets something through that would otherwise be a question (a web page, a search, an address, a
DuckDock action), DuckDock writes it down: the page or the search with its address or words, the agent, and the
rule that allowed it. The task history has a line for it, and **Settings › Permissions › Ran without asking**
lists them. **Ask next time** turns any of them back into a question.

The hard floor holds under every preset.

### Rules

A rule has a kind, a pattern, an effect, where it applies (anywhere, inside the sandbox, outside it) and whom it
is for (this installation, you, a project, a step, an agent, a task, a conversation).

- When several rules match, **deny** wins, then **ask**, then **allow**.
- A pattern of `*` alone is the default for its kind: it counts only when no other rule matches.
- Every rule shows where it came from (a set, a person, an answer) and when it was last used. Any rule can be
  revoked; the answers list keeps the record.

## Sandbox and isolation

A list of banned commands is not a guard: any command that isn't on the list gets around it. So for the shell
of a task agent, the operating system holds the boundary.

A project has two settings for this, in *Project settings › Access and environments*:
*Isolate the shell of agents* (on by default) and *Allowed hosts*.

### What an isolated agent can reach

With isolation on, the shell of a task agent runs in a sandbox.

| | Allowed | Closed |
|---|---|---|
| **Writing** | The working copy of the task, the task's scratch folder, and in the git store only what the task's own commits need: the objects, the task's own entry and its own branch. | The base branch and the branches of other tasks, `packed-refs`, the store's `HEAD`, `config` and `hooks`, and the `.git` file of the working copy. For a read-only agent or step: the working copy too. |
| **Reading** | The working copy, the git store, and the toolchain places in your home folder (package caches, `.bun`, `.npm`, `.cargo`, `.rustup`, `go`, `.gitconfig` and the like). | The rest of your home folder, including `.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc` and `.config/gh`. DuckDock's data folder, except what the run needs. |
| **Network** | The hosts on the project's list, the ports of this machine the list opens, and the ports of the run's own processes. | Everything else, until a person allows it, and always the ports of DuckDock itself. A web search is asked for the same way: the agent waits for the person's yes for this search, this task or the project. Unix sockets of this machine, such as Docker's or ssh-agent's, unless you list them. |

- Leaving the sandbox at the agent's request is turned off.
- **If the sandbox can't start, the run ends with an error.** It never goes on without one.
- Some runtimes never let their agent write into certain folders in their sandbox. Claude Code, for one, keeps
  its own settings folder (`~/.claude`) closed. DuckDock does not start a sandboxed run in such a folder: it says
  which runtime refuses and asks you to choose a folder outside it, or another runtime.

#### The home folder is closed

An agent sees its own working copy, not your machine. Everything in your home folder is hidden from an
isolated agent except the places its tools need: package caches and toolchains, your git settings, and the
files of the agent program itself. Keys (`.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc`, `.bunfig.toml`, Yarn 1's `.yarnrc`,
`.config/gh`, the cargo token `.cargo/credentials.toml`) are always hidden, and so are the npm, pnpm and yarn credentials inside the tool
folders: the global `npmrc` of each Node that nvm, fnm, Volta, asdf, mise or Homebrew installed, and `.npmrc`,
`npmrc`, `.yarnrc.yml`, `.yarnrc`, `.bunfig.toml` and `auth.json` at the top of every tool folder.

#### The temporary folder is closed too

Every run gets a temporary folder of its own, readable only by your user, and `TMPDIR` points there. The
shared temporary folder of your user, where other tasks, checks and programs keep their files, is hidden from
an isolated agent like the home folder is. One task cannot read what another task left there.

#### Package caches of the project

The package caches in your home folder stay read-only for an isolated run, so a task cannot change what your
own installs use. Each project gets caches of its own in the data folder (`tool-caches`), which its runs, its
checks and its preparation command may write, and the cache variables of the common package managers point
there: `BUN_INSTALL_CACHE_DIR`, `npm_config_cache`, `YARN_CACHE_FOLDER`, `npm_config_store_dir` (pnpm),
`PIP_CACHE_DIR`, `UV_CACHE_DIR`, `POETRY_CACHE_DIR`, `GOCACHE`, `GOMODCACHE` and `DENO_DIR`. A first install
in a project downloads its packages once; later tasks of the project use them. Cargo keeps its registry inside
`CARGO_HOME` together with its settings, so it is not moved: a Rust project that fetches crates needs the
sandbox off or the crates fetched beforehand.

When a command in the sandbox fails and its output shows a refused write, DuckDock says the sandbox refused it
rather than asking you to fix the command.

#### Allowed hosts

A host rule is a name such as `registry.npmjs.org`, or a wildcard such as `*.github.com` that matches every
name under it. A port in the address is ignored for these. One per line in *Allowed hosts*.

This machine is opened port by port too: `localhost:5432` opens one port, `localhost:*` opens every port. The
same rule covers `127.0.0.1` and `::1`, and a name that leads back to this machine is checked as this machine.
An isolated project with an empty list reaches no local port at all, except the ports of processes its own run
started. The ports of DuckDock itself stay closed whatever the list says: an agent works with DuckDock only
through its own tools.

With the Claude Code runtime, the sandbox cannot tell local ports apart: opening one would open every port of
this machine, DuckDock's own among them. So a Claude Code agent reaches no port of this machine, whatever the
list says. When agents must reach a local service, such as a database on `localhost:5432`, run them on
DuckDock's own runtime or on Codex, which open this machine port by port.

The list holds for DuckDock's own commands on the task's code as well (see
Processes and checks), and nobody is asked about them. A prepare command that runs
`npm install` needs `registry.npmjs.org` on the list; `pip install` needs `pypi.org` and
`files.pythonhosted.org`. Without them the prepare command fails and the task stops with its output.

#### Unix sockets

A unix socket is a door to a program of this machine, often a wide one: Docker's socket starts containers that
see your whole disk, ssh-agent signs with your keys, gpg-agent decrypts with them. An isolated run connects to
no unix socket of this machine.

To give one to agents, list its path in the setting `sandbox_sockets`, one absolute path per line, for example
`/var/run/docker.sock`. A listed socket is open to every sandboxed run on this machine, so list only what every
task may use. On macOS only the listed sockets open. On Linux the sandbox cannot tell sockets apart by their
path, so any line in the setting opens every socket the run can see.

#### Task branches

A task works on the branch `duckdock/<task id>/<words of the title>`. Each task's branch sits in a folder of
its own in the git store, so the sandbox opens just that folder: the agent can commit on its branch and cannot
move the base branch or the branch of another task.

#### When an agent needs a host that isn't listed

The agent doesn't have to guess. When it reaches for a host the project doesn't list (with `git clone`,
`curl` or a package manager), DuckDock asks the project's permission rules about it. Under the
**Auto** and **Ask** presets the call is refused, the agent's turn ends, and the task waits for you with the host under
*Reach an address*. You answer:

- *For this task*: the host opens for this task only.
- *For the project* or *Always for me*: a rule that opens it for every agent of the
  project, or for your own work in every project.
- *Refuse*: the host stays closed for this task. A note you add goes to the agent.

When you've answered every host it asked for, the agent continues in the same session with the answer. It is
told not to look for the same content another way. Under **Full access** the shell reaches any address. Web pages (DuckDock's page tool and the browser) and web searches are
not the shell: under **Auto**, **Read only** and **Full access** they run without asking and are listed under
**Ran without asking** (see Permissions). The answer is the command `ask.answer`.

An agent whose *Internet* is off, or a step limited to this machine, is never asked about: it
reaches only this machine.

#### When actions are refused again and again

An agent whose actions keep being refused tends to try other ways, turn after turn. DuckDock stops the run
after 3 refusals in a row or 20 in all. The task waits for you with the last refused actions under
*Whether the agent goes on*, and three choices:

- *Continue*: the agent goes on in its session and the count starts again.
- *Return with a note*: the work goes back to the agent with your note.
- *Stop*: the task stays stopped with its working copy.

The answer is the command `ask.answer` as well.

### The sandbox on each system

Each runtime has its own sandbox. The rules above are the same for all of them.

| Runtime | macOS | Linux |
|---|---|---|
| DuckDock | `sandbox-exec` with a profile built for the run. | bubblewrap (`bwrap`). |
| Claude Code | Claude Code's own sandbox, set to fail when it isn't available. | The same. |
| Codex | DuckDock's sandbox around the whole Codex program, as for the DuckDock runtime; Codex's own sandbox is turned off inside it. | The same. |

#### macOS

`sandbox-exec` comes with macOS. Nothing to install.

#### Linux

The DuckDock runtime uses [bubblewrap](https://github.com/containers/bubblewrap). Install it from your
distribution (`sudo apt install bubblewrap`, `sudo dnf install bubblewrap`). It needs unprivileged user
namespaces; some distributions turn them off. DuckDock runs `bwrap` once to see whether it works.

Inside the sandbox the whole disk is read-only, hidden places are covered with empty ones, and the places the
run writes are bound writable. The command gets its own user, process, IPC and network namespaces. It has no
network of its own: DuckDock carries its proxy in, so each host is still asked about. Unlike on macOS, other
services on the machine's loopback are not reachable from the shell.

When neither `sandbox-exec` nor a working `bwrap` is there, a step that needs the sandbox is refused with
what to do: install bubblewrap with user namespaces allowed, turn the project's isolation off, or give the
agent the Claude Code runtime. The same holds for Codex, which runs inside the same sandbox.

#### Codex

In an isolated project, DuckDock starts the Codex program itself inside its sandbox, with the project's hosts,
and turns Codex's web search off. Codex's own folder stays open to it, but the settings, rules, skills and plugins
in it are closed to writes. Every tool call of Codex passes DuckDock's guard as well. In a project with
isolation off, Codex runs in its own `workspace-write` sandbox; a step that may only read is isolated anyway (see
Read-only agents).

### Running in a Docker container

For a firmer wall than the system sandbox, or a clean environment with tools of its own, a task's agents can
run in a Docker container. Add one in *Settings › General*, under *Execution places*,
with *Add a place*: a name, an image, the network (*Through DuckDock only* or
*Open*), CPUs and memory. *Check* shows what the image holds. The image needs what the
agents use: `claude` (Claude Code 2.1.327 or newer) for Claude Code, `codex` for Codex, `git` and `curl`.

Choose the place for a whole project (*Where agents work* in
*Project settings › Access and environments*), for one agent (*Where it works* on its
page), or for one step of a pipeline (*Place* in the step's settings). The most particular choice
wins, and a task that has started keeps its place. Its card on the board says where it works.

- **One container per task.** It is removed when the task's run is over, and at start DuckDock removes the
  containers of tasks that are over.
- **The same files.** The task's working copy is mounted at the same path, so diffs, commits, checks and merges
  work as on this machine. A run that only reads gets it read-only.
- **No way out but DuckDock.** The container has no network of its own, no capabilities and no new privileges.
  It reaches the model, DuckDock's tools and the project's allowed hosts only through DuckDock, and the model
  key never enters it. A connection signed in by subscription cannot work this way.

The lead agent and `duckdock here` always run on this machine. On this machine, the switch
*Agents on this machine reach the model through DuckDock* (`model_proxy_local`) keeps the model
key out of the agent's process as well.

### Rules that always apply

Apart from the sandbox, some tool calls are refused whatever the isolation setting is.

| Rule | What is refused |
|---|---|
| Read-only | Any write tool, `apply_patch` included. |
| Outside the working copy | A write to a path outside the task's working copy. |
| Protected paths | A write to `.env` files, to anything under `.git/`, to `id_rsa` and `id_ed25519` keys and to `.pem` files. |
| Shell commands | `git push` and `git worktree` however the command spells them (options before the subcommand, `git-push`, aliases), `sudo`, a recursive `rm` of `/`, `~`, `$HOME` or a system folder, and code that is downloaded or decoded and then run by a shell. Commands are read the way the shell reads them, so quoting or escaping a name does not get around a rule. |
| Repeats | The same tool with the same arguments, again and again with no file changed between: a note to the agent on the third time, refused from the twentieth. |

### Read-only agents

Reviewer and Researcher only read. A task of their own works in the project folder as it is, with no working
copy and no branch; in the sandbox that folder is read-only. A `review` step, a
step with the limit `files: read`, and any step of an agent marked *Read only* rest on two bans:
the write tools are refused, and writing from the shell is closed by the sandbox.

Any run that may only read, and a step with the limit *no network*, runs isolated even where the project's
isolation is off: otherwise nothing would enforce it. A run that may only read cannot start processes either.

#### On a machine without a system sandbox

Windows has neither `sandbox-exec` nor bubblewrap, and the Docker place doesn't take a Claude subscription
sign-in, so there is no sandbox to put a step in. Agents there work by the rules of their mode, with no
question first. *Agent isolation* in *Project settings › Access and environments* reads
*Not available on this system*.

DuckDock checks each call itself:

- **A step that only reads** gets no tool that changes a file. Its shell runs on its own only read-only
  commands inside the project: `ls`, `cat`, `rg`, `grep`, `find` without `-delete` or `-exec`, `sed -n 1,40p`, `git log`,
  `git diff`, `git show` and the like, joined by pipes, `&&`, `||` or `;`, without substitutions, redirections
  into files (`2>/dev/null` is fine) or flags that write files or start programs. Any other command, a command it can't read, and a path outside the project
  are asked first, the way a host is.
- **A step that changes files** works in its own working copy, as everywhere. Nothing confines its shell to
  that copy, so the project's permission preset decides each command, as it does in a project with isolation
  off.
- **The network.** The browser, web fetches and searches follow the preset as everywhere. Nothing confines the
  shell's own connections.
- **Nobody to ask.** In a scheduled or autonomous task, a question (a command, an address) is refused with the
  reason in its feed instead of asked.
- **Codex** can't have each of its commands checked by DuckDock, so such a step is refused on it. Use the
  DuckDock runtime or Claude Code.
- A step limited to this machine still needs a system sandbox.

macOS and Linux keep the full sandbox. Running the shell inside WSL2 or Windows Sandbox would give Windows a
real sandbox later.

### The DuckDock runtime's tools

The DuckDock runtime brings its own coding tools. They keep Claude Code's names and arguments, so the same
rules read them.

- **Files.** `Read`, `Write`, `Edit`, `MultiEdit`, `Glob` and `Grep` stay inside the working copy. A file is
  changed only after it was read, and only while it is unchanged since. `Edit` finds the text exactly first,
  then forgives typographic quotes, trailing spaces and a different indentation; a miss answers with the
  closest lines of the file. GPT models (from GPT-5 on) get `apply_patch` instead of `Write`, `Edit` and
  `MultiEdit`: every file of a patch changes, or none does.
- **Search.** `Glob` and `Grep` run ripgrep in a separate process, so a search over a large repository
  doesn't hold up the interface or other runs. DuckDock uses the `rg` on your `PATH`, otherwise the ripgrep
  inside the Claude Code program it ships with.
- **Shell.** `Bash` runs in the sandbox. A long command can go on in the background as a session the agent
  reads, writes to and stops (`BashSession`): at most sixteen at once, each keeping the last mebibyte of its
  output, all stopped when the run ends. There is no terminal, so a program that needs one won't work.
- **Long results.** A tool result longer than the model's window allows keeps its beginning and end; the
  whole text goes to a file in the run's scratch folder that the agent can read in parts.
- **Web pages.** `WebFetch` is checked against the project's hosts, reads at most five mebibytes and turns
  HTML into Markdown.
- **Tool servers (MCP).** Providers accept only short plain names for tools. A tool server's tool gets a
  cleaned name (cut with a hash when it is too long or taken), and its schema is passed whole.

#### Secrets stay out of the shell

On the DuckDock runtime the shell and the tool servers of a run don't inherit the server's secrets. Every
environment variable whose name holds `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, and
every `AWS_*`, is left out. What a step passes on purpose, and a tool server's own secrets, are added after
that. Your code host access never goes through the agent: DuckDock pushes with it itself.

### Every run gets its own data folder

The dispatcher gives every run a sandbox `DUCKDOCK_HOME`, so an agent that starts a DuckDock of its own
doesn't touch yours.

### Processes and checks

A process an agent asks DuckDock to start (`start_process`) is a shell command like any other: a read-only step
cannot start one, the rules above apply to its command line, it runs in the same sandbox with the same
environment, and what it prints is shown with secrets hidden.

DuckDock's own work on the task's code runs in the sandbox too when isolation is on, since it runs what the
agent wrote: the project check, a command step, the prepare command and the language servers that read the code.
The check reaches only the hosts on the list, like the agent. When DuckDock commits in a task's working copy,
the repository's hooks do not run.

### What is outside the sandbox

- the lead agent in the chat (it has no file writes and no shell);
- tool servers (MCP);
- hooks from a repository's `.claude/settings.json`, when a person turned on
  *Trust the settings of the repository* for the project. Only a person can turn it on; an agent
  or the lead agent can't.

Turning isolation off for a project is a person's explicit decision. With it off, the rules in the table above
still apply, but the shell isn't confined by the operating system.

**Plugins are not sandboxed.**
A plugin's code runs inside the server process with everything the server can
reach. Turning a plugin on is trusting its author.

The project's position on what counts as a vulnerability is on the Security page.
