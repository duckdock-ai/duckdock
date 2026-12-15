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

DuckDock shows two numbers, and each is labelled.

- **Tokens** are new input and output: what the model read for the first time or wrote to the cache, plus
  what it wrote. Cache reads are left out and shown beside it where the detail is shown. A task, its summary,
  a run and its steps, the board, the live view and the status line show this number, so they always agree.
- **Weighted tokens** are for comparing cost. A cache read costs a small part of fresh input, output costs
  several times more, and a small model costs less than a large one. So the limits, a connection's budget in
  tokens, the project spending and the score of a task weigh every run by the price of the model it ran on.
  The unit is one fresh input token of Claude Opus 5.5, the reference model. On that model:

| Kind | Weight |
|---|---|
| Fresh input | 1 |
| Cache write, five minutes | 1.25 |
| Cache write, one hour | 2 |
| Cache read | 0.05, about a twentieth |
| Output | 5 |

A cheaper model counts less: about half of these on Claude Sonnet 5.5, about a fortieth on Claude Haiku 5.5,
and nothing on a free local model. A model without a known price counts as Claude Opus 5.5. The prices come
from the model catalog that ships with DuckDock.

A cache write that lasts an hour costs more than one that lasts five minutes, and it is counted at the hour
weight. DuckDock asks for the hour on Anthropic models only where a pause is likely: a turn of the
[lead agent](./lead-agent.md) after more than five minutes of quiet, and a task agent that goes on after it
waited for a person. Other turns keep the usual five minutes.

## Where you see it

- **While an agent works**, its run shows a pulse: when it began, output tokens so far (<Label>↓ 120 tokens</Label>),
  and whether it is thinking. The number grows at the end of each model message, not letter by letter.
- **The status line** at the bottom shows today's tokens and, apart, what was read from the cache,
  as in <Label>Today 1.2M tokens · 3.4M cached</Label>. Click it for <Label>Tokens today</Label>: the total by
  agent and the four kinds.
- **A task** shows what it spent under <Label>Spent</Label>, split by kind of run when there is more than one.
  Every run of it keeps a record: the model it ran on, its tokens by kind, how long each tool call took,
  which calls failed, and what each sub-agent cost. The task feed shows how long each tool call took. Ask the
  lead agent for the spending of a task, or read it with `spend.task` and `task.report`.
- **<Label>Settings › Project settings › Spending</Label>** shows today and the last seven days in weighted tokens, by kind of run:
  <Label>Work</Label>, <Label>Review</Label>, <Label>Doubt</Label>, <Label>Lessons</Label>,
  <Label>Lead agent</Label>, <Label>Memory of the conversation</Label>.
- **Background work** is recorded too, each call as a run on the connection it went through: connection
  checks, the writing help, search terms for knowledge, the daily digest, memory reviews, commit messages and
  harness improvements. It counts in the connection's spend and against its budget, and the
  [Week view](../using/week.md) shows it as one line, <Label>Background work</Label>.
- **The [Week view](../using/week.md)** compares one week with the one before, by role and by pipeline step.
- **The [daily digest](../using/for-me-and-notifications.md#the-daily-digest)** compares the last day with the
  day before.

The command `spend.project` gives the same numbers for a project, `spend.task` for a task, and `spend.people`
what the work each person started cost, for those who manage DuckDock.

## How a task ended {#how-a-task-ended}

Spend says what work cost; the score says what it bought. When a task ends, DuckDock reads how from what it already
recorded, with no model call and nothing extra to pay:

| Outcome | When |
|---|---|
| <Label>Accepted the first time</Label> | Accepted with no return from a person or a review step. A task done by its pipeline with no person step counts here too. |
| <Label>Accepted after returns</Label> | Accepted after one or more returns. |
| <Label>Returned</Label> | A person sent it back and it is not accepted yet. |
| <Label>Failed</Label> | It stopped on a failed step. |
| <Label>Undone</Label> | Its merge was taken back. |

Next to the outcome come the facts behind it: the number of returns, whether it was accepted despite the criteria,
whether it was merged, failed checks, stops in a row, weighted tokens and the time from the request to the outcome.
A task shows it under <Label>Outcome</Label>, and every run of a pipeline shows its steps, returns, failed steps,
tokens and time in its record.

Over a period the scores add up: the share accepted the first time, returns per task, spend per accepted task (all
the spend over the accepted tasks, so failed work is paid for by what landed) and the median time. The
[Week view](../using/week.md) shows them for a project, with the same numbers by agent, pipeline and model, and an
agent's page shows them for that agent over 30 days, by project and model when there is more than one. The
commands are `report.week`, `spend.project`, `spend.agent` and `spend.task`; [rules](./rules.md) read the score too.

## Limits {#limits}

A project has three limits, in <Label>Settings › Project settings › Spending</Label>, all off by default:

| Limit | What happens past it |
|---|---|
| <Label>Weighted token limit for a task</Label> (`task_budget_tokens`) | The task's run stops and the task waits for you. |
| <Label>Weighted token limit for a day</Label> (`daily_budget_tokens`) | Every task's run in the project stops, and the lead agent does not answer until tomorrow or until the limit is raised. |
| <Label>Weighted token limit for a week</Label> (`weekly_budget_tokens`) | The same, over the last seven days. |

`0` means no limit. The limits count weighted tokens, with cache reads included at their small weight, and the
tokens of sub-agents an agent starts count toward them too. DuckDock checks them before a run starts and
before a turn of the lead agent. A run that crosses a limit while it works stops at its next tool call; the
task waits for you with the reason and keeps its session, so after you raise the limit it goes on from where
it stopped.

A connection has its own budget, set on its row in <Label>Settings › Models</Label>: an amount, in dollars
for an API key or a model server and in weighted tokens for a subscription, that never renews or renews every
day or every month, from an optional start day. DuckDock checks it before every run through the connection;
past it, new runs wait. The row shows the bar with what is left, and for a connection billed per use what
DuckDock spent through it today, this month and in total
(see [Usage and limits](./agents-and-connections.md#usage-and-limits)).

When a project passes 80% of its daily or weekly limit, and again when it uses all of it, you get a
<Label>Token budget</Label> notice, once per level a day. Where it reaches you is in your
[notification settings](../using/for-me-and-notifications.md).
