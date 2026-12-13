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

1. **Statuses.** In the project settings, under *Task statuses*, have a status where finished work waits,
   such as "On staging" (state *Operator review* or *Done*), and one for what went out, such as "Released"
   (state *Done*).
2. **The pipeline of your tasks** ends at that waiting status. For example: build → check → accept → merge →
   deploy to staging → a person step with the status "On staging".
3. **The release pipeline.** Build it like any other. A typical one:
   - an agent step that writes a summary of what goes out (the release's description already lists the
     tasks with what was done in each);
   - a *Request* or *Command* step that posts the summary to your team chat;
   - a *Command* step that starts the rollout in your CI/CD;
   - a *CI checks* or *Command* step that waits for the rollout to finish.
4. **The rule.** In the project settings, under *Release*, pick the release pipeline, the status to gather
   tasks from and the status after the release.

## Make a release

- On the board, **Make a release · N** appears when N tasks wait in the status. It lists them and asks once.
- Or select tasks in the list and press **Make a release** in the selection bar to release only those.
- Or ask the lead agent: "make a release from everything on staging".
- From a terminal: `duckdock run release.create project_id=<project id>`.

The release opens as a task. Its page lists the tasks it holds, and each of those shows the release it is in.

## When it ends

- Tasks that waited for a person are accepted, and whatever their own pipeline has after that step runs.
- Every held task takes the "released" status once it is done.
- If a step of the release fails, the release stops like any task and the held tasks stay where they were.
  Fix the cause and run the release again from the failed step.

A task is in one release at a time. Deleting a release lets its tasks go into the next one.
