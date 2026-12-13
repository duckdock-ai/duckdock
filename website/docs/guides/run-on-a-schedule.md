---
title: Running on a schedule
sidebar_label: Run on a schedule
description: Make DuckDock create and start a task every night, check when it fires next, and fire it by hand.
---

# Running on a schedule

A schedule creates a task at the times of a cron line and starts it. This guide sets up a nightly task and
shows how to check and change it.

## Before you start

- You manage DuckDock. Only a person who manages it may save a schedule, because a schedule spends without
  anyone at the screen.
- Set the project's [spending limits](../concepts/projects.md#spending-limits) first. A scheduled task is an
  ordinary task: past a limit its run does not start, and the task waits for a person.

## 1. Find the project

```sh
duckdock projects
```

## 2. Save the schedule

```sh
duckdock run trigger.save \
  project_id=<project id> \
  name="Nightly audit" \
  cron="0 3 * * *" \
  title="Audit the dependencies" \
  description="Check the lock file for outdated and vulnerable packages. Report what you found; change nothing."
```

The answer is the schedule as saved, with `next`: the time it fires next.

- `cron` is five fields in the time of the machine: minute, hour, day of month, month, weekday. The forms it
  reads are listed in [Schedules](../concepts/schedules.md#the-cron-line).
- A line DuckDock cannot read is refused, and nothing is saved.
- Without `pipeline_id` the task takes the pipeline the project would choose. To pin one, pass its id.

For a question that needs a report rather than a change, pin a pipeline whose agent only reads: a
[`knowledge`](../concepts/step-types.md#knowledge) step or a read-only agent, followed by a person step. Its agent
changes no files, and a person accepts the answer.

## 3. See when it fires

```sh
duckdock run trigger.list project_id=<project id>
```

Each schedule comes with `next`, `last_fired` and `last_task`: the task it started the last time.

## 4. Try it now

```sh
duckdock run trigger.fire id=<schedule id>
```

This creates and starts the task at once, without waiting for the time, and answers with the id of the task.

## Change, pause, remove

Saving with an `id` changes that schedule. The fields are replaced as a whole, so pass them all again.

```sh
duckdock run trigger.save id=<schedule id> project_id=<project id> name="Nightly audit" \
  cron="0 3 * * 1-5" title="Audit the dependencies" enabled=false
```

`enabled=false` pauses it. To delete it:

```sh
duckdock run trigger.remove id=<schedule id>
```

The tasks it already started stay.

## What to expect

- **No catching up.** The due time is counted from the later of the last run and the last save. A schedule that
  was paused or edited does not fire for the time it missed.
- **One run after downtime.** A run missed while DuckDock was off happens once at start, not once per missed
  time.
- **The task is signed by the schedule.** The task is created by an outside actor named after the schedule.
- **The task still ends with a person** if its pipeline does. A schedule starts work; it does not accept it.
