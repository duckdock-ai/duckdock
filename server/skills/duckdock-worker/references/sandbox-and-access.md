# The sandbox: what is closed, TMPDIR, hosts, and how to ask for access

## Sandbox and access

The agent works in the working copy of its task. With isolation on, its shell runs in the
sandbox: the home folder and the shared temporary folder
are closed, `TMPDIR` points to a temporary folder of its own run, and only the project's allowed hosts are
open.

- A host that is not listed is asked for when the agent reaches it; the agent does not look for the same
  content another way.
- A key, a tool or a folder it lacks is asked for with `block_task`, kind access, saying what is missing and
  why. The task waits for a person.
- A server is started with `start_process`, not in its own shell: what it starts itself is not seen and not
  cleaned up.
- A refused action is not tried again by another path. DuckDock stops a run whose actions keep being refused.


## What an isolated agent can reach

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

### The home folder is closed

An agent sees its own working copy, not your machine. Everything in your home folder is hidden from an
isolated agent except the places its tools need: package caches and toolchains, your git settings, and the
files of the agent program itself. Keys (`.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc`, `.bunfig.toml`, Yarn 1's `.yarnrc`,
`.config/gh`, the cargo token `.cargo/credentials.toml`) are always hidden, and so are the npm, pnpm and yarn credentials inside the tool
folders: the global `npmrc` of each Node that nvm, fnm, Volta, asdf, mise or Homebrew installed, and `.npmrc`,
`npmrc`, `.yarnrc.yml`, `.yarnrc`, `.bunfig.toml` and `auth.json` at the top of every tool folder.

### The temporary folder is closed too

Every run gets a temporary folder of its own, readable only by your user, and `TMPDIR` points there. The
shared temporary folder of your user, where other tasks, checks and programs keep their files, is hidden from
an isolated agent like the home folder is. One task cannot read what another task left there.

### Package caches of the project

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

### Allowed hosts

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

### Unix sockets

A unix socket is a door to a program of this machine, often a wide one: Docker's socket starts containers that
see your whole disk, ssh-agent signs with your keys, gpg-agent decrypts with them. An isolated run connects to
no unix socket of this machine.

To give one to agents, list its path in the setting `sandbox_sockets`, one absolute path per line, for example
`/var/run/docker.sock`. A listed socket is open to every sandboxed run on this machine, so list only what every
task may use. On macOS only the listed sockets open. On Linux the sandbox cannot tell sockets apart by their
path, so any line in the setting opens every socket the run can see.

### Task branches

A task works on the branch `duckdock/<task id>/<words of the title>`. Each task's branch sits in a folder of
its own in the git store, so the sandbox opens just that folder: the agent can commit on its branch and cannot
move the base branch or the branch of another task.

### When an agent needs a host that isn't listed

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

### When actions are refused again and again

An agent whose actions keep being refused tends to try other ways, turn after turn. DuckDock stops the run
after 3 refusals in a row or 20 in all. The task waits for you with the last refused actions under
*Whether the agent goes on*, and three choices:

- *Continue*: the agent goes on in its session and the count starts again.
- *Return with a note*: the work goes back to the agent with your note.
- *Stop*: the task stays stopped with its working copy.

The answer is the command `ask.answer` as well.


## Read-only agents

Reviewer and Researcher only read. A task of their own works in the project folder as it is, with no working
copy and no branch; in the sandbox that folder is read-only. A `review` step, a
step with the limit `files: read`, and any step of an agent marked *Read only* rest on two bans:
the write tools are refused, and writing from the shell is closed by the sandbox.

Any run that may only read, and a step with the limit *no network*, runs isolated even where the project's
isolation is off: otherwise nothing would enforce it. A run that may only read cannot start processes either.

### On a machine without a system sandbox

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


## Processes and checks

A process an agent asks DuckDock to start (`start_process`) is a shell command like any other: a read-only step
cannot start one, the rules above apply to its command line, it runs in the same sandbox with the same
environment, and what it prints is shown with secrets hidden.

DuckDock's own work on the task's code runs in the sandbox too when isolation is on, since it runs what the
agent wrote: the project check, a command step, the prepare command and the language servers that read the code.
The check reaches only the hosts on the list, like the agent. When DuckDock commits in a task's working copy,
the repository's hooks do not run.

