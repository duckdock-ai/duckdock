---
title: What happens at a provider limit
sidebar_label: Provider limits
description: How DuckDock notices that a provider stopped accepting requests, what tasks do meanwhile and how they go on.
---

# What happens at a provider limit

A subscription or a key has limits. When a provider stops accepting requests until a limit resets, DuckDock
does not fail the task. It marks the connection as limited until a time, moves the work to another connection
when one fits, and otherwise makes the task wait and go on by itself.

## How DuckDock learns about a limit

A limited connection carries a time: *limited until*. Two sources set it.

| Source | What it tells |
|---|---|
| The runtime, during a run | An event that the provider refused the request by limit, with the reset time when the provider gives one. On the DuckDock runtime, a short rate limit is retried first; only a limit that resets later than in a minute ends the turn as limited (see [Providers and local models](./providers-and-local-models.md#when-a-model-call-fails)). |
| Plan usage | A usage window that is used up completely. |

When a run fails with the reason *limit* and no reset time came with it, DuckDock reads the plan usage again
to find the time.

## What happens to the connection

A limited connection **stays working**: it is not broken and needs no repair. It is only not given to an
agent until the time has passed.

The limit lifts:

- on its own, when the time has passed;
- at once, after a successful check of the connection.

## What happens to the task

DuckDock looks for another connection the agent can use.

| The agent | Where its run can move |
|---|---|
| has no connection of its own | The next working connection of the same runtime, in the order the connections were added (the lead's connection is tried first while it works). |
| has its own connection | Another working connection of the same provider. |

Then one of two things happens, and the task's feed says which:

- **Another connection fits.** The step goes on with it:

  > Step "Build": the connection hit the provider limit. Going on with another connection of the same
  > provider.

- **None fits.** The task is parked until the earliest reset among the limited connections, takes no slot,
  and goes on by itself:

  > Step "Build": the connection hit the provider limit. The task goes on by itself at 14/12/2026, 18:00,
  > when the limit resets.

A wait for a limit is not a failure. The tries of the step's policy are not spent on it, and the task is not
stopped for a person.

## What you can do

- **Wait.** Nothing is lost; the task continues after the reset.
- **Add a second account.** A connection flagged as having its own account keeps its own sign-in beside the
  one on the machine. With two connections of one provider, work moves to the other when one is limited. See
  [A second account](../concepts/agents-and-connections.md#a-second-account).
- **Check the connection** after the provider lets you in again. A successful check lifts the limit at once.
- **Look at the usage.** The connection's card in <Label>Settings › Models</Label> shows the
  <Label>5 hours</Label> and <Label>Week</Label> windows with how much is left and when they reset. A limited
  connection shows until when.

## Limits that are yours, not the provider's

Three other things stop a run. They look similar and are not the same.

| What | Where it is set | What happens |
|---|---|---|
| The token limit of a task, or of a project per day or per week | [Project settings](../concepts/projects.md#spending-limits) | The run does not start, or a running one stops at its next tool call; the task stops with an explanation and waits for a person. Past the daily or weekly limit the lead agent doesn't answer either, until the window frees up or the limit is raised. The limits count tokens weighted by price; see [Tokens and spend](../concepts/tokens-and-spend.md). |
| <Label>Budget</Label> of a connection | The connection, until the budget renews or is raised | The connection is not given to an agent; the run moves to the next one that fits. |
| The turn limit of an agent | The agent | The step goes on hold with the session kept; a repeated start continues from the same place. |

## Sign-in expiry

The expiry of a sign-in comes from the sign-in program. Three days before it, the account card warns.
