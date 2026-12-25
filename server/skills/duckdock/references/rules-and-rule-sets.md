# Rules (when an event, if conditions, run a command), sets of rules, holds, the decision log, schedules

## Rules and evidence

A **rule** says what DuckDock does by itself when something happens to a task: "when a task waits for a
person, if its criteria are met and it touches no sensitive place, accept it". A new project starts with one
protective set, **System problems**, on by default; every other rule is added by a person. Rules live in *Settings › Project settings › Automation*, under
*Rules*.

### What a rule is made of

| Part | What it is |
|---|---|
| *When* | The event: *A task is created*, *A task changes state*, *A task waits for a person*, *A step finishes*, *A pull request changes*, *Evidence goes outdated* and others. The full list, with the fields of each, is the command `rule.events`. |
| *If* | Conditions, written the way a condition step writes them, over the task's values (`{{task.status}}`, `{{task.delivers}}`, `{{task.score}}`, `{{gate.state}}`, `{{evidence.risk.data.files}}`) and the event's fields (`{{event.from}}`). With no conditions the rule always runs. |
| *Run* | One command with its input. Only commands that say a rule may run them are offered (`rule.commands`), plugin commands included. |
| *May decide for a person* | Accepting or merging a task is a person's decision. A rule runs such a command only when this is on. |

Rules run in their order. A rule runs its command as itself, so the task history, the feed and the decision log
say a rule did it and which one. A rule can be turned off without being removed.

A rule can act on how tasks end. When a task is accepted, returned, undone, fails or reaches done with no person
step, the event *A task gets its outcome* (`task.scored`) carries its outcome, returns, cost, agent and
`agent_first_time`: the per cent of that agent's tasks in the project accepted the first time over the last 30 days.
For example: when a task gets its outcome, if `{{event.agent_first_time}}` is less than 60, notify me. The task's own
score is `{{task.score}}`, `{{task.score.returns}}` and
`{{task.score.cost}}`. DuckDock ships no such rule.

The same events reach plugins, so a rule and a plugin hear one list.

### Sets of rules

A set is only data: rules made of the same events, conditions and commands a person can use. Under
*Sets of rules*, *Use here* copies the rules of a set into the project and turns them
on, signed with your name; rules copied from the same set before are replaced. A shipped set does not change:
*Copy* it to change its rules.

| Set | What it does |
|---|---|
| **Solo** | Assess the risk, and accept a task that meets its criteria and touches no sensitive place. |
| **Team** | Assess the risk, hold the decision while the criteria are unmet or the risk is high, accept small tasks with nothing to merge, and merge small ones whose check passed. |
| **Many projects** | Like Team, and assess the risk again when evidence goes outdated; it does not merge by itself. |
| **System problems** | On by default in a new project. When the same run error hits three tasks within an hour (`{{task.same_failures.60}}` greater than 2), or a connection refuses a key, a sign-in or billing, the tasks wait on one shared problem in *For me* and spend no attempts. It only pauses tasks and opens the problem: it never accepts, merges or spends. Turn it off or change the numbers like any rule. |
| **Make it a check** | When a review finding comes back in the same place, a lesson changes the same skill again, or the same kind of review remark comes in several pull requests, put a task in the backlog: an agent proposes a lint rule, a test or a check command that catches it by itself. |

"Small" in the shipped sets means at most 10 files and 400 changed lines. Change the numbers in your copy.

### Evidence

DuckDock keeps **evidence** about a task: results of a known kind, each passed or failed, with its data. The
kinds it ships are review findings, the project check, the goals of the task, the risk of the change and the
decisions a change breaks; a team
can add its own (`evidence.kind_save`), and a task agent or a plugin records results with `evidence.record`.
Every result is bound to the state of the task's working copy, so a later change to the code makes it
outdated. `evidence.of` shows a task's evidence.

**Risk** counts the files and lines a change touches and the **sensitive places** of the project it touches.
*Sensitive places*, under the rules, are path patterns such as `src/payments/**` with a level and
a reason; `*` matches within a folder, `**` at any depth. The shipped sets hold a decision when a task touches
a place of level `high`.

