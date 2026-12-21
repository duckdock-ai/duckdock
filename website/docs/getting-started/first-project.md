---
title: First project
description: Start a project from a name and what you want to work on, with a folder, a repository or files if you have them, and set the two commands every task relies on.
---

# First project

A project is what the agents work on, and its chat is where you talk to the lead agent about it. Start one in
[the introduction](./introduction.md), with <Label>+ Project</Label> on the rail, or by asking the lead agent.
Only a person who manages DuckDock can add a project.

## New project

The form asks three things, and only a name or a context is needed:

- <Label>Name</Label>. It fills in from the folder or the repository you give, until you type your own.
- <Label>What do you want to work on?</Label>, optional: the goal in your own words.
- <Label>Context</Label>, optional: drop files or a folder on the form, or pick one:
  - <Label>Folder on this machine</Label> opens the folder chooser of the machine, or a folder browser where there is
    none; <Label>Use this folder</Label> takes the one you are in. The recent git repositories are one click under it.
    In the desktop app a folder dropped on the form is linked as it is.
  - <Label>GitHub repository</Label> lists the repositories of your GitHub connection. Without one, it offers to
    connect GitHub, or to use the sign-in of the `gh` program; <Label>Or clone by address</Label> takes any git address
    or `owner/name`.
  - <Label>Files</Label> picks files; a folder dropped in the browser brings its files and subfolders, without hidden
    files and `node_modules`.
  - <Label>From a DuckDock project file</Label> imports a project handed over from another DuckDock, with the parts
    you keep.

Nothing else is asked. Slots, the base branch, the pipeline, isolation and the documents read for knowledge start
with their defaults and change later in the project settings.

<Label>Create project</Label> opens the project with its chat. The lead agent greets you, takes your goal and
proposes the first steps; it starts nothing until you choose. It needs a connected model; without one the chat
simply waits for your first message.

## What a project can be

| Context | What DuckDock does |
|---|---|
| A git repository on this machine | Uses it as it is. Each task that changes code gets its own branch and working copy; your own checkout is never switched. |
| A GitHub repository or an address | Clones it, then treats it as a repository. With a GitHub or GitLab connection, a private repository clones through it, without a sign-in of git on this machine. |
| A plain folder | Leaves the folder without git and keeps the history of its changes in DuckDock's own data, so the diff, accepting and rolling back work the same. Dependencies, build output, `.env` files and files over 10 MB stay out of that history. From the command line it can also make the folder a repository instead (`init=true`). |
| Files, or nothing yet | DuckDock keeps the project's folder itself and puts the files in it. A project with just a goal works: the lead agent plans with you and the agents write what the work needs. |

A conversation that turned out to be about another project moves there: the move button in the list of
conversations, or ask the lead agent. Its messages go with it, and the lead agent of that project goes on from them.

From the command line the same is the `project.create` command:

```sh
duckdock run project.create repo_path=/path/to/your/repo
duckdock run project.create clone=owner/name
duckdock run project.create name="Market study" goal="Compare the three vendors"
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
