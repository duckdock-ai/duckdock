---
title: Sandbox and isolation
description: Where a task agent may write and read, which hosts it may reach, how the sandbox works on macOS and Linux, and what stays outside it.
---

# Sandbox and isolation

A list of banned commands is not a guard: any command that isn't on the list gets around it. So for the shell
of a task agent, the operating system holds the boundary.

A project has two settings for this, in <Label>Project settings › Access and environments</Label>:
<Label>Isolate the shell of agents</Label> (on by default) and <Label>Allowed hosts</Label>.

## What an isolated agent can reach

With isolation on, the shell of a task agent runs in a sandbox.

| | Allowed | Closed |
|---|---|---|
| **Writing** | The working copy of the task, the git store of the repository, the task's scratch folder. | `hooks` and `config` inside the git store. For a read-only agent or step: the working copy too. |
| **Reading** | The working copy, the git store, and the toolchain places in your home folder (package caches, `.bun`, `.npm`, `.cargo`, `.rustup`, `go`, `.gitconfig` and the like). | The rest of your home folder, including `.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc` and `.config/gh`. DuckDock's data folder, except what the run needs. |
| **Network** | This machine (`localhost`, `127.0.0.1`, `::1`) and the hosts the project allows. | Everything else, until a person allows it. Web search is closed. |

- Leaving the sandbox at the agent's request is turned off.
- **If the sandbox can't start, the run ends with an error.** It never goes on without one.

### The home folder is closed

An agent sees its own working copy, not your machine. Everything in your home folder is hidden from an
isolated agent except the places its tools need: package caches and toolchains, your git settings, and the
files of the agent program itself. Keys (`.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc`, `.config/gh`) are
always hidden.

### Allowed hosts

A host rule is a name such as `registry.npmjs.org`, or a wildcard such as `*.github.com` that matches every
name under it. A port in the address is ignored. One per line in <Label>Allowed hosts</Label>.

### When an agent needs a host that isn't listed

The agent doesn't have to guess. When it reaches for a host the project doesn't list (with `git clone`,
`curl` or a web page), DuckDock refuses the call, ends the agent's turn and asks you. The task waits in
<Label>Needs you</Label> with the host and three answers:

- <Label>Allow for this task</Label>: the host opens for this task only.
- <Label>Allow for the project</Label>: the host is added to the project's <Label>Allowed hosts</Label>.
- <Label>Refuse</Label>: the host stays closed for this task.

When you've answered every host it asked for, the agent continues in the same session with the answer. It is
told not to look for the same content another way. The command behind the answer is `task.access`.

An agent whose <Label>Internet</Label> is off, or a step limited to this machine, is never asked about: it
reaches only this machine.

### When actions are refused again and again

An agent whose actions keep being refused tends to try other ways, turn after turn. DuckDock stops the run
after 3 refusals in a row or 20 in all. The task waits for you with the last refused actions and three
choices:

- <Label>Continue</Label>: the agent goes on in its session and the count starts again.
- <Label>Return with a note</Label>: the work goes back to the agent with your note.
- <Label>Stop</Label>: the task stays stopped with its working copy.

The command behind the choice is `task.denied`.

## The sandbox on each system

Each runtime has its own sandbox. The rules above are the same for all of them.

| Runtime | macOS | Linux |
|---|---|---|
| DuckDock | `sandbox-exec` with a profile built for the run. | bubblewrap (`bwrap`). |
| Claude Code | Claude Code's own sandbox, set to fail when it isn't available. | The same. |
| Codex | Codex's own `workspace-write` sandbox. | The same. |

### macOS

`sandbox-exec` comes with macOS. Nothing to install.

### Linux

The DuckDock runtime uses [bubblewrap](https://github.com/containers/bubblewrap). Install it from your
distribution (`sudo apt install bubblewrap`, `sudo dnf install bubblewrap`). It needs unprivileged user
namespaces; some distributions turn them off. DuckDock runs `bwrap` once to see whether it works.

Inside the sandbox the whole disk is read-only, hidden places are covered with empty ones, and the places the
run writes are bound writable. The command gets its own user, process, IPC and network namespaces. It has no
network of its own: DuckDock carries its proxy in, so each host is still asked about. Unlike on macOS, other
services on the machine's loopback are not reachable from the shell.

When neither `sandbox-exec` nor a working `bwrap` is there, a step that needs the sandbox is refused with
what to do: install bubblewrap with user namespaces allowed, turn the project's isolation off, or give the
agent the Claude Code runtime.

### Codex reads more

Codex's `workspace-write` sandbox keeps writes inside the working copy, but it doesn't close the home folder:
DuckDock's reading rules don't reach it. Use the DuckDock or Claude Code runtime for a project where that
matters.

## Rules that always apply

Apart from the sandbox, some tool calls are refused whatever the isolation setting is.

| Rule | What is refused |
|---|---|
| Read-only | Any write tool, `apply_patch` included. |
| Outside the working copy | A write to a path outside the task's working copy. |
| Protected paths | A write to `.env` files, to anything under `.git/`, to `id_rsa` and `id_ed25519` keys and to `.pem` files. |
| Shell commands | `git push` and `git worktree` however the command spells them (options before the subcommand, `git-push`, aliases), `sudo`, a recursive `rm` of `/`, `~` or `$HOME`, and a download piped into a shell. |
| Repeats | The same tool with the same arguments, again and again with no file changed between: a note to the agent on the third time, refused from the twentieth. |

## Read-only agents

Reviewer and Researcher only read. A task of their own works in the project folder as it is, with no working
copy and no branch; in the sandbox that folder is read-only. A [`review`](./step-types.md#review) step, a
step with the limit `files: read`, and any step of an agent marked <Label>Read only</Label> rest on two bans:
the write tools are refused, and writing from the shell is closed by the sandbox.

The step limits *no network* and *read only* run the step isolated even where the project's isolation is off:
otherwise nothing would enforce them.

## The DuckDock runtime's tools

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

### Secrets stay out of the shell

On the DuckDock runtime the shell and the tool servers of a run don't inherit the server's secrets. Every
environment variable whose name holds `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, and
every `AWS_*`, is left out. What a step passes on purpose, and a tool server's own secrets, are added after
that. Your code host access never goes through the agent: DuckDock pushes with it itself.

## Every run gets its own data folder

The dispatcher gives every run a sandbox `DUCKDOCK_HOME`, so an agent that starts a DuckDock of its own
doesn't touch yours.

## What is outside the sandbox

- the processes an agent asks DuckDock to start;
- the lead agent in the chat (it has no file writes and no shell);
- tool servers (MCP);
- hooks from a repository's `.claude/settings.json`, when a person turned on
  <Label>Trust the settings of the repository</Label> for the project. Only a person can turn it on; an agent
  or the lead agent can't.

Turning isolation off for a project is a person's explicit decision. With it off, the rules in the table above
still apply, but the shell isn't confined by the operating system.

:::warning Plugins are not sandboxed
A [plugin](../guides/write-a-plugin.md)'s code runs inside the server process with everything the server can
reach. Turning a plugin on is trusting its author.
:::

The project's position on what counts as a vulnerability is on the [Security](../project/security.md) page.
