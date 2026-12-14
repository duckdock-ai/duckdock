# Security policy

## Supported versions

Only the newest stable version gets security fixes. A fix ships as a new patch version of it; canary
builds and older versions are not patched. Update before you report, and say which version you ran.

## Report a vulnerability

Report privately, through "Report a vulnerability" on the Security tab of this repository. Do not open
a public issue. A report says:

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

- **The machine DuckDock runs on is trusted, and so is its operator.** Whoever reads the local key file
  is the operator.
- **A member who may change things can start agents, and agents run commands on that machine.** Invite
  only people you would give a shell to. A member running code on the host is how the product works,
  not a finding.
- **Agent isolation is on by default and can be turned off.** With a project's isolation on, the
  operating system lets a task agent's commands write only inside its worktree and reach only the
  hosts the project allows; a way out of that boundary is a vulnerability. With isolation off for
  a project, only guardrails remain: writes outside the worktree and protected paths (`.env`, `.git`,
  keys) are refused and a review step cannot edit files, but a command can still do what the host allows.
- **The Claude Code settings of a repository are not loaded unless a person trusts them.** Hooks in
  `.claude/settings.json` run outside the sandbox; a project loads that file only with its setting
  `repo_settings` on. A repository's settings taking effect while it is off is a vulnerability.
- **A plugin is trusted code.** It runs inside the server with everything the server can reach; what a
  plugin a person turned on does is not a finding.
- **Text an agent reads is not trusted**: a repository, a web page, an issue. An instruction inside it
  that makes DuckDock itself do what the operator did not ask (merge, push, reveal a secret, reach
  another project) is a vulnerability.

## What counts

- Reaching DuckDock or its data without signing in, or acting above your role.
- One project's agent, member or flow reaching another project's code, secrets or tasks.
- A secret shown in an event, a log, a notice or an export.
- A way around the protected paths or the rule that only a person merges.
- A request from another site that changes data in a signed-in person's DuckDock, or reads it.
- A task agent acting as the operator: reaching DuckDock's own API, or reading the key of the machine.

## What does not

- A member with the right to change things running code through an agent.
- An interface opened to a network with `DUCKDOCK_HOST` without invites turned on: the command line warns
  about it and `duckdock doctor` reports it.
- Findings that need the operator's own account or shell.

## Keeping secrets out of the repository

The commit hook (`bun run hooks:install`) refuses private keys, common tokens and files of secrets. It
catches the obvious; look at what you stage.
