---
title: Security
description: How to report a vulnerability in DuckDock, what DuckDock trusts, and what counts as a vulnerability.
---

# Security

This page follows [`SECURITY.md`](https://github.com/duckdock-ai/duckdock/blob/main/SECURITY.md) in the
repository, which is the source of truth.

## Supported versions

Only the newest stable version gets security fixes. A fix ships as a new patch version of it; canary
builds and older versions are not patched. Update before you report, and say which version you ran.

## Report a vulnerability

Report privately, through **Report a vulnerability** on the Security tab of the repository. Do not open a
public issue.

Say:

- what an attacker can do, and from which position: a stranger on the network, a signed-in member, an
  agent working on a task, text an agent reads;
- the version and how DuckDock runs (desktop app, command line, from source), and the project settings
  that matter, such as isolation;
- the steps to show it, the smallest that work;
- what you think the fix is, if you have an idea.

You will get an answer within seven days.

## Disclosure

We agree on the fix and its date with you. A vulnerability is made public with its advisory when the
fixed version is out, and at the latest 90 days after the report, fixed or not, unless we both agree on
a later date. Please keep it private until then.

## Credit

The advisory and the release notes of the fixed version name the reporter, unless you ask not to be
named. There is no bug bounty: DuckDock pays nothing for reports.

## What DuckDock trusts

DuckDock runs coding agents, and agents run code. Read this before you decide what is a vulnerability.

- **The machine DuckDock runs on is trusted, and so is its operator.** Whoever reads the local key file is the
  operator.
- **A member who may change things can start agents, and agents run commands on that machine.** Invite only
  people you would give a shell to.
- **Text an agent reads is not trusted:** a repository, a web page, an issue. An instruction inside it that
  makes DuckDock itself do what the operator did not ask (merge, push, reveal a secret, reach another project)
  is a vulnerability.

What narrows an agent on the machine (the sandbox of its shell, protected paths, read-only steps) is described
in [Sandbox and isolation](../concepts/isolation.md).

## What counts

- Reaching DuckDock or its data without signing in, or acting above your role.
- One project's agent, member or flow reaching another project's code, secrets or tasks.
- A secret shown in an event, a log, a notice or an export.
- A way around the protected paths or the rule that only a person merges.
- A request from another site that changes data in a signed-in person's DuckDock, or reads it.
- A task agent acting as the operator: reaching DuckDock's own API, or reading the key of the machine.

## What does not

- A member with the right to change things running code through an agent.
- An interface opened to a network with `DUCKDOCK_HOST` without invites turned on: the command line warns about
  it, and `duckdock doctor` reports it.
- Findings that need the operator's own account or shell.

## Keeping DuckDock closed

- The server listens on this machine only. The interface listens on `127.0.0.1` unless you set `DUCKDOCK_HOST`.
- With DuckDock open to people, an invite is a one-time link valid for seven days, and only its hash is
  stored. A person who signed in by an invite waits until somebody who manages DuckDock lets them in.
- The key of this machine is the file `local.key` in the data folder. `duckdock doctor` warns when other users
  of the machine can read it, and `duckdock doctor --fix` closes it.
- Every request to the server carries the key of this machine, a browser credential, an API token or a session;
  coming from this machine is not enough, since task agents run on it too. `duckdock dashboard`, the
  <Label>Open DuckDock</Label> button and the desktop app sign a browser in with a one-time link. The browser
  then gets a credential of its own, kept on the server only as a hash and ended by signing out; it never holds
  the key of this machine. <Label>Settings › People</Label> lists the signed-in browsers.
- The data folder is readable only by the user who runs DuckDock, and so are the database, its backups and
  the other files in it.
- Only loopback addresses, `localhost` and the names in `DUCKDOCK_HOST` and `DUCKDOCK_ALLOWED_HOSTS` count as
  this machine.
- Files DuckDock keeps and serves back (attachments, uploads, pictures, screenshots) are served sandboxed, with no
  scripts; a page or a drawing among them is downloaded, not opened. No other site can show DuckDock in a frame.
- DuckDock passes Claude Code its settings and sandbox over standard input, not on the command line where other
  users of the machine could read them. This needs Claude Code 2.1.327 or newer.
- The server answers only requests sent to its own addresses, refuses a change a browser sends from another
  page, and accepts a change only as JSON or with its own header.
- A plugin's code runs inside the server with everything the server can reach. Turn on only plugins whose
  author you trust.
- A repository's own `.claude/settings.json` (hooks, permissions, environment variables) is not loaded
  unless a person turns on <Label>Trust the settings of the repository</Label> for that project. Its hooks
  run outside the sandbox of the task. The lead agent and task agents cannot turn it on
  ([Settings](../using/settings.md#repository-settings)).
- On DuckDock's own runtime, the shell and the tool servers of a run do not inherit the server's secrets:
  every variable whose name holds `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, and every
  `AWS_*`, is left out. What a step passes on purpose and a tool server's own keys are added after that.

## Known limits

- **Claude Code shares one temporary folder between runs.** Claude Code's own Bash sandbox keeps its
  temporary files in `/tmp/claude-<uid>`, one folder for every Claude Code run of the same user. This is a
  limit of Claude Code's sandbox, and DuckDock cannot change it. So one Claude Code run can see what another
  left there. DuckDock's own runtime and Codex give each run its own temporary folder.
- **Claude Code runs get no local ports.** Claude Code's sandbox cannot open one port of this machine
  without opening all of them, DuckDock's own included. So a Claude Code run reaches no local port,
  whatever <Label>Allowed hosts</Label> says. A project whose agents need a local service, such as a
  database on `localhost:5432`, should run them on DuckDock's own runtime or on Codex. Both open this
  machine port by port. See [Allowed hosts](../concepts/isolation.md#allowed-hosts).
- **On macOS, make temporary files with `mktemp -p "$TMPDIR"` inside the sandbox.** macOS `mktemp` with no
  template, and with `-t`, ignores `$TMPDIR` and writes to the user's shared temporary folder. A run cannot
  write there, so that other runs' files stay closed to it; Claude Code's sandbox behaves the same way.
  `mktemp -p "$TMPDIR"`, `mktemp -d -p "$TMPDIR"` and `mktemp "$TMPDIR/name.XXXXXX"` make the file in the
  run's own temporary folder. Agents in a sandbox are told this in their first message.
- **Registry tokens are closed where DuckDock knows to look.** The npm, pnpm and yarn credential files of
  nvm, fnm, Volta, asdf, mise and the Homebrew prefixes are hidden from sandboxed runs, and so are `.npmrc`,
  `npmrc`, `.yarnrc.yml`, Yarn 1's `.yarnrc`, `.bunfig.toml` and `auth.json` at the top of every tool folder
  an agent can read, and `~/.npmrc`, `~/.bunfig.toml` and `~/.yarnrc` in your home folder. A sandboxed run
  therefore does not get the settings in those files either, such as a private registry for bun. A token kept
  under any other name inside a tool folder stays readable: keep registry tokens in one of the files above.

## Keeping secrets out of the repository

For work on DuckDock itself, the commit hook (`bun run hooks:install`) refuses private keys, common tokens and
files of secrets. It catches the obvious; look at what you stage.
