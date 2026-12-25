---
title: Pipelines
description: A pipeline is a graph of steps. How a task chooses one, how it moves by outcomes, versions, failure handling and tasks without one.
---

# Pipelines

A pipeline is a graph of steps. Each step has a type: who performs it (an agent, DuckDock itself, or a person)
and with which outcomes it can end. A line leads out of a step by an outcome. The dispatcher only interprets
the graph: it starts the performer of the current step and follows the line of its outcome.

<Route label="A pipeline with a merge after acceptance">
  <Step by="agent" name="Build" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="agent" name="Code review" kind="review" />
  <Step by="you" name="Acceptance" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
</Route>

Every step type is described in [Step types](./step-types.md).

:::note A word you will meet
In the interface a pipeline step is called a duck: a nod to the developer's rubber duck and to the name
DuckDock.
:::

## How a task chooses a pipeline

A new project has no pipeline, and most tasks go to one agent. A task takes a pipeline when one is named for
it, when its *Type* is bound to one, or when the project has a default pipeline. The full order, and how the
lead agent picks and explains its choice, is in
[How a route is chosen](./agents-and-routes.md#how-a-route-is-chosen).

A pipeline has a *when to use* field (`purpose`). The lead agent takes a pipeline only when its purpose fits
the task, or the task's type carries one.

## Who works a step {#who-works-a-step}

A `work` step names its performer under *Who performs the step*: a specific agent, or
<Label>The task's agent</Label> (`$task` in `pipeline.save` and `pipeline.graph`).

- A step that names an agent is always worked by that agent. A pipeline whose work steps all name their agents
  sets who works it: the new task form shows those agents and offers no other, and `task.create` refuses a
  different agent for the task with "this pipeline sets who works its steps".
- A step set to <Label>The task's agent</Label> is worked by the agent chosen for the task (<Label>The task's
  agent</Label> in the new task form, `agent_id` in `task.create`). A task with no agent gets the agent of the
  project's default pipeline for changes (its first work step that names an agent that changes files), or else
  the first agent that changes files.
- The branches of a fork follow the same rule: a branch carries the agent of its task.

Review, knowledge and other agent steps always name their agent.

## Outcomes and lines

A step ends with one of the outcomes its type declares, for example `pass`, `changes` or `fail`. The task
follows the line drawn for that outcome.

- An outcome marked as **rework** sends the task back: `changes` from a review and `fail` from a check lead to
  the author, the last step before it where an agent changed files.
- A pipeline has a limit of rework rounds (`max_loops`, at most 10). When the rounds are used up, the task
  stops and waits for a person.
- An outcome with no line means *hand it to a person*: the task waits for you.

## Draft and published versions

A pipeline row is a draft that the editor changes. A version is the graph as it was at the moment of
publishing.

- A task never goes by the draft. A run records the version it started with and goes by it to the end; a new
  task takes the current one. Editing a pipeline does not change the route of tasks on their way.
- The editor saves the draft and publishes with the separate command `pipeline.publish`.
- `pipeline.save` publishes at once. The lead agent never calls it on its own: it shows the pipeline as a
  [draft](./drafts.md) on the canvas and saves it only after you say yes.
- `pipeline.versions` lists the published versions; `pipeline.restore` copies a version back into the draft.
- `pipeline.delete` is refused while tasks that are not done go through the pipeline.

## The check before publishing

Before publishing, a pipeline is checked as a whole. Publishing refuses with a list of everything that is
wrong, instead of a task running into it on the way:

- there is an entry, and a line leads to every step;
- every outcome of every step has a line;
- **work is proved before it is trusted**: from a step that changes code one cannot reach a review, a person
  or a merge along the `pass` lines without going through a check, a command, a model check or CI checks;
- there is no loop that nothing stops: one with neither a person nor a return with a count of rounds.

## When a step fails

A step itself says what to do with its failure and its time. This is the step's **policy**:

| Field | What it is | Limit |
|---|---|---|
| `tries` | How many times the step is performed before its failure counts. | 1 to 5 |
| `wait_seconds` | The pause before the next try. | up to 3600 |
| `timeout_minutes` | How long one try may take. Only for step types that can be stopped. | 1 to 1440 |
| `on_fail` | After the last failure: `stop` (as usual) or `pass` (go on as if the step had passed). | |

A step fails when it breaks, runs out of time, or ends with an outcome its type marks as a failure. Review
remarks are not a failure. Only the step types DuckDock is able to stop have a time limit. The number of failed
tries is stored with the step, so a restart does not give the step all its tries back.

### A pipeline for failures

A pipeline can name another pipeline for its failures (`failure_flow`). When a task stops because of a broken
step, DuckDock puts a new task on the named pipeline with what broke. A task that itself goes through
somebody's failure pipeline produces nothing on its own failure.

## What a step may reach

The rights of an agent are set on the agent, on the project and on the kind of step. A pipeline step can only
narrow them, with its **limits**:

| Limit | Effect |
|---|---|
| `files: read` | The step only reads the files of the task. |
| `network: local` | Only this machine, no network. |
| `browser: off` | No browser. |
| `tools` | Only the named tool servers. |

One setting of a step is about cost, not rights: `subagents`, how many sub-agents one run of the step may
start, 0 to 6. Left out, the step takes the agent's own setting, which is off unless changed. A sub-agent
works under the same rules, isolation and tools as the step, so a step may set it either way.

A step cannot widen the rights: otherwise a pipeline put together by an agent would become a way to give
itself access. The limits *no network* and *read only* run the step isolated even where the project's
isolation is off.

## Branches that run at the same time {#branches}