### Holds

A rule or a person can **hold** the decision on a task that waits for a person (`decision.hold`). A held task
cannot be accepted, except by a person who gives a reason. A hold put by a rule stands while that rule is on and
its conditions still pass; a hold put by a person stands until it is taken off (`decision.release`) or the
decision is made.

### The decision log

Every decision on a task is written down: who accepted, returned or undid it, or accepted despite the criteria,
why, and the evidence at that moment (`decision.log`). Before you turn a rule on, `rule.report` judges it over
the log of the last days: how many decisions it took itself, how many of the people's acceptances it would have
taken, and how many of those were later undone. The rules list shows the same line beside each rule.

The lead agent proposes a rule, a hold or its release as a draft; nothing changes until you say
yes.

## Schedules

A project has schedules. Each is a cron line in the time of the machine, the title and description of a task,
and a pipeline or none. When a schedule is due, DuckDock creates the task and starts it.

Because the task is created through the ordinary `task.create` command, everything a task has applies
unchanged: the choice of route, slots, guardrails and spending limits.

Schedules and starts by an event live in the project settings, under *Automation* ›
*Starts*. *When* offers *Every hour*, *Every day*,
*On weekdays*, *Once a week, on Monday*, *Custom (cron)* and
*On a service event*. *Run now* starts the task at once. The lead agent proposes a
schedule as a draft in this place; nothing is saved until you press *Save*.

### What a schedule holds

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

### The cron line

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

### When it fires

One timer sleeps until the earliest due time.

- The due time is counted from the later of the last run and the last save. A schedule that was off or edited
  does not fire for the time it missed.
- A run missed while DuckDock was off happens once at start.

### Commands

| Command | Effect | What it does |
|---|---|---|
| `trigger.list` | read | The schedules of a project, each with the time it fires next. |
| `trigger.save` | write | Make a schedule, or change one by id. |
| `trigger.fire` | write | Start the task of a schedule now, without waiting for its time. |
| `trigger.remove` | destructive | Delete a schedule. The tasks it already started stay. |

A walk-through is in Running on a schedule.

### A start by an event of a service

The same record can start tasks by what happens in a connected service instead of by the clock: a new issue,
a new pull request, a new commit in a branch, a new message in a channel. Give `connection` (the name of the
connection), `event` (one of the events its service describes) and `inputs` (the fields of that event, such
as the repository) instead of `cron`.

- DuckDock asks the service once a minute. Nothing has to reach DuckDock from outside, so it works on a
  laptop behind a router.
- The first check only remembers what is already there: nothing old starts a task.
- Every new thing starts one task. The title and the description take `{{event.path}}` from what happened:
  `Look at {{event.title}}`, `{{event.html_url}}`. In the form these are picked with *Insert value*.
  *Check now* asks the service at once.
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

A plugin's service brings its own events: see Write a plugin.

### Signed inbound webhooks

Asking once a minute needs nothing from outside. A DuckDock that its services can reach can also take events
they push. A project's webhooks live in its settings, under *Automation* › *Webhooks*.

- *Add webhook* takes a name, the title and description of the task (with `{{event.path}}` from
  the JSON sent, such as `{{event.issue.title}}`) and who does it: a pipeline, an agent, or the project's choice.
- Each webhook has its own address, `https://<your DuckDock>/hooks/<id>`, and its own secret.
  *Copy address* and *Copy secret* give them to paste into the service.
  *New secret* replaces the secret at once; *Revoke* stops the address. The tasks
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
the webhook's name as `trigger` and the delivery id as `key`, so rules decide what else happens.
The settings show the latest deliveries of each webhook, accepted and refused, with the task each one made.

| Command | Effect | What it does |
|---|---|---|
| `webhook.list` | read | The webhooks of a project with their address and latest deliveries; never the secret. |
| `webhook.save` | write | Make a webhook, or change one by id. A new one gets its own secret. |
| `webhook.secret` | read | The secret of a webhook, for a person who manages DuckDock. |
| `webhook.rotate` | write | Give a webhook a new secret. |
| `webhook.remove` | destructive | Revoke a webhook. |
