# Branches that run at the same time, join and take, blind judging, pipeline templates

## Branches that run at the same time

An outcome can lead to several ducks at once. Draw a second line from the same outcome, and the task
**forks**: each line becomes a branch that runs at the same time as the others. The branches meet again at a
`join` duck. DuckDock finds the join by itself: it is the nearest join that every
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
- a later `take` duck merges the one that was chosen, for example by the judges.

The publish check refuses a fork whose lines never meet at a join, a branch that can go back to its own fork
without passing the join, and one join that collects two forks.

Two templates are built this way. **Council of models** forks the start to three agents that answer at
the same time and gathers their answers blind. Three judges vote on the labels, a second join gathers the
votes by field, and the last duck writes the answer. **Three reviewers** forks after the project check to
three reviewers whose verdicts meet at a join that sends the work back. Before your decision it checks the
change against the project's documented decisions (`decisions`). Pick either under *New pipeline →
From a template*. The copy is an ordinary pipeline that you can change.

Templates that need distinct roles name their agents: the proposers and judges of the council, the three
reviewers. The step that does the work of a generic template is left to *The task's agent*: the
author of *Three reviewers*, the code step of *Code → PR → watch*, the options of *Decision* and the prototype
of *Spike*. Give an agent for any step when you make the copy to name it instead.

Two more templates are for work that is not merged. **Decision** is a choice that belongs to you: an agent
that changes no files prepares the options with the recommended one first, you pick one in a form, and your
choice and reason go to the tasks that wait for the decision. **Spike** is a throwaway prototype: an agent
writes code, the project check runs, you read the result; nothing is merged, and accepting removes the branch
and keeps a snapshot of the work for 30 days (the person step's *Branch after accepting* setting).


## `join`

Where the branches of a fork meet. See Branches that run at the same time.

| Setting | Required | What it is |
|---|---|---|
| `wait` | no | `all` (the default) or `first`: the first branch to arrive; the others are stopped. |
| `gather` | no | `list` (the default): the branches in order; `fields`: every field of their outputs as a list of values. |
| `blind` | no | `on`: shuffle the branches and label them A, B, C, without step or agent names. |
| `returns` | no | `on`: a branch that arrived by a returning outcome sends the work back with all the remarks. |
| `files` | no | `apart` (the default): changes stay in the branches' git branches; `together`: merge them into the task. |
| `ask` | no | A text for the next ducks, before the joined results; values can be inserted. |

- **Output:** `arrived`, `skipped`, `failed`, `text` (the joined results, which the next agent also gets),
  `branches` (label, state, text, output, and outside blind mode the step, the child task and its spend),
  and with `gather: fields` also `fields`.
- **Outcomes:** `pass`; `changes` with `returns: on`; `conflict` with `files: together`.
- A join reached without a fork, for example from either side of a condition, passes at once with the one
  branch that came.
- A join cannot be turned off.


## `take`

Merges one branch into the task's working copy: a branch a join kept with `files: apart`, chosen later.

| Setting | Required | What it is |
|---|---|---|
| `take` | yes | The label of a branch in an earlier join (A, B…) or the name of a git branch; values can be inserted, such as `{{step.Votes.fields.choice.0}}`. |

- **Outcomes:** `pass`; `conflict` when the branch does not merge.


## Several lines from one outcome

Dragging a new line from an outcome adds a line; the lines already there stay. Two or more lines from one
outcome make a fork, and the branches meet at a `join` duck. Dragging the end of an
existing line moves only that line. In the step panel, *Another branch* under an outcome adds a line to a
chosen step, and each extra line has its own field to move or remove it. The join's card shows how it
gathers in one line, for example *all · as a list · blind*.


## Building your own

- **Draw it** on the canvas of the pipeline editor: add steps from the panel, connect their outcomes, fill in
  each step in its panel, try the path on a sample task and publish. See
  The pipeline editor.
- **Ask the lead agent.** It asks how work goes in your team, then proposes the statuses, the missing agents and
  the pipeline as drafts: the pipeline opens on the canvas and is played step by step in front of you. Nothing is
  saved until you say yes. See Drafts from the lead agent.
- **Save it as data.** Under the canvas these are the commands `pipeline.graph`, `pipeline.save` and
  `pipeline.publish`; a guide that saves a whole pipeline in one command is
  A pipeline through a pull request and CI.

A project can have as many pipelines as it needs. Bind one to a task type (a value of the *Type* property) so
that tasks of that type take it, or name it when a task is created.
