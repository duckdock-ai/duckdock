---
title: First project
description: Add a repository, a plain folder or a project without code, and set the two commands every task relies on.
---

# First project

A project is what the agents work on. Add one in [the introduction](./introduction.md), with **+ Project** on
the rail, or by asking the lead agent. Only a person who manages DuckDock can add a project.

## What a project can be

| Source | What DuckDock does |
|---|---|
| A git repository on this machine | Uses it as it is. Each task gets its own branch and working copy; your own checkout is never switched. |
| An address to clone | Clones it, then treats it as a repository. A GitHub `owner/name` works as an address. With a GitHub or GitLab connection, a private repository clones through it, without a sign-in of git on this machine. |
| A plain folder | Leaves the folder without git and keeps the history of its changes in DuckDock's own data, so the diff, accepting and rolling back work the same. Dependencies, build output, `.env` files and files over 10 MB stay out of that history. It can also make the folder a repository instead, if you ask it to. |
| No folder at all | Keeps the files itself. Meant for research and analysis. |

From the command line the same is the `project.create` command:

```sh
duckdock run project.create repo_path=/path/to/your/repo
duckdock run project.create clone=owner/name
```

## What comes with it

A new project comes with the **Regular task** pipeline as its default, and with the agents it needs, a coder
and a reviewer:

<Route label="The Regular task pipeline">
  <Step by="agent" name="Build" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="agent" name="Code review" kind="review" />
  <Step by="you" name="Acceptance" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

Change it, or draw pipelines of your own: see [Pipelines](../concepts/pipelines.md) and
[The pipeline editor](../concepts/pipeline-editor.md).

## Set the check and prepare commands

Two project settings decide whether an agent can prove its work:

- **Prepare command** runs once in the fresh working copy of every task, before its first agent. Usually it
  installs dependencies. Without it the agent cannot run the type check and the tests.
- **Check command** is what the *Project check* step runs after the agent has finished. In a project without
  a check command the step is passed by, so the work reaches review unchecked. Set one.

DuckDock reads the repository and suggests both: it looks at the lock file and package scripts, Cargo, Go,
Python and a Makefile. The project settings show the suggestion; you accept it with one press.

From the command line the same change is the `project.update` command:

```sh
duckdock run project.update id=<project id> prepare_command="bun install" check_command="bun run check"
```

The other project settings (slots, spending limits, isolation, allowed hosts, files carried into working
copies) are described in [Projects](../concepts/projects.md).

## Next

[Create your first task](./first-task.md).
