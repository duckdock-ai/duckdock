---
title: Sandbox and isolation
description: Where a task agent may write, what it may read and which addresses it may reach.
---

# Sandbox and isolation

A list of banned commands is not a guard: any command that is not on the list gets around it. So for the shell
of a task agent, the operating system holds the boundary.

A project has two settings for this: `isolation` (`on` by default) and a list of allowed `hosts`.

## What an isolated agent can reach

With isolation on, the shell of a task agent runs in the sandbox of its runtime.

| | Allowed | Closed |
|---|---|---|
| **Writing** | The working copy of the task, the temporary folder of the task, and in the git store only what the task's own commits need: the objects, the task's own entry and its own branch. | The base branch and the branches of other tasks, `packed-refs`, the store's `HEAD`, `config` and `hooks`, and the `.git` file of the working copy. For a read-only step: the working copy too. |
| **Reading** | The working copy and the git store. | DuckDock's data folder, and the places with keys in your home folder: `.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc`, `.config/gh`. |
| **Network** | The hosts on the project's list, the ports of this machine the list opens, and the ports of the run's own processes. | Everything else, and always the ports of DuckDock itself. |

- Leaving the sandbox at the agent's request is turned off.
- The runtime asks DuckDock about every network address that is not on the list. A refusal is recorded as a
  task event.
- **If the sandbox cannot be started, the agent run ends with an error and does not go without it.**
- Some runtimes never let their agent write into certain folders in their sandbox. Claude Code, for one, keeps
  its own settings folder (`~/.claude`) closed. DuckDock does not start a sandboxed run in such a folder: it says
  which runtime refuses and asks you to choose a folder outside it, or another runtime.

### The list of hosts

A host rule is a name such as `registry.npmjs.org`, or a wildcard such as `*.github.com` that matches the
names under it. A port in the address is ignored for these.

This machine is opened port by port: `localhost:5432` opens one port, `localhost:*` opens every port. The same
rule covers `127.0.0.1` and `::1`, and a name that leads back to this machine is checked as this machine. The
ports of DuckDock itself stay closed whatever the list says: an agent works with DuckDock only through its own
tools.

With the Claude Code runtime, the sandbox cannot tell local ports apart, so a run gets local networking only
when the list opens a local port, and then it reaches every local port. DuckDock's API still answers only to a
caller with the key of the machine, which an agent cannot read.

### Task branches

A task works on the branch `duckdock/<task id>/<words of the title>`. Each task's branch sits in a folder of
its own in the git store, so the sandbox opens just that folder: the agent can commit on its branch and cannot
move the base branch or the branch of another task.

## Rules that always apply

Apart from where a command runs, some tool calls are refused whatever the isolation setting is.

| Rule | What is refused |
|---|---|
| Read-only step | Any write tool. |
| Outside the working copy | A write to a path outside the task's working copy. |
| Protected paths | A write to `.env` files, to anything under `.git/`, to `id_rsa` and `id_ed25519` keys and to `.pem` files. |
| Shell commands | `git push`, `sudo`, `git worktree`, a recursive `rm` of `/`, `~`, `$HOME` or a system folder, and code that is downloaded or decoded and then run by a shell. Commands are read the way the shell reads them, so quoting or escaping a name does not get around a rule. |

## Read-only steps

A [`review`](./step-types.md#review) step, a step with the limit `files: read`, and any step of an agent
marked `read_only` rest on two bans: the write tool is rejected by a rule, and writing from the shell is closed
by isolation, where the working copy is not writable.

The step limits *no network* and *read only* run the step isolated even where the isolation of the project is
off: otherwise there would be nothing to enforce them with.

## Every run gets its own data folder

The dispatcher gives every run a sandbox `DUCKDOCK_HOME`, so an agent that starts a DuckDock of its own does not
touch yours.

## Processes and checks

A process an agent asks DuckDock to start (`start_process`) is a shell command like any other: a read-only step
cannot start one, the rules above apply to its command line, it runs in the same sandbox with the same
environment, and what it prints is shown with secrets hidden.

DuckDock's own work on the task's code runs in the sandbox too when isolation is on, since it runs what the
agent wrote: the project check, a command step, the prepare command and the language servers that read the code.
The check reaches only the hosts on the list, like the agent. When DuckDock commits in a task's working copy,
the repository's hooks do not run.

## What is outside isolation

Two things run outside the sandbox today:

- the lead agent in the chat (it has no file writes and no shell);
- tool servers (MCP).

Turning isolation off for a project is a person's explicit decision. With it off, the rules in the table above
still apply, but the shell is not confined by the operating system.

:::warning Plugins are not sandboxed
A [plugin](../guides/write-a-plugin.md)'s code runs inside the server process with everything the server can
reach. Turning a plugin on is trusting its author.
:::

The project's position on what counts as a vulnerability is on the [Security](../project/security.md) page.
