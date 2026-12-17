---
title: Agents and routes
description: The three agents DuckDock starts with, how a task gets its route, and how tasks that change code differ from tasks that only read.
---

# Agents and routes

DuckDock starts with agents, not with pipelines. Each task goes to one agent, and the task says why. A
pipeline is something you add later, when one agent is not enough.

## The three starting agents

On first start DuckDock creates three worker agents. They belong to the whole DuckDock, not to one project,
and you can change or remove them like any agent you make yourself.

| Agent | What it does | Changes files | Turn limit |
|---|---|---|---|
| **Coder** | Writes and edits the project files in the task's own copy, and can open the app in a browser. For any task that must change files. | yes | 80 |
| **Reviewer** | Checks a change or the code against the project's rules (`REVIEW.md` when the repository has one) and gives a verdict. | no | 40 |
| **Researcher** | Answers a question about the project or the world: reads the code and the web and writes what it found to the project knowledge. | no | 40 |

An agent's *when to use* line (`about`) is what the lead agent reads to pick it. Reviewer and Researcher are
marked **read only**: the write tools are taken from them, and their shell cannot write.

If you change the interface language, the rules and the *when to use* lines of the three starting agents
switch with it, unless you have already rewritten them.

How to make your own agents, give them a model and limit what they reach is in
[Agents and connections](./agents-and-connections.md).

## Ready agents with their own rights

*New agent* also offers agents that DuckDock ships with their working rules and their own permission rules
(scope agent, under *Settings → Permissions*). The lead agent makes them with `agent.from_template`.

- **Integrator** brings a pull request to a mergeable state. It keeps the branch fresh with the base, fixes
  failed checks and conflicts, and answers remarks. It never pushes: DuckDock pushes through the project's
  connection, such as a GitHub App. It never force-pushes, merges or approves, and it cannot read the person's
  keys, the keychain or `gh auth`.
- **Release** bumps the version, writes the notes from the merged pull requests, opens the version pull
  request on a `chore/release-X.Y.Z` branch and claims the release. A push of the claim asks you first.
  Publishing the release and approving the deployment are refused to it: they stay yours.

Both copies are ordinary agents: change their rules and permission rules as you like.

## No pipeline by default

A new project has no pipeline. A task without a pipeline goes to one agent and walks a short route that
DuckDock puts together for it:

<Route label="A task for an agent that changes files">
  <Step by="agent" name="Coder" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="you" name="Your decision" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

<Route label="A task for a read-only agent">
  <Step by="agent" name="Researcher" kind="work" />
  <Step by="you" name="Your decision" kind="human" />
</Route>

The project check runs the project's check command; with no command set, it passes with a note that no check
is set. A failed check, or a return by a person, sends the work back to the agent. After two such rounds
(<Setting>agent_max_loops</Setting>) the task waits for you to decide. What must be true to accept such a task
is set under <Label>Decision criteria</Label> in the project's <Label>Code and checks</Label>: without evidence
a criterion counts as unmet, and the criteria can keep the task from being accepted until they are met, unless
a person gives a reason. See [Rules and evidence](./rules.md).

Add a
[pipeline](./pipelines.md) when a task needs more: a second agent's review, CI, a pull request, a release.

## How a route is chosen

A task's **route** is either a pipeline or one agent. When a task is created, DuckDock takes, in this order:

1. the pipeline named for the task;
2. otherwise the agent named for the task;
3. otherwise the pipeline bound to the task's *Type* (see [Task properties](./statuses.md#task-properties));
4. otherwise the project's default pipeline, if it has one;
5. otherwise the first agent in the list.

A task that names both a pipeline and an agent has that agent work the pipeline's steps set to
<Label>The task's agent</Label>. A pipeline whose work steps all name their own agents refuses a different one:
"this pipeline sets who works its steps". See [Who works a step](./pipelines.md#who-works-a-step).

A task agent cannot pick the route of a task it creates: its subtasks follow the type and the project
default.

The lead agent picks the route itself before it creates a task. By default it names one agent: work without
code changes (a question, research, a check) goes to an agent that changes no files, a code change to one that
does. It takes a pipeline only when the project has one whose purpose fits the task, or when the task's type
carries one, and it does not create pipelines unless you ask.

### The reason on the task

Whoever chose the route leaves a line in the task's feed: *Route "Coder" chosen by …: why*. A route chosen
without a reason says so. When a task's type usually goes through another pipeline, the feed warns that the
route may be wrong. Routes you choose yourself carry no such line.

To change the route, open the task and pick it under <Label>Route</Label>: <Label>Pipelines</Label> or
<Label>One agent, no pipeline</Label>. The same is `task.update` with `pipeline_id` or `agent_id`. A route
cannot change while an agent is running on the task. Routes that people change after the lead agent chose them
are counted as a signal for [improvements](../using/improvements.md).

## Tasks that change code and tasks that only read

**An agent that changes files** works in the task's own git worktree, on its own branch. DuckDock makes the
copy before the first agent, copies the project's carried files into it and runs the prepare command (see
[Projects](./projects.md#prepare-command)). Your own checkout is never touched.

If such an agent finishes without changing anything, DuckDock removes its copy and branch, and the task
waits for you with *No changes to the code. Read the result and accept it.*

**A read-only agent** given a task of its own works in the project folder itself, read only, with no
worktree and no branch. The task feed says *in the project folder, read only*. It reads the folder as it is,
including uncommitted changes and whatever branch is checked out. In a pipeline, a read-only agent on a work step
reads the task's copy when the task already has one, and a review step always reads the task's copy.

## Accept result or apply changes

The button that accepts a task says what will happen:

| Button | When |
|---|---|
| <Label>Apply changes</Label> | A merge step follows your acceptance. |
| <Label>Accept result</Label> | There is nothing to merge: a research answer, a review, a worker that changed nothing. |
| <Label>Accept</Label> | The task has a branch, but its route has no merge next (for example a pull request follows, or nothing does). |

A person step can give the button its own name; see [`human`](./step-types.md#human). The full flow of a
decision is in [Review and acceptance](./review-and-acceptance.md).

When the lead agent proposes a decision in the chat, the same split holds: it may offer *apply the changes*
only when the route delivers the changes (a merge or a pull request), and *accept the result* only when it
does not. DuckDock refuses the wrong one.

## Sub-agents are off

Claude Code can start sub-agents of its own (its `Agent` tool). Each one repeats the whole context, so the
cost multiplies. In DuckDock they are off unless allowed: an agent's `subagents` setting (0 to 6, 0 by
default), or a pipeline step's `subagents` limit, which takes precedence. Over the limit, the call is refused
with the reason.

## When an agent is refused again and again

Every tool call of a task agent passes DuckDock's guard: the sandbox, the read-only rule, the hosts of the
project, the [permission rules](./permissions.md), plugin rules. When an agent's calls are refused three times in a row, or twenty times in one run,
DuckDock stops the run and the task waits for you with the last refused calls. You choose:

- <Label>Continue</Label>: the agent goes on in its session, and the count starts again;
- <Label>Return with a note</Label>: the agent gets your note and goes on;
- <Label>Stop</Label>: the task stops, with its working copy kept.

The command behind the choice is `ask.answer`. Only a person answers it; the lead agent cannot.

A request to reach an internet host the project does not list is different: it is not counted as a refusal
but asked as a question. See [Sandbox and isolation](./isolation.md).
