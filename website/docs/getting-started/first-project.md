---
title: First project
description: Add a repository, a plain folder or a project without code, and set the two commands every task relies on.
---

# First project

A project is what the agents work on. Add one in [the introduction](./introduction.md), with
<Label>+ Project</Label> on the rail, or by asking the lead agent. Only a person who manages DuckDock can add a project.

## What a project can be

| Source | What DuckDock does |
|---|---|
| A git repository on this machine | Uses it as it is. Each task that changes code gets its own branch and working copy; your own checkout is never switched. |
| An address to clone | Clones it, then treats it as a repository. A GitHub `owner/name` works as an address. With a GitHub or GitLab connection, a private repository clones through it, without a sign-in of git on this machine. |
| A plain folder | Leaves the folder without git and keeps the history of its changes in DuckDock's own data, so the diff, accepting and rolling back work the same. Dependencies, build output, `.env` files and files over 10 MB stay out of that history. It can also make the folder a repository instead, if you ask it to. |
| No folder at all | Keeps the files itself. Meant for research and analysis. |

From the command line the same is the `project.create` command:

```sh
duckdock run project.create repo_path=/path/to/your/repo
duckdock run project.create clone=owner/name
```

## What comes with it

DuckDock comes with three agents and no pipeline. **Coder** changes code in the task's own copy and can open the
app in a browser; **Reviewer** checks a change against the project's rules (and `REVIEW.md`, when the repository
has one) and changes no files; **Researcher** answers questions, writes what it found to project knowledge and
changes no code. The lead agent gives each task to the one that fits and says why. A task for Coder walks this
route:

<Route label="A task for Coder">
  <Step by="agent" name="Coder" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="you" name="Your decision" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

A task for Reviewer or Researcher is the agent and your acceptance: it reads the project folder as it is, with no
branch and no copy, and there is nothing to merge. When you want more steps (a second agent's review, CI, a pull
request), build a pipeline with the lead agent or draw one, then choose it as the project's
<Label>Default pipeline</Label> if every task should take it. See
[Agents and routes](../concepts/agents-and-routes.md), [Pipelines](../concepts/pipelines.md) and
[The pipeline editor](../concepts/pipeline-editor.md).

## Set the check and prepare commands

Two project settings decide whether an agent can prove its work:

- <Label>Preparing the working copy</Label> runs once in the fresh working copy of every task, before its first
  agent. Usually it installs dependencies. Without it the agent cannot run the type check and the tests.
- <Label>Project check</Label> is the command DuckDock runs in the working copy after the agent has finished. If
  it fails, the work goes back to the agent with the output; after two failures the task comes to you. In a
  project without a check command the step is passed by, so the work reaches you unchecked. Set one.

Both are in <Label>Settings › Project settings › Code and checks</Label>. DuckDock reads the repository and
suggests both: it looks at the lock file and package scripts, Cargo, Go, Python and a Makefile. The settings show
the suggestion; you accept it with one press.

From the command line the same change is the `project.update` command:

```sh
duckdock run project.update id=<project id> prepare_command="bun install" check_command="bun run check"
```

The other project settings (slots, spending limits, isolation, allowed hosts, files carried into working
copies, statuses and task fields) are described in [Projects](../concepts/projects.md) and
[Settings](../using/settings.md).

## Next

[Create your first task](./first-task.md).
