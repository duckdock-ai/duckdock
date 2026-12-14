---
title: Release many tasks at once
sidebar_label: Release many tasks at once
description: Gather every task that waits on staging into one release that goes through its own pipeline.
---

# Release many tasks at once

Tasks often finish one by one but go out together. A release is one task that holds the others: it gathers
every task in a status you choose, goes through its own pipeline, and when it ends the tasks it holds take
the status you chose for "released".

DuckDock does not replace your CI/CD. The release pipeline starts what you already have and watches it.

## Set it up once

1. **Statuses.** In the project settings, under <Label>Fields and statuses</Label> › <Label>Task statuses</Label>,
   add a status where finished work waits, such as "On staging", standing for the state <Label>Needs you</Label>
   or <Label>Done</Label>, and one for what went out, such as "Released", standing for <Label>Done</Label>. See
   [Statuses](../concepts/statuses.md).
2. **The pipeline of your tasks** ends at that waiting status. For example: build → check → accept → merge →
   deploy to staging → a person step with the status "On staging". A task given to one agent without a
   pipeline never reaches a status of your own, so this needs a pipeline.
3. **The release pipeline.** Build it like any other. A typical one:
   - an agent step that writes a summary of what goes out (the release's description already lists the
     tasks with what was done in each);
   - a *Request* or *Command* step that posts the summary to your team chat;
   - a *Command* step that starts the rollout in your CI/CD;
   - a *CI checks* or *Command* step that waits for the rollout to finish.
4. **The rule.** In the project settings, under <Label>Automation</Label> › <Label>Release</Label>, pick the
   <Label>Release pipeline</Label>, <Label>Gather tasks from</Label> and <Label>Status after the release</Label>.
   The command is `project.release`.

## Make a release

- On the board, <Label>Make a release · 3</Label> appears when tasks wait in the status (here, three). It lists
  them and asks once.
- Or select tasks in the list and press the same button in the selection bar to release only those.
- Or ask the lead agent: "make a release from everything on staging".
- From a terminal: `duckdock run release.create project_id=<project id>`.

The release opens as a task. Its page lists the tasks it holds, and each of those shows the release it is in.

## When it ends

- Tasks that waited for a person are accepted, and whatever their own pipeline has after that step runs.
- Every held task takes the "released" status once it is done.
- If a step of the release fails, the release stops like any task and the held tasks stay where they were.
  Fix the cause and run the release again from the failed step.

A task is in one release at a time. Deleting a release lets its tasks go into the next one.
