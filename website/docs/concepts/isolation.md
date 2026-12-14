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
| **Writing** | The working copy of the task, the git store of the repository, the temporary folder of the task. | `hooks` and `config` inside the git store. For a read-only step: the working copy too. |
| **Reading** | The working copy and the git store. | DuckDock's data folder, and the places with keys in your home folder: `.ssh`, `.aws`, `.gnupg`, `.netrc`, `.npmrc`, `.config/gh`. |
| **Network** | This machine (`localhost`, `127.0.0.1`, `::1`), and the hosts on the project's list. | Everything else. |

- Leaving the sandbox at the agent's request is turned off.
- The runtime asks DuckDock about every network address that is not on the list. A refusal is recorded as a
  task event.
- **If the sandbox cannot be started, the agent run ends with an error and does not go without it.**
- Some runtimes never let their agent write into certain folders in their sandbox. Claude Code, for one, keeps
  its own settings folder (`~/.claude`) closed. DuckDock does not start a sandboxed run in such a folder: it says
  which runtime refuses and asks you to choose a folder outside it, or another runtime.

### The list of hosts

A host rule is a name such as `registry.npmjs.org`, or a wildcard such as `*.github.com` that matches the
names under it. A port in the address is ignored.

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

## What is outside isolation

Three things run outside the sandbox today:

- the processes an agent asks DuckDock to start;
- the lead agent in the chat (it has no file writes and no shell);
- tool servers (MCP).

Turning isolation off for a project is a person's explicit decision. With it off, the rules in the table above
still apply, but the shell is not confined by the operating system.

:::warning Plugins are not sandboxed
A [plugin](../guides/write-a-plugin.md)'s code runs inside the server process with everything the server can
reach. Turning a plugin on is trusting its author.
:::

The project's position on what counts as a vulnerability is on the [Security](../project/security.md) page.
