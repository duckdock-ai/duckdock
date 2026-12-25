---
title: Step types
description: Every step type a DuckDock pipeline can contain. Who performs it, what it does, its settings and its outcomes.
---

# Step types

A step type says who performs the step and with which outcomes it can end. The built-in types are listed
here; a [plugin](../guides/write-a-plugin.md) can add more through the same registry.

## At a glance

| Type | Performer | What it does | Outcomes |
|---|---|---|---|
| [`work`](#work) | agent | Changes code in the task's working copy. | `pass` |
| [`review`](#review) | agent, read only | Reads the change and gives a verdict. | `pass`, `changes` |
| [`decisions`](#decisions) | agent, read only | Checks the change against the project's documented decisions. | `pass`, `changes` |
| [`knowledge`](#knowledge) | agent, read only | Compares the project knowledge with what was done. | `pass` |
| [`check`](#check) | DuckDock | Runs the project's check command. | `pass`, `fail` |
| [`command`](#command) | DuckDock | Runs the command from the step settings. | `pass`, `fail` |
| [`model`](#model) | DuckDock | Model check: tries every order of events and shows where the code breaks its own rules. | `pass`, `fail` |
| [`sync`](#sync) | DuckDock | Brings what landed on the target into the branch and checks again. | `pass`, `conflict`, `fail` |
| [`merge`](#merge) | DuckDock | Merges the task into the base branch. | `pass`, `conflict`, `fail` |
| [`push`](#push) | DuckDock | Pushes the base branch to a remote. | `pass` |
| [`pull`](#pull) | DuckDock | Pushes the task branch and opens a pull request. | `pass` |
| [`checks`](#checks) | DuckDock | Waits for the checks of the pull request. | `pass`, `fail` |
| [`watch`](#watch) | DuckDock | Keeps the pull request healthy until it is merged or closed. | `pass`, `fix` |
| [`fresh`](#fresh) | DuckDock | Passes only when CI is green on a head that contains the current base. Checked by code. | `pass`, `stale` |
| [`refresh`](#refresh) | DuckDock | Merges the current base into the branch and waits for green CI on that head. | `pass`, `conflict`, `fail` |
| [`environment`](#environment) | DuckDock | Refreshes the project's environments. | `pass`, `fail` |
| [`service`](#service) | DuckDock | Does a ready action in a connected service. | `pass`, `fail` |
| [`request`](#request) | DuckDock | Sends a signed request to a connected service. | `pass` |
| [`own`](#own) | DuckDock | Runs one DuckDock command, as a button or a form would. | `pass` |
| [`wait`](#wait) | DuckDock | Holds the task for some minutes or until a time. | `pass` |
| [`condition`](#condition) | DuckDock | Compares values and goes on by yes or no. | `pass`, `no` |
| [`switch`](#switch) | DuckDock | Takes the first branch whose checks fit. | one per branch, `else` |
| [`call`](#call) | DuckDock | Runs another pipeline as a child task and waits for it. | `pass`, `fail` |
| [`each`](#each) | DuckDock | Runs another pipeline once per item of a list. | `pass`, `fail` |
| [`join`](#join) | DuckDock | Gathers the branches a fork started and passes their results on. | `pass`; `changes`, `conflict` by its settings |
| [`take`](#take) | DuckDock | Merges one branch chosen earlier into the task's working copy. | `pass`, `conflict` |
| [`human`](#human) | person | Waits for your decision. | `pass`, `changes` |

### Where an outcome leads

In a pipeline drawn as a simple chain, each outcome has a default direction. On the canvas you can draw the
line anywhere.

| Outcome | Default direction | Counts as |
|---|---|---|
| `pass` | The next step. | |
| `changes` from `review`, `decisions` or `join` | The author: the last step before it where an agent changed files. | A rework round. |
| `changes` from `human` | The first step of the pipeline. | |
| `fail` | The author. | A rework round and a failure. |
| `conflict` | The author. | A rework round. |
| `stale` from `fresh` | The author; draw it to a `refresh` step. | |

### Words used below

- **Proves** means the step counts as proof of the work. A pipeline cannot be published when a step that
  **needs proof** (`review`, `decisions`, `human`, `merge`) can be reached from code changes without a proving step in
  between.
- **Timed** means the step's policy can set a time limit per try.

## Steps an agent performs

### `work` {#work}

The agent changes code in the task's working copy. It is the only built-in type where an agent writes files,
which makes its agent the *author* that rework returns to.

*Who performs the step* is a named agent or <Label>The task's agent</Label> (`$task`). See
[Who works a step](./pipelines.md#who-works-a-step).

| Setting | Default | What it is |
|---|---|---|
| `output` | none | Data the agent must hand over at the end of the step, as named fields; later steps take it through *Insert value*. |
| `doubt` | `off` | The doubter check: the agent cannot hand in until a separate agent with an empty context has challenged the change and every remark is settled. See [Doubt before handing over](./review-and-acceptance.md#doubt-before-handing-over). |
| `marks` | `off` | Report marks: the report must answer what is not done, what changed on the way and what is not checked, with "nothing" when there is none. |
| `lessons` | `on` | *Lessons review*: after long work a separate review moves what the work taught into the project skills. It runs only while the DuckDock setting <Setting>learning</Setting> is on, and that is off by default. Turn the step setting off for small edits: they teach nothing, and the review costs tokens. See [Lessons from finished work](./skills-and-plugins.md#lessons-from-finished-work). |

- **Outcomes:** `pass`.
- **Timed.**
- When the work ends, DuckDock looks at the lines the task added relative to the base branch. On a comment in
  the code it returns the work to the same worker with the list of places, up to two times, then stops the task
  for a person.

### `review` {#review}

The agent only reads and gives a verdict: done, or remarks. The write tool is rejected by a rule, and writing
from the shell is closed by isolation.

- **Outcomes:** `pass`; `changes` returns the work to the author as a rework round.
- **Timed. Needs proof.**

### `decisions` {#decisions}

The agent only reads, and judges the change against what the project has decided, not how well it is written.
The decisions are the confirmed Knowledge pages and the decision files of the repository. A page an agent
wrote counts only after a person confirms it. DuckDock reads the files as they are on the base branch, so a
change cannot rewrite the decision it is checked against. For each decision the change breaks, the agent
names it, the file and lines, why, and a severity: blocker, major or minor. DuckDock refuses a finding that
names no decision the agent was given.

The result is evidence of the kind `decisions`. A clean result lists the decisions that were checked. A project
without decisions passes with "none recorded" and spends no model run. To hold your decision while one is
broken, give the person step the criterion `{{evidence.decisions.open}}` equals `0` and turn holding on. See
[Decisions the change breaks](./review-and-acceptance.md#decisions-the-change-breaks).

| Setting | Default | What it does |
|---|---|---|
| `decision_pages` | `decision`, `standard`, `gotcha`, `note` | The kinds of confirmed Knowledge pages that count as decisions, one per line. |
| `decision_files` | `AGENTS.md`, `CLAUDE.md`, `docs/adr/*.md`, `doc/adr/*.md` | Path patterns of the repository that hold decisions, one per line. |

- **Outcomes:** `pass`; `changes` returns the work to the author as a rework round, or goes wherever you draw it.
  The shipped templates draw both outcomes to the person.
- **Timed. Needs proof.**

### `knowledge` {#knowledge}

The agent reads the task's changes and proposes changes to the project knowledge: fix what went out of date,
record a new decision. It does not touch files. The proposals become knowledge when the task is accepted. See
[Knowledge](./knowledge.md#knowledge-travels-with-the-task).

- **Outcomes:** `pass`.
- **Timed.**

## Steps DuckDock performs

### `check` {#check}

DuckDock runs the check command from the project settings in the task's working copy.

- **Outcomes:** `pass`; `fail` returns the task to the author with the output of the command.
- **Timed. Proves.** Without a time limit in the policy, the command has ten minutes.
- After the check has failed more than twice on a task, the task stops and waits for a person instead of
  going back again.
- In a project without a check command the step is skipped, and the pipeline's drawing leaves it out.

A pipeline saved as a list of agent steps gets this step after every step where an agent changes files.

### `command` {#command}

DuckDock runs your command in the task's working copy. Exit code 0 goes on; anything else returns the task to
its author with the output.

| Setting | Required | What it is |
|---|---|---|
| `command` | yes | The command to run, for example `bun test`. |

- **Outcomes:** `pass`, `fail`.
- **Timed. Proves.**

### `model` {#model}

The model check. It tries every order of events and shows where the code breaks its own rules. Needs Java.

A test checks the cases someone thought of. A model check walks every order of events of a small model of
the code and finds the shortest path to a broken rule. An agent writes the models (TLA+ specifications, each
described by a `.model.json` file with its rules in plain sentences and the code files it covers); the
built-in skill `model-check` tells it how.

| Setting | Required | What it is |
|---|---|---|
| `folder` | yes | *Folder of models*: a path in the repository. Every `.model.json` file in it is checked. |

- **Outcomes:** `pass` when the rules hold. `fail` returns the task to its author with the shortest path to
  the break, step by step. It also fails when code a model covers changed and nobody confirmed the model still
  matches it.
- **Timed. Proves.**
- After the check you see a chart of the model's states, with the broken rules marked. The *Project review*
  tab shows the charts of the whole repository.
- Java 11 or newer must be on the machine (`JAVA_HOME` or `PATH`). The checker program is installed from the
  step's panel with one button, into DuckDock's own folder, verified against a checksum. Without them the
  step does not fail: it waits for a person and says what is missing.

### `sync` {#sync}

Two tasks can change the same files side by side. When one of them lands, the other was checked against a
base that no longer exists. The sync step closes that gap before the person decides, so they never see work
that conflicts with what already landed.

1. DuckDock finds the branch the task will go into: the target of the merge step ahead, else the base branch.
2. If the task branch already holds it, the step passes at once.
3. Otherwise DuckDock merges it into the task branch in the task's working copy and runs the project check
   again.

- **Outcomes:** `pass`; `conflict` returns the task to its author with the conflicting files and the title and
  summary of each task that landed on them (read from the `DuckDock-Task` trailer of its merge); `fail` returns
  it when the check fails after the target was brought in.
- The route of one agent has it before the person: work, check, sync, your decision, merge. The shipped
  template "Three reviewers" has it after the remarks.
- When another task lands on files this task also changed, the task gets the event `base.moved`. The shipped
  rule set `keep_fresh` sends a task that waits for your decision back to this step then, unless you have it
  open.

### `merge` {#merge}

DuckDock merges the task's branch into the chosen branch, without switching your own working copy. By default
it first brings the target into the task's branch and repeats the project check. A project's tasks merge one
at a time, in order.

| Setting | Default | What it is |
|---|---|---|
| `into` | the base branch | The branch the work goes into. |
| `merge_method` | `merge` | `merge` (a merge commit), `squash` (one commit with all the work), `rebase` (the task's commits one by one on top) or `fast-forward` (only when the target has not moved on). |
| `merge_title`, `merge_body` | `Merge <branch>: <task>` | The commit title and text; [values](./expressions.md) can be inserted, such as `{{report}}`. |
| `merge_sync` | `on` | Bring the target in and run the project check first, so what is merged was checked. |
| `merge_cleanup` | `off` | Remove the task's working copy and branch afterwards, only when nothing unsaved is left in it. |
| `merge_through` | `branch` | `branch`: DuckDock merges the branch itself. `pull`: the service merges the task's open pull request at exactly the head the task checked (`merge`, `squash` or `rebase`); a push from elsewhere makes the service refuse, and the task waits for you. |

- **Outcomes:** `pass`; `conflict` returns the task to its author; `fail` returns it when the check no longer
  passes after the target was brought in.
- **Needs proof.**
- If your own checkout stands on the target and has changes that overlap, git refuses and the step waits for
  you with the reason; your changes are not touched.
- The result (target, method, commits, files) shows under the task's branch and is what `task.undo` reverses.

### `push` {#push}

DuckDock runs `git push` of the base branch.

| Setting | Required | What it is |
|---|---|---|
| `remote` | no | Name of the remote. Empty means `origin`. |

- **Outcomes:** `pass`. If the push fails, the task waits for you.

### `pull` {#pull}

DuckDock pushes the task branch and opens a pull request through the `gh` program. If one is already open, the
branch is only updated.

| Setting | Required | What it is |
|---|---|---|
| `remote` | no | Name of the remote. Empty means `origin`. |
| `into` | no | The branch the request targets. Empty means the base branch. |
| `pull_title` | no | The title; values can be inserted. Empty means the task's title. |
| `pull_body` | no | The description. Empty means the task's description; `{{report}}` fits well. |
| `pull_draft` | no | `on` opens the request as a draft. |
| `pull_branch` | no | The branch the request comes from, such as `chore/release-{{task.inputs.version}}`. Empty: the task branch. |

- **Outcomes:** `pass`. If `gh` is not found, the push fails or the request cannot be opened, the task waits
  for you.

### `checks` {#checks}

DuckDock reads the checks of the task's pull request on the exact commit the task pushed, through the
GitHub connection of the task's author. By default it waits only for the checks the target branch requires
(branch protection and rulesets together): an optional check that fails is listed in the history but does not
fail the task.

| Setting | Default | What it is |
|---|---|---|
| `checks_scope` | `required` | `required`: the checks the branch rules require; `all`: every check of the commit. |
| `checks_without_rules` | `all` | When the target branch requires no checks: `all` waits for every check and says so; `hold` stops and asks you. |

- **Outcomes:** `pass` when every check it waits for has passed or was skipped; `fail` returns the task to
  the worker with the list of failed required checks and their links.
- **Timed. Proves.**
- A required check that has not started yet keeps the step waiting: it never passes before the check exists.
  Check runs and statuses are read across all their pages.
- If the pull request's head is not the commit the task made, someone pushed outside the task: the step stops
  and says which commits differ.
- While a check is running or missing the task is parked without a slot and read again half a minute later.
  Past the step's time limit, an hour unless set, it waits for a person with what it still waits for.

### `watch` {#watch}

DuckDock watches the task's pull request while it is open. The task waits without a slot and spends no tokens
until something changes on the request.

| What changed | What the step does |
|---|---|
| A check failed | Reads the end of its log. A log that shows one of the flaky causes gets the check re-run; any other failure goes to the worker with the log (`fix`). |
| A person who can write to the repository left a remark | The remark goes to the worker, who fixes it and answers in the thread. The answer is posted after the push, and the thread is resolved only when a fix was pushed. Remarks from others stay for you. |
| The request conflicts with its base | DuckDock merges the base into the branch in the task's working copy. A clean merge is pushed; conflicts go to the worker; conflicts in protected files stay yours. Never a force-push. |
| The request was merged or closed, or the time is up | The step ends (`pass`). |

| Setting | Default | What it is |
|---|---|---|
| `watch_days` | `7` | How long to watch. |
| `watch_pushes` | `3` | Fixes per problem; after that the problem is handed to you with what was tried. |
| `watch_protected` | `.github/**`, `CODEOWNERS`, `AGENTS.md`, `CLAUDE.md`, `.claude/**`, hooks, secret-shaped names | Path patterns, one per line, that change only with your word. |
| `watch_to_person` | redesign, security, design debate | Lines of `reason \| comment or check \| pattern`. A match goes to you, not to the worker. |
| `watch_flaky` | timeouts, connection resets, runner shutdowns and the like | Patterns that make a failed check worth a re-run. |
| `watch_never` | | Commands the worker must not run while watching, one per line: a program, its words, `-flags` and `"text"` inside an argument. They are added to the ones always refused: merge, approve, auto-merge and force-push. |
| `watch_repeats` | `2` | In how many pull requests a remark of one kind must come before the event `review.repeated`. |
| `watch_until` | `merged` | `merged`: watch until the request is merged or closed. `green`: end (`pass`) once the checks are green on the head and nothing waits for a fix or for you, so that `refresh`, `fresh` and `merge` can follow. While it waits it stays at the step without a slot and reads the request every half minute. |

- **Outcomes:** `pass` when the watch ends; `fix` returns the task to the worker with what to fix.
- While the watch runs, the refused commands and the protected files are deny rules of the task under *Settings → Permissions*; they are revoked when the watch ends.
- Every reaction is a line in the task history. The task card shows *Watching #N · checks · threads open*.
- *For me* lists the request when the watch hands you a problem and when it is green and waits for your merge.

Both hosting steps and the watch are shown at work in
[A pipeline through a pull request and CI](../guides/pull-request-and-ci.md).

### `fresh` {#fresh}

*Green on fresh base* is a gate checked by code, not by an agent. Put it right before the person's decision or
the merge. DuckDock fetches the pull request's target branch and passes only when all three hold:

- the head of the pull request is the commit the task made;
- that head contains the current head of the target;
- its CI checks are green, read as the [`checks`](#checks) step reads them.

It changes nothing. Otherwise it goes out by `stale` with the reason, such as "the base moved ahead and the
branch head does not contain it". Draw `stale` to a [`refresh`](#refresh) step, which merges the base and waits
for CI again.

| Setting | Default | What it is |
|---|---|---|
| `checks_scope` | `required` | As for `checks`. |
| `checks_without_rules` | `all` | As for `checks`. |

- **Outcomes:** `pass`, `stale`.
- Both `fresh` and `refresh` record the evidence `fresh` with the head and the base they saw. A person step's
  criteria can require `{{evidence.fresh.status}}` equals `passed`. The evidence becomes outdated when the
  branch changes.

### `refresh` {#refresh}

A pull request whose checks went green some days ago was checked against the base of that day. Other pull
requests merged since may break it, and its green checks say nothing about that. The refresh step closes this
gap before a merge.

1. DuckDock reads the pull request's target branch from the host and fetches its current head.
2. If the task branch does not contain it yet, DuckDock merges it into the branch in the task's working copy
   and pushes the result to the pull request, never with force. Conflicts go to the worker (`conflict`), with
   the merge left in progress; conflicts in protected files stay yours.
3. Then it waits for the checks on the new head, exactly as the [`checks`](#checks) step does.
4. Each time it reads the checks it fetches the target again. If the target moved meanwhile, it merges it again
   and waits for the checks of that head.

| Setting | Default | What it is |
|---|---|---|
| `checks_scope` | `required` | As for `checks`. |
| `checks_without_rules` | `all` | As for `checks`. |

- **Outcomes:** `pass` only when the checks are green on a head that contains the current target; `conflict`
  returns the task to the worker with the conflicting files; `fail` returns it with the failed checks.
- **Timed. Proves.** The time limit, an hour unless set, counts from the moment the step started.
- Route `conflict` to another step to give conflicts to a different agent.
- While it waits for CI the task stays at the step without a slot and without new lines in its history. The
  checks are read again half a minute later.

### `environment` {#environment}

DuckDock runs the refresh command of the project's environments and waits until they answer. It goes after
the merge.

- **Outcomes:** `pass`; `fail` returns the task to its author with the command's output.
- In a project without environments the step is passed by.

See [Environments](./environments.md).

### `service` {#service}

DuckDock does a ready action in a connected service. You pick the connection, then one of the actions that
service has, and fill in the fields of that action; the key comes from the connection. A step names a
shared connection, or "the task author's" connection of a service (`@author:github`): then the author's own
connection is used, or the shared one when they have none.

| Setting | Required | What it is |
|---|---|---|
| `connection` | yes | A shared service connection, or `@author:<service>` for the task author's own. |
| `action` | yes | The action of that service. Its fields follow. |

| Service | Actions |
|---|---|
| GitHub | Comment on an issue or pull request, create, read or close an issue, add a label, open or merge a pull request, run a workflow, run a workflow and wait for its result, create a release |
| GitLab | Run a pipeline, run a pipeline and wait for its result, create an issue, comment on an issue or a merge request, open a merge request |
| Linear | Comment on an issue, create an issue |
| Jira | Comment on an issue, create or read an issue, move an issue to another status |
| Notion | Comment on a page |
| Slack | Message to a channel, reply in a thread, add a reaction, set the channel topic |
| Discord | Message to a channel, start a thread from a message, add a reaction |
| Telegram | Message to a chat |
| Microsoft 365 | Excel: read, write or clear cells, add a sheet, add rows, read rows and columns. OneDrive: read, share, rename, move, copy or delete a file, make a folder, list a folder |

Figma, Sentry, Vercel, Cloudflare and Stripe have a connection but no ready actions yet: reach them with the
[`request`](#request) step. A plugin can add services and actions: see [Write a plugin](../guides/write-a-plugin.md#a-service).

Every field takes [values](./expressions.md): `{{task.id}}`, `{{task.title}}`, `{{task.description}}`, `{{task.branch}}`, `{{report}}`
(what the agent reported) and `{{previous}}` (the result of the step before).

`{{step.Step name.field}}` takes one field of what a service answered at an earlier step of the same run:
`{{step.Open the issue.number}}`, `{{step.Open the issue.user.login}}`, `{{step.Open the issue.labels.0.name}}`.
Without a field, `{{step.Step name}}` is the result line of that step. A step or a field that is not there
gives an empty text.

None of this is typed by hand: **Insert value** under a field lists the task values and, for every earlier step,
the fields of its latest answer with a sample of each. The fields of a step are known once it has run or has
been tried.

- **Outcomes:** `pass` when the service agrees, and its answer gets into the task report.
- If the service refuses, or a required field is empty, the task waits for you with the reason.
- Repositories, workflows, branches and channels are picked from the lists the service gives; any field can
  also be typed in by hand.
- **Run and wait** starts the workflow or pipeline and holds the task, without holding an agent, until the run
  ends: `pass` when it succeeds, `fail` (back to the author, with a link to the run) when it does not. The
  time limit of the step is how long it waits; an hour when none is set.
- A service without ready actions is reached with the `request` step.
- **Try the step** in the step's panel sends what the step would send, right now, and shows the request and
  the answer. See [Trying a step](./pipeline-editor.md#trying-a-step).

### `request` {#request}

DuckDock sends a connected service a request signed with the stored key: create an issue, post to a channel,
start a build.

| Setting | Required | What it is |
|---|---|---|
| `connection` | yes | A shared service connection, or `@author:<service>` for the task author's own. |
| `method` | no | The HTTP method. Empty means `GET`. |
| `path` | yes | A path on the service, starting with `/`. |
| `body` | no | The request body, JSON. |

`{{task.id}}`, `{{task.title}}`, `{{task.description}}`, `{{task.branch}}`, `{{report}}` (what the agent reported)
and `{{previous}}` (the result of the step before) are filled in inside the path and the body.

- **Outcomes:** `pass` on a 2xx answer, which also gets into the task report.
- If the service refuses, the task waits for you. It is not returned to the author, because there is nothing
  to fix in the code.

### `wait` {#wait}

The task waits a set time and goes on by itself. It holds no slot while it waits, and the wake-up time is
stored in the database, so the waiting survives a restart.

| Setting | Required | What it is |
|---|---|---|
| `minutes` | one of the two | How long to wait, up to 10080 (seven days). |
| `until` | one of the two | A date and time to wait until, like `2026-12-31T09:00`, or a value of the task, its form or an earlier step. |

- **Outcomes:** `pass`.

### `own` {#own}

The step runs one DuckDock command: what a button or a form does, such as creating a task, changing a
property or archiving. Pick the command, then fill in its fields; a field that names a DuckDock object (a
project, a pipeline, an agent) is picked from a list, and *This task's project* is the default for a project.

| Setting | Required | What it is |
|---|---|---|
| `run` | yes | The command. Its fields follow. |

- **Outcomes:** `pass`.
- A command that removes something may stand only right after a person's step.

## Steps that route by data {#steps-that-route-by-data}

These steps are performed by DuckDock, change no files and hold no slot while they decide or wait.

### `condition` {#condition}

Compares values and sends the task along `pass` (yes) or `no`.

| Setting | Required | What it is |
|---|---|---|
| `checks` | yes | Rows of *value*, *comparison*, *against*. Both sides take [values](./expressions.md) of the task, its start form and earlier steps. |
| `combine` | no | `all` (every check must hold, the default) or `any`. |

The comparisons: equals, does not equal, contains, does not contain, is empty, is not empty, greater than,
less than, matches the pattern.

### `switch` {#switch}

Checks its branches in order and sends the task along the first whose checks fit; when none fits, along
`else` (*otherwise*).

| Setting | Required | What it is |
|---|---|---|
| `cases` | yes | The branches. Each is a way out of the step with its own checks, written like those of a condition. |

### `call` {#call}

Creates a task on another pipeline, hands it the values of that pipeline's start form and waits until it
reaches the end. Its result is the output of the step.

| Setting | Required | What it is |
|---|---|---|
| `flow` | yes | The pipeline to call. The fields of its start form follow. |

- **Outcomes:** `pass` when the child task finishes; `fail` when it stops.

### `each` {#each}

Takes a list and creates a task on the chosen pipeline for every item, waits for all of them and collects
their results. The tasks run side by side as far as the slots allow.

| Setting | Required | What it is |
|---|---|---|
| `flow` | yes | The pipeline to run per item. |
| `list` | yes | A list from the start form (`{{task.inputs.platforms}}`), a step output that is a JSON list, or text separated by commas or one item per line. |
| `item` | yes | The start form field of the called pipeline that gets the item. |

- **Outcomes:** `pass` when every child finishes; `fail` when any stops.

### `join` {#join}

Where the branches of a fork meet. See [Branches that run at the same time](./pipelines.md#branches).

| Setting | Required | What it is |
|---|---|---|
| `wait` | no | `all` (the default) or `first`: the first branch to arrive; the others are stopped. |
| `gather` | no | `list` (the default): the branches in order; `fields`: every field of their outputs as a list of values. |
| `blind` | no | `on`: shuffle the branches and label them A, B, C, without step or agent names. |
| `returns` | no | `on`: a branch that arrived by a returning outcome sends the work back with all the remarks. |
| `files` | no | `apart` (the default): changes stay in the branches' git branches; `together`: merge them into the task. |
| `ask` | no | A text for the next ducks, before the joined results; values can be inserted. |

- **Output:** `arrived`, `skipped`, `failed`, `text` (the joined results, which the next agent also gets),
  `branches` (label, state, text, output, and outside blind mode the step, the child task and its spend),
  and with `gather: fields` also `fields`.
- **Outcomes:** `pass`; `changes` with `returns: on`; `conflict` with `files: together`.
- A join reached without a fork, for example from either side of a condition, passes at once with the one
  branch that came.
- A join cannot be turned off.

### `take` {#take}

Merges one branch into the task's working copy: a branch a join kept with `files: apart`, chosen later.

| Setting | Required | What it is |
|---|---|---|
| `take` | yes | The label of a branch in an earlier join (A, B…) or the name of a git branch; values can be inserted, such as `{{step.Votes.fields.choice.0}}`. |

- **Outcomes:** `pass`; `conflict` when the branch does not merge.

## Steps a person performs

### `human` {#human}

The task waits for you: accept it, or return it with a comment.

| Setting | Required | What it is |
|---|---|---|
| `decider` | no | Who decides: empty for anyone in the project, `role:<role id>` for the people of a role, `person:<person id>` for one person. Only they, and the people who manage DuckDock, accept or return the task here, and it waits in their <Label>For me</Label>. A rule decides only a step left to anyone. The route line of the pipeline, the step card and the route of a task name who it is. |
| `form` | no | A decision form: fields the person fills in when accepting, which later steps read. |
| `accept` | no | The name of the accepting button. Empty: <Label>Apply changes</Label> when a merge follows, <Label>Accept result</Label> when the task has no branch, otherwise <Label>Accept</Label>. |
| `back` | no | The name of the returning button. Empty: <Label>Return with a remark</Label>. |
| `criteria` | no | The decision criteria: checks over the evidence and the task's values, such as `{{evidence.check.status}}` equals `passed`, that must hold to accept. Without the evidence a criterion is not met. |
| `criteria_combine` | no | `all` (the default): every criterion must hold; `any`: one is enough. |
| `criteria_block` | no | `on`: the task cannot be accepted while the criteria do not hold, unless a person accepts anyway and gives a reason. |
| `kept_branch` | no | `snapshot`: when nothing is delivered after this step, accepting removes the task branch and keeps a snapshot of the work for 30 days (`snapshot.restore` brings it back). `keep`, the default, leaves the branch. |

- **Outcomes:** `pass`; `changes` sends the task back to the first step.
- **Needs proof.**
- A person step takes no slot.

A task given to one agent ends with this step, and with a merge after it when the agent changes files. See
[Agents and routes](./agents-and-routes.md#no-pipeline-by-default).

## Common to every step

Any step can carry, besides the settings of its type:

- a **name** shown on the canvas and in the task;
- an **agent**, for the types an agent performs;
- **skills** the agent gets on this step;
- a **status**: the board column while the task is here;
- a **policy** for failures and time, and **limits** that narrow what the step may reach. Both are described
  in [Pipelines](./pipelines.md#when-a-step-fails).
