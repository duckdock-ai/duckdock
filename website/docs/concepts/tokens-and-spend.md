---
title: Tokens and spending
description: How DuckDock counts the tokens agents use, why fresh, cached and output tokens are counted apart and weighted, and how the token limits of a project work.
---

# Tokens and spending

DuckDock counts what agents use in the tokens the model reports, never in estimated money. A subscription has
no price per token, and a price is not something the model returns. But tokens are not all equal, so DuckDock
keeps them apart and weighs them the way providers bill them.

## Four kinds of token

Every run records what the model reported for it:

| Kind | What it is |
|---|---|
| Fresh input | Input the model read for the first time. |
| Cache write | Input written to the prompt cache, so the next turn can read it cheaply. |
| Cache read | Input read back from the prompt cache. |
| Output | What the model wrote. |

The runs add up to the task and to its pipeline step with the same split. Hover a number of tokens anywhere in
DuckDock to see all four kinds.

## The weights

A number of tokens is useful only when one token means about the same everywhere. A cache read costs a small
part of fresh input, and output costs several times more. So the totals DuckDock shows and the limits it
checks are weighted by a price list, relative to fresh input:

| Kind | Weight |
|---|---|
| Fresh input | 1 |
| Cache write, five minutes | 1.25 |
| Cache write, one hour | 2 |
| Cache read | 0.05, about a twentieth |
| Output | 5 |

The weights come from the price list of Claude Opus 5.5, the default priced model. A cache write that lasts an
hour costs more than one that lasts five minutes, so the turns of the [lead agent](./lead-agent.md) and its
side questions, which keep their cache for an hour, count their cache writes at 2. Task agents keep the usual
five minutes.

## Where you see it

- **While an agent works**, its run shows a pulse: when it began, output tokens so far (<Label>↓ 120 tokens</Label>),
  and whether it is thinking. The number grows at the end of each model message, not letter by letter.
- **The status line** at the bottom shows today's weighted total and, apart, what was read from the cache,
  as in <Label>Today 1.2M tokens · 3.4M cached</Label>. Click it for <Label>Tokens today</Label>: the total by
  agent and the four kinds.
- **A task** shows what it spent under <Label>Spent</Label>, split by kind of run when there is more than one.
- **<Label>Settings › Project settings › Spending</Label>** shows today and the last seven days by kind of run:
  <Label>Work</Label>, <Label>Review</Label>, <Label>Doubt</Label>, <Label>Lessons</Label>,
  <Label>Lead agent</Label>, <Label>Memory of the conversation</Label>.
- **The [Week view](../using/week.md)** compares one week with the one before, by role and by pipeline step.
- **The [daily digest](../using/for-me-and-notifications.md#the-daily-digest)** compares the last day with the
  day before.

The command `spend.project` gives the same numbers for a project, `spend.task` for a task, and `spend.people`
what the work each person started cost, for those who manage DuckDock.

## Limits {#limits}

A project has two limits, in <Label>Settings › Project settings › Spending</Label>:

| Limit | What happens past it |
|---|---|
| <Label>Token limit for a task</Label> (`task_budget_tokens`) | The task does not start its next run and waits for you. |
| <Label>Token limit for a day</Label> (`daily_budget_tokens`) | The next run of any task in the project does not start, and the lead agent does not answer until tomorrow or until the limit is raised. |

`0` means no limit. Both limits count weighted tokens, with cache reads included at their small weight. A run
already going is not cut off: the limit is checked before a run starts and before a turn of the lead agent.

When a project passes 80% of its daily limit, and again when it uses all of it, you get a
<Label>Token budget</Label> notice, once per level a day. Where it reaches you is in your
[notification settings](../using/for-me-and-notifications.md).
