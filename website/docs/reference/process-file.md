---
title: The process file
sidebar_label: Process file
description: Keep a project's statuses, settings, pipelines, agents, rules and permissions as files in its repository, review them like code and check them in CI.
---

# The process file

A project's process can live in its repository as files under `.duckdock/`. The process is its
settings, statuses, task properties, pipelines, execution places, rule sets, rules, permission rules
and agents.

- The files are reviewed in a pull request and compared between branches, like code.
- DuckDock still runs the process. The files are a way to see it, move it and check it, and they go
  through the same commands as the interface.

The format is an open specification, `duckdock.process/v1`, licensed under Apache 2.0 so that other
tools can read and write it. Its normative reference, JSON Schemas, examples and conformance cases are
in the repository under `spec/process/`:
[spec/process](https://github.com/duckdock-ai/duckdock/tree/main/spec/process).

## The files

```text
.duckdock/process.yaml        settings, statuses, properties, pipelines, places, rule sets, rules, permissions
.duckdock/agents/<name>.md    one agent: its settings between --- lines, then its instructions
```

- Secrets and connections are never written. A model or service connection is named, and the
  DuckDock that imports the file resolves the name.
- Every list is the whole set.
- A field that starts with `x-` is an extension and is ignored.
- Any other field the specification does not define is refused.

## Write the files

In the project settings, under <Label>Data</Label> › <Label>Process in the repository</Label>,
<Label>Write the files</Label> puts them into the project folder for you to commit. From the command line:

```sh
duckdock process export
```

The command `process_file.export` gives the same files; `process_file.write` writes them into the
project folder.

## One source

Once the file is in the project folder, the project settings and the file are one source:

- A change in the settings (a screen, the lead agent, an import) is written into the file at once. Commit it
  like any other change.
- A change of the file (your edit, a pull, a merge) is never overwritten. The settings show that the two
  differ, who changed each side last, and two ways on: <Label>Take the file</Label> brings the file in with
  its plan, <Label>Write the settings into it</Label> writes the settings over it.

`process_file.status` gives the same answer to a script or an agent.

The project's permission preset is `permission_template` under `project:` (`read`, `ask`, `auto` or `full`), and an
agent can carry its own as `preset`; see [Permissions](../concepts/permissions.md#presets).

## Import the files

DuckDock does not apply the files on its own. It compares them with the project and shows a plan:

- removals and changes that widen what agents may do come first;
- a shared pipeline or agent that other projects use names those projects, and it changes only when
  you agree to change them too.

Nothing changes until you import:

- In the settings, under <Label>Import from the base branch</Label> press <Label>Show the plan</Label>, then <Label>Import</Label>. The files are read from the base
  branch.
- From the command line, run `duckdock process import`, then `duckdock process import --apply`. The
  files are read from the folder.

Every item runs as the command the interface uses, and every check of that command applies. This
includes the checks a pipeline must pass before it is published. All items run in one go, and the
first refusal leaves the project as it was.

- Only a person who may manage DuckDock can import, with the command `process_file.import`.
- The lead agent can only propose an import as a draft that you save.
- A project's rules can never import.

When a merge changes the files on the base branch so that they differ from the project, a notice
says so and points here. Nothing is applied by itself.

## Check the files in CI

```sh
duckdock process check
```

The check reads `.duckdock/` against the specification and imports it as a trial into a new, empty
DuckDock that it starts itself, so it needs no running DuckDock. It exits with `1` on any refusal.

A connection the empty DuckDock does not have is listed as not checked, and does not fail the check.
