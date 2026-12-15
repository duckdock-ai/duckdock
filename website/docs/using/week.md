---
title: How the week went
sidebar_label: The Week view
description: The Week view shows how a week of a project went against the week before, counted from what DuckDock recorded.
---

# How the week went

<Label>Week</Label> on the rail shows one project over the last seven days, next to the week before. Every number is
counted from what DuckDock recorded; no model is involved. You also get here from <Label>Week</Label> on the digest
card of the <Label>For me</Label> page, and from a token budget notice.

<Label>← Earlier</Label> and <Label>Later →</Label> move a week at a time, up to twelve weeks back.

## The tiles at the top

| Tile | What it counts |
|---|---|
| <Label>Done</Label> | Tasks finished this week. |
| <Label>Stuck</Label> | Tasks that stopped, had a step fail, or waited for a decision. |
| <Label>Request to acceptance</Label> | The median time from posting a task to accepting it. |
| <Label>Without you</Label> | Finished tasks that went from the request to the acceptance with no message, comment or return from a person. |
| <Label>Returned</Label> | How many tasks were sent back. |
| <Label>The first time</Label> | The share of the tasks that ended this week that were accepted with no return. |

Each tile shows the change against last week. When the week before had nothing, it says
<Label>nothing to compare with</Label> instead of a change.

## The charts and lists

- **<Label>Done and stuck by day</Label>.**
- **<Label>Tokens by day</Label>**, with this week's total and the week before. The total counts new input and
  output; what was read from the cache is named apart, since it is billed at about a twentieth. See
  [Tokens and spending](../concepts/tokens-and-spend.md).
- **<Label>Tokens by role</Label>** (work, review, lessons, lead agent and so on) and
  **<Label>Tokens by pipeline step</Label>**. The mark on each bar is the week before.
- **<Label>How tasks ended</Label>**: the [score](../concepts/tokens-and-spend.md#how-a-task-ended) of the tasks
  that ended this week: the share accepted the first time, returns per task, spend per accepted task, how many
  failed, were undone or wait for rework, and the median time from the request to the outcome; then the same by
  agent, by pipeline and by model.
- **<Label>Why work came back</Label>**: the most frequent reasons first, from review steps and people, each
  with its tasks.
- **<Label>What was done</Label>** and **<Label>What got stuck</Label>**, as lists of tasks. A click opens the
  task.
- **<Label>What we learned</Label>**: skills created or changed by
  [lessons](../concepts/skills-and-plugins.md#lessons-from-finished-work), and decision pages written to the
  project knowledge. Lessons are off unless you turned them on.
- **<Label>Harness improvements</Label>**: how many were proposed and how many accepted. See
  [Improving the harness](./improvements.md).

## Ask instead of looking

The lead agent answers "how did the week go?" from the same numbers, with the command `report.week`
(`project_id`, and `weeks_ago` from 0 to 12).
