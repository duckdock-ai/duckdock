---
title: Schedules
description: A schedule creates and starts a task at the times a cron line names.
---

# Schedules

A project has schedules. Each is a cron line in the time of the machine, the title and description of a task,
and a pipeline or none. When a schedule is due, DuckDock creates the task and starts it.

Because the task is created through the ordinary `task.create` command, everything a task has applies
unchanged: the choice of route, slots, guardrails and spending limits.

Schedules and starts by an event live in the project settings, under <Label>Automation</Label> ›
<Label>Starts</Label>. <Label>When</Label> offers <Label>Every hour</Label>, <Label>Every day</Label>,
<Label>On weekdays</Label>, <Label>Once a week, on Monday</Label>, <Label>Custom (cron)</Label> and
<Label>On a service event</Label>. <Label>Run now</Label> starts the task at once. The lead agent proposes a
schedule as a [draft](./drafts.md) in this place; nothing is saved until you press <Label>Save</Label>.

## What a schedule holds

| Field | Required | What it is |
|---|---|---|
| `project_id` | yes | The project. |
| `name` | yes | The name of the schedule, up to 60 characters. |
| `cron` | yes | Five fields: minute, hour, day of month, month, weekday. |
| `title` | yes | The title of the task it creates, up to 200 characters. |
| `description` | no | The description of the task. |
| `pipeline_id` | no | The pipeline to start the task on. Without it the task takes the project's default pipeline, or, in a project without one, goes to the first agent. |
| `enabled` | no | `true` by default. |

Only a person who manages DuckDock may save, remove or fire a schedule, because a schedule spends without
anyone at the screen.

## The cron line

The reader is DuckDock's own and takes five fields separated by spaces.

| Field | Values |
|---|---|
| minute | `0`–`59` |
| hour | `0`–`23` |
| day of month | `1`–`31` |
| month | `1`–`12` |
| weekday | `0`–`6`, where `0` is Sunday |

Each field takes:

| Form | Example | Meaning |
|---|---|---|
| any | `*` | Every value. |
| a value | `30` | That value. |
| a range | `1-5` | Every value from 1 to 5. |
| a step | `*/15`, `10-40/10`, `5/20` | Every 15th value; every 10th from 10 to 40; every 20th starting at 5. |
| a list | `0,30` | Any of the listed forms, separated by commas. |

Names such as `MON` or `JAN` and shortcuts such as `@daily` are not read: a line with them is refused.

When both the day of month and the weekday are given (neither is `*`), a day matches when either matches. When
one of them is `*`, both must match.

```text title="Examples"
0 9 * * 1-5      at 09:00 on weekdays
*/30 * * * *     every half hour
0 3 1 * *        at 03:00 on the first day of each month
15 8,20 * * *    at 08:15 and 20:15 every day
```

Times are in the time of the machine DuckDock runs on.

## When it fires

One timer sleeps until the earliest due time.

- The due time is counted from the later of the last run and the last save. A schedule that was off or edited
  does not fire for the time it missed.
- A run missed while DuckDock was off happens once at start.

## Commands

| Command | Effect | What it does |
|---|---|---|
| `trigger.list` | read | The schedules of a project, each with the time it fires next. |
| `trigger.save` | write | Make a schedule, or change one by id. |
| `trigger.fire` | write | Start the task of a schedule now, without waiting for its time. |
| `trigger.remove` | destructive | Delete a schedule. The tasks it already started stay. |

A walk-through is in [Running on a schedule](../guides/run-on-a-schedule.md).

## A start by an event of a service

The same record can start tasks by what happens in a connected service instead of by the clock: a new issue,
a new pull request, a new commit in a branch, a new message in a channel. Give `connection` (the name of the
connection), `event` (one of the events its service describes) and `inputs` (the fields of that event, such
as the repository) instead of `cron`.

- DuckDock asks the service once a minute. Nothing has to reach DuckDock from outside, so it works on a
  laptop behind a router.
- The first check only remembers what is already there: nothing old starts a task.
- Every new thing starts one task. The title and the description take `{{event.path}}` from what happened:
  `Look at {{event.title}}`, `{{event.html_url}}`. In the form these are picked with <Label>Insert value</Label>.
  <Label>Check now</Label> asks the service at once.
- At most ten tasks are started by one check; the rest start at the next one, and none is lost.
- When the service refuses or does not answer, the reason stays on the start and the next check goes on from
  where the last good one ended.
- Changing the connection, the event or its fields makes the start remember afresh.

| Service | Events |
|---|---|
| GitHub | New issue or pull request, new pull request, new commit in a branch, new release |
| GitLab | New issue, new merge request |
| Slack, Discord | New message in a channel |
| OneDrive | New file in the top folder |

A plugin's service brings its own events: see [Write a plugin](../guides/write-a-plugin.md).

## Signed inbound webhooks

Asking once a minute needs nothing from outside. A DuckDock that its services can reach can also take events
they push. A project's webhooks live in its settings, under <Label>Automation</Label> › <Label>Webhooks</Label>.

- <Label>Add webhook</Label> takes a name, the title and description of the task (with `{{event.path}}` from
  the JSON sent, such as `{{event.issue.title}}`) and who does it: a pipeline, an agent, or the project's choice.
- Each webhook has its own address, `https://<your DuckDock>/hooks/<id>`, and its own secret.
  <Label>Copy address</Label> and <Label>Copy secret</Label> give them to paste into the service.
  <Label>New secret</Label> replaces the secret at once; <Label>Revoke</Label> stops the address. The tasks
  it made stay.
- The outward name of the server must be in `DUCKDOCK_ALLOWED_HOSTS`. DuckDock builds no tunnel.

Every delivery is checked before anything happens:

| Check | Refused with |
|---|---|
| The HMAC-SHA256 signature with the webhook's secret | 401 |
| For DuckDock's own form, the time is within five minutes | 401 |
| The delivery id was not accepted before | 409 |
| The body is at most 1 MB | 413 |
| The body is a JSON object | 400 |

Two forms are read:

| Form | Headers | Signed over |
|---|---|---|
| GitHub | `X-Hub-Signature-256: sha256=<hex>`, `X-GitHub-Delivery`, `X-GitHub-Event` | the body |
| DuckDock | `X-DuckDock-Signature: sha256=<hex>`, `X-DuckDock-Timestamp` (seconds), `X-DuckDock-Delivery` | `<timestamp>.<body>` |

For GitHub, set the content type to `application/json` and paste the secret. From your own script:

```sh title="Send one delivery"
body='{"issue":{"title":"Broken login"}}'
ts=$(date +%s)
sig=$(printf '%s.%s' "$ts" "$body" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/.* //')
curl -X POST "$URL" -H 'content-type: application/json' \
  -H "x-duckdock-signature: sha256=$sig" -H "x-duckdock-timestamp: $ts" -H "x-duckdock-delivery: $(uuidgen)" \
  --data "$body"
```

An accepted delivery answers 202, creates and starts the task, and raises the `service.event` task event with
the webhook's name as `trigger` and the delivery id as `key`, so [rules](./rules.md) decide what else happens.
The settings show the latest deliveries of each webhook, accepted and refused, with the task each one made.

| Command | Effect | What it does |
|---|---|---|
| `webhook.list` | read | The webhooks of a project with their address and latest deliveries; never the secret. |
| `webhook.save` | write | Make a webhook, or change one by id. A new one gets its own secret. |
| `webhook.secret` | read | The secret of a webhook, for a person who manages DuckDock. |
| `webhook.rotate` | write | Give a webhook a new secret. |
| `webhook.remove` | destructive | Revoke a webhook. |
