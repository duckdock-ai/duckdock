---
title: Rules and evidence
description: Rules that act on task events, the sets of rules DuckDock ships, the evidence they read, holds on a decision and the decision log.
---

# Rules and evidence

A **rule** says what DuckDock does by itself when something happens to a task: "when a task waits for a
person, if its criteria are met and it touches no sensitive place, accept it". A new project starts with one
protective set, **System problems**, on by default; every other rule is added by a person. Rules live in <Label>Settings › Project settings › Automation</Label>, under
<Label>Rules</Label>.

## What a rule is made of

| Part | What it is |
|---|---|
| <Label>When</Label> | The event: <Label>A task is created</Label>, <Label>A task changes state</Label>, <Label>A task waits for a person</Label>, <Label>A step finishes</Label>, <Label>A pull request changes</Label>, <Label>Evidence goes outdated</Label> and others. The full list, with the fields of each, is the command `rule.events`. |
| <Label>If</Label> | Conditions, written the way a condition step writes them, over the task's values (`{{task.status}}`, `{{task.delivers}}`, `{{task.score}}`, `{{gate.state}}`, `{{evidence.risk.data.files}}`) and the event's fields (`{{event.from}}`). With no conditions the rule always runs. |
| <Label>Run</Label> | One command with its input. Only commands that say a rule may run them are offered (`rule.commands`), plugin commands included. |
| <Label>May decide for a person</Label> | Accepting or merging a task is a person's decision. A rule runs such a command only when this is on. |

Rules run in their order. A rule runs its command as itself, so the task history, the feed and the decision log
say a rule did it and which one. A rule can be turned off without being removed.

A rule can act on how tasks end. When a task is accepted, returned, undone, fails or reaches done with no person
step, the event <Label>A task gets its outcome</Label> (`task.scored`) carries its outcome, returns, cost, agent and
`agent_first_time`: the per cent of that agent's tasks in the project accepted the first time over the last 30 days.
For example: when a task gets its outcome, if `{{event.agent_first_time}}` is less than 60, notify me. The task's own
[score](./tokens-and-spend.md#how-a-task-ended) is `{{task.score}}`, `{{task.score.returns}}` and
`{{task.score.cost}}`. DuckDock ships no such rule.

The same events reach [plugins](../guides/write-a-plugin.md), so a rule and a plugin hear one list.

## Sets of rules

A set is only data: rules made of the same events, conditions and commands a person can use. Under
<Label>Sets of rules</Label>, <Label>Use here</Label> copies the rules of a set into the project and turns them
on, signed with your name; rules copied from the same set before are replaced. A shipped set does not change:
<Label>Copy</Label> it to change its rules.

| Set | What it does |
|---|---|
| **Solo** | Assess the risk, and accept a task that meets its criteria and touches no sensitive place. |
| **Team** | Assess the risk, hold the decision while the criteria are unmet or the risk is high, accept small tasks with nothing to merge, and merge small ones whose check passed. |
| **Many projects** | Like Team, and assess the risk again when evidence goes outdated; it does not merge by itself. |
| **System problems** | On by default in a new project. When the same run error hits three tasks within an hour (`{{task.same_failures.60}}` greater than 2), or a connection refuses a key, a sign-in or billing, the tasks wait on one shared problem in <Label>For me</Label> and spend no attempts. It only pauses tasks and opens the problem: it never accepts, merges or spends. Turn it off or change the numbers like any rule. |
| **Make it a check** | When a review finding comes back in the same place, a lesson changes the same skill again, or the same kind of review remark comes in several pull requests, put a task in the backlog: an agent proposes a lint rule, a test or a check command that catches it by itself. |

"Small" in the shipped sets means at most 10 files and 400 changed lines. Change the numbers in your copy.

## Evidence

DuckDock keeps **evidence** about a task: results of a known kind, each passed or failed, with its data. The
kinds it ships are review findings, the project check, the goals of the task, the risk of the change and the
decisions a change breaks; a team
can add its own (`evidence.kind_save`), and a task agent or a plugin records results with `evidence.record`.
Every result is bound to the state of the task's working copy, so a later change to the code makes it
outdated. `evidence.of` shows a task's evidence.

**Risk** counts the files and lines a change touches and the **sensitive places** of the project it touches.
<Label>Sensitive places</Label>, under the rules, are path patterns such as `src/payments/**` with a level and
a reason; `*` matches within a folder, `**` at any depth. The shipped sets hold a decision when a task touches
a place of level `high`.

## Holds

A rule or a person can **hold** the decision on a task that waits for a person (`decision.hold`). A held task
cannot be accepted, except by a person who gives a reason. A hold put by a rule stands while that rule is on and
its conditions still pass; a hold put by a person stands until it is taken off (`decision.release`) or the
decision is made.

## The decision log

Every decision on a task is written down: who accepted, returned or undid it, or accepted despite the criteria,
why, and the evidence at that moment (`decision.log`). Before you turn a rule on, `rule.report` judges it over
the log of the last days: how many decisions it took itself, how many of the people's acceptances it would have
taken, and how many of those were later undone. The rules list shows the same line beside each rule.

The lead agent proposes a rule, a hold or its release as a [draft](./drafts.md); nothing changes until you say
yes.