An outcome can lead to several ducks at once. Draw a second line from the same outcome, and the task
**forks**: each line becomes a branch that runs at the same time as the others. The branches meet again at a
[`join`](./step-types.md#join) duck. DuckDock finds the join by itself: it is the nearest join that every
branch reaches.

Every branch is a child task on the same version of the pipeline. It has its own history, evidence and spend
on the board. It runs the ducks of its branch and stops when its next duck would be the join. The join
waits for the branches and passes their results on as one output:

- **Wait for** all branches, or for the first to arrive (the others are then stopped).
- A branch that ends without reaching the join reaches it as *skipped*: a condition led it elsewhere, or it
  went to the end. A join waits only for branches that are still going, so it never waits forever.
- **How to combine:** as a list in the order of the branches, or by fields, where every field of the
  branches' outputs becomes the list of their values.
- **Blind:** the branches are shuffled and get the neutral labels A, B, C, without step or agent names. Who
  is behind each label is written in the task history for people. Agents never see it.
- **Send work back:** when a branch arrives by a returning outcome (a reviewer sent the work back), the join
  returns the work to the author with all the remarks in one numbered message.
- **Ask next:** a text for the next ducks, placed before the joined results. It can hold values of earlier
  steps.

A branch that only reads works in the task's own working copy. A branch with a duck that changes files gets
its own working copy, started from the task's current work. Its changes come back in one of three ways:

- the join merges them all into the task (**File changes: merge into the task**), with the outcome
  `conflict` when they clash;
- they stay as candidate branches, listed in the join's output;
- a later [`take`](./step-types.md#take) duck merges the one that was chosen, for example by the judges.

The publish check refuses a fork whose lines never meet at a join, a branch that can go back to its own fork
without passing the join, and one join that collects two forks.

Two templates are built this way. **Council of models** forks the start to three agents that answer at
the same time and gathers their answers blind. Three judges vote on the labels, a second join gathers the
votes by field, and the last duck writes the answer. **Three reviewers** forks after the project check to
three reviewers whose verdicts meet at a join that sends the work back. Before your decision it checks the
change against the project's documented decisions ([`decisions`](./step-types.md#decisions)). Pick either under *New pipeline →
From a template*. The copy is an ordinary pipeline that you can change.

Templates that need distinct roles name their agents: the proposers and judges of the council, the three
reviewers. The step that does the work of a generic template is left to <Label>The task's agent</Label>: the
author of *Three reviewers*, the code step of *Code → PR → watch*, the options of *Decision* and the prototype
of *Spike*. Give an agent for any step when you make the copy to name it instead.

Two more templates are for work that is not merged. **Decision** is a choice that belongs to you: an agent
that changes no files prepares the options with the recommended one first, you pick one in a form, and your
choice and reason go to the tasks that wait for the decision. **Spike** is a throwaway prototype: an agent
writes code, the project check runs, you read the result; nothing is merged, and accepting removes the branch
and keeps a snapshot of the work for 30 days (the person step's *Branch after accepting* setting).

## How a pipeline ends

DuckDock reads from the graph how a pipeline ends, and shows it in the pipeline settings as *Ends with*:
a delivered change (a merge, a push or a pull request), a kept branch (files change, nothing is delivered),
or a result only (an answer, a page or a decision; no files change). A new task says whether its result is a
change to files; a route that does not fit is refused, and the form offers only the routes that fit. Work
that changes no files and names no route goes to an agent that changes none; the project's default pipeline
is the default for changes. A pipeline whose delivery step has no step before it that writes files is not
published: there would be nothing to deliver.

Do not confuse a fork with a *group frame* on the canvas. A frame only draws a box with a name around
neighbouring steps, to explain the pipeline; it does not change how tasks go. See
[Group frames](./pipeline-editor.md#group-frames).

## Steps that decide by data

A pipeline does not have to be a straight line. Some steps change nothing and only choose the way on:

- a **Condition** compares values of the task, its start form and earlier steps, and goes on by `pass` (yes)
  or `no`;
- a **Switch** checks its branches in order and takes the first that fits, or *otherwise*;
- **Another pipeline** and **For each** start other pipelines as child tasks and wait for them; several
  **Another pipeline** ducks on the lines of one outcome run at the same time and meet at a join.

They are described in [Step types](./step-types.md#steps-that-route-by-data). The values they compare are
[expressions](./expressions.md).

## Start form and properties

A pipeline can have a **start form**: fields a person fills in when a task starts on it, such as a version
number or a list of platforms. A project has **properties** for its tasks, such as priority and type, shown
on the board. Steps read both: `{{task.inputs.version}}`, `{{task.props.priority}}`. See
[Expressions](./expressions.md).

## Without a pipeline {#the-default-pipeline}

A new project has no pipeline. A task without one goes to a single agent and walks a short route: the agent,
the project check, your acceptance and a merge for an agent that changes files; the agent and your acceptance
for a read-only one. See [Agents and routes](./agents-and-routes.md).

Build a pipeline when one agent is not enough: a second agent's review, CI, a pull request, a release. Draw
it, ask the lead agent to build it with you, or start from one of the two templates under *New pipeline →
From a template* (see [Branches that run at the same time](#branches)).

A pipeline saved as a list of agent steps is completed the same way: DuckDock adds a *Project check* after every
step where an agent changes files, a person step at the end, and a merge after it when nothing delivers the
work yet. Change any of it on the canvas afterwards.

## Building your own

- **Draw it** on the canvas of the pipeline editor: add steps from the panel, connect their outcomes, fill in
  each step in its panel, try the path on a sample task and publish. See
  [The pipeline editor](./pipeline-editor.md).
- **Ask the lead agent.** It asks how work goes in your team, then proposes the statuses, the missing agents and
  the pipeline as drafts: the pipeline opens on the canvas and is played step by step in front of you. Nothing is
  saved until you say yes. See [Drafts from the lead agent](./drafts.md).
- **Save it as data.** Under the canvas these are the commands `pipeline.graph`, `pipeline.save` and
  `pipeline.publish`; a guide that saves a whole pipeline in one command is
  [A pipeline through a pull request and CI](../guides/pull-request-and-ci.md).

A project can have as many pipelines as it needs. Bind one to a task type (a value of the *Type* property) so
that tasks of that type take it, or name it when a task is created.
