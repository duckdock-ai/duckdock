---
title: How the week went
sidebar_label: The Week view
description: The Week view shows how a week of a project went against the week before, counted from what DuckDock recorded.
---

# How the week went

**Week** on the rail shows one project over the last seven days, next to the week before. Every number is
counted from what DuckDock recorded; no model is involved. You also get here from **Week** on the digest card
of the *For me* page, and from a token budget notice.

**← Earlier** and **Later →** move a week at a time, up to twelve weeks back.

## The tiles at the top

| Tile | What it counts |
|---|---|
| Done | Tasks finished this week. |
| Stuck | Tasks that stopped, had a step fail, or waited for a decision. |
| Request to acceptance | The median time from posting a task to accepting it. |
| Without you | Finished tasks that went from the request to the acceptance with no message, comment or return from a person. |
| Returned | How many tasks were sent back. |

Each tile shows the change against last week. When the week before had nothing, it says *nothing to compare
with* instead of a change.

## The charts and lists

- **Done and stuck by day.**
- **Tokens by day**, with this week's total and the week before.
- **Tokens by role** (work, review, lessons, lead agent and so on) and **Tokens by pipeline step**. The mark on
  each bar is the week before.
- **Why work came back**: the most frequent reasons first, from review steps and people, each with its tasks.
- **What was done** and **What got stuck**, as lists of tasks. A click opens the task.
- **What we learned**: skills created or changed by [lessons](../concepts/skills-and-plugins.md#lessons-from-finished-work),
  and decision pages written to the project knowledge.
- **Harness improvements**: how many were proposed and how many accepted. See
  [Improving the harness](./improvements.md).

## Ask instead of looking

The lead agent answers "how did the week go?" from the same numbers, with the command `report.week`
(`project_id`, and `weeks_ago` from 0 to 12).
