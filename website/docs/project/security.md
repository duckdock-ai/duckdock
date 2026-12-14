---
title: Security
description: How to report a vulnerability in DuckDock, what DuckDock trusts, and what counts as a vulnerability.
---

# Security

This page follows [`SECURITY.md`](https://github.com/duckdock-ai/duckdock/blob/main/SECURITY.md) in the
repository, which is the source of truth.

## Report a vulnerability

Report privately, through **Report a vulnerability** on the Security tab of the repository. Do not open a
public issue.

Say:

- what an attacker can do;
- from which position: a stranger on the network, a signed-in member, an agent working on a task;
- the steps to show it.

You will get an answer within seven days.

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
- A request from another site that changes data in a signed-in person's DuckDock.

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
- A plugin's code runs inside the server with everything the server can reach. Turn on only plugins whose
  author you trust.
- A repository's own `.claude/settings.json` (hooks, permissions, environment variables) is not loaded
  unless a person turns on <Label>Trust the settings of the repository</Label> for that project. Its hooks
  run outside the sandbox of the task. The lead agent and task agents cannot turn it on
  ([Settings](../using/settings.md#repository-settings)).
- On DuckDock's own runtime, the shell and the tool servers of a run do not inherit the server's secrets:
  every variable whose name holds `KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PASSWD` or `CREDENTIAL`, and every
  `AWS_*`, is left out. What a step passes on purpose and a tool server's own keys are added after that.

## Keeping secrets out of the repository

For work on DuckDock itself, the commit hook (`bun run hooks:install`) refuses private keys, common tokens and
files of secrets. It catches the obvious; look at what you stage.
