# Pipelines, every step type and its settings, outcomes and where they lead, values in settings

## Step types as declared

What every built-in step type does, who performs it, its outcomes and the meaning, choices and default of each setting. list_workflow gives the same for the step types of this DuckDock, plugins included.

```text
work: An agent changes code in the task's working copy; it is the author that rework returns to. performed by agent; outcomes: pass → next; records evidence: goals
  settings:
  - output: Named fields the agent must hand over at the end; later steps read them.
  - doubt (on | off; default off): on: a separate agent with an empty context challenges the change before the agent may hand in.
  - marks (on | off; default off): on: the report must say what is not done, what changed on the way and what is not checked.
  - lessons (on | off; default on): After long work a separate review moves what it taught into the project skills; off for small edits.
review: An agent reads the change and gives a verdict: pass, or changes back to the author. performed by agent (read-only); outcomes: pass → next, changes → author (counts as a rework round); records evidence: review; needs proof before it
decisions: An agent checks the change against the project's documented decisions (confirmed Knowledge pages and the decision files of the repository) and names each one it breaks, with the file, the lines and why; it passes when it breaks none. A project without decisions passes with no decisions recorded and no model run. performed by agent (read-only); outcomes: pass → next, changes → author (counts as a rework round); records evidence: decisions; needs proof before it
  settings:
  - decision_pages (default decision, standard, gotcha, note): The kinds of confirmed Knowledge pages that count as decisions, one per line. A page an agent wrote counts only once a person confirmed it.
  - decision_files (default AGENTS.md, CLAUDE.md, docs/adr/*.md, doc/adr/*.md): The files of the repository that hold decisions, as path patterns, one per line, read as of the base branch so a change cannot rewrite the decision it is checked against.
knowledge: An agent compares the project knowledge with what was done and proposes updates that land when the task is accepted. performed by agent (read-only); outcomes: pass → next
check: DuckDock runs the project's check command in the working copy; a failure goes back to the author. performed by dock; outcomes: pass → next, fail → author (counts as a rework round); records evidence: check; proves the work
human: The task waits for a person to accept it or return it with a remark. performed by human; outcomes: pass → next, changes → start; needs proof before it
  settings:
  - decider: Who decides at this step: empty for anyone in the project, role:<role id> for the people of a role, person:<person id> for one person. Only they accept or return the task here, and it waits in their For me.
  - form: A decision form: fields the person fills in when accepting, which later steps read.
  - accept: The name of the accepting button.
  - back: The name of the returning button.
  - criteria: The decision criteria: checks over the evidence and the task's values, such as {{evidence.check.status}} equals passed, that must hold to accept; without the evidence a criterion is not met.
  - criteria_combine (all | any; default all): Whether every criterion must hold or any one.
  - criteria_block (on | off; default off): on: the task cannot be accepted while the criteria do not hold, unless a person accepts anyway with a reason.
  - kept_branch (keep | snapshot; default keep): snapshot: when nothing is delivered after this step, accepting removes the task branch and keeps a snapshot of the work for 30 days; keep leaves the branch.
command: DuckDock runs the given command in the working copy; exit code 0 goes on. performed by dock; outcomes: pass → next, fail → author (counts as a rework round); proves the work
  settings:
  - command (required): The command to run, for example bun test.
model: A model check: tries every order of events of the TLA+ models and shows where the code breaks its own rules. performed by dock; outcomes: pass → next, fail → author (counts as a rework round); proves the work
  settings:
  - folder (required): The repository folder whose .model.json files are checked.
environment: DuckDock refreshes the project's environments and waits until they answer. performed by dock; outcomes: pass → next, fail → author (counts as a rework round)
sync: DuckDock brings the branch the task will merge into into the task branch; when that branch moved, it runs the project check again. A conflict or a red check goes back to the author with the files and the tasks that landed on them. performed by dock; outcomes: pass → next, conflict → author (counts as a rework round), fail → author (counts as a rework round)
merge: DuckDock merges the task branch into the target branch, after bringing the target in and checking again. performed by dock; outcomes: pass → next, conflict → author (counts as a rework round), fail → author (counts as a rework round); needs proof before it
  settings:
  - into: The branch the work goes into; empty means the base branch.
  - merge_method (merge | squash | rebase | ff; default merge): How the branch goes in: a merge commit, one squashed commit, the commits rebased one by one, or fast-forward only.
  - merge_title: The commit title; values such as {{report}} can be inserted.
  - merge_body: The commit text; values can be inserted.
  - merge_sync (on | off; default on): Bring the target into the task branch and run the project check again before merging.
  - merge_through (branch | pull; default branch): branch: DuckDock merges the branch itself; pull: the service merges the task's open pull request, and only at the exact head the task checked, so a push from elsewhere stops it.
  - merge_cleanup (on | off; default off): Remove the working copy and the branch after the merge, when nothing unsaved is left.
wait: The task waits some minutes or until a time, holding no slot, and goes on by itself. performed by dock; outcomes: pass → next
  settings:
  - minutes: How long to wait, up to seven days.
  - until: A date and time to wait until, or a value of the task.
push: DuckDock pushes the base branch to a remote. performed by dock; outcomes: pass → next
  settings:
  - remote: The git remote; empty means origin.
pull: DuckDock pushes the task branch and opens a pull request, or updates the open one; when the task author may not write to a GitHub repository, the branch goes to their fork and the pull request comes from it. performed by dock; outcomes: pass → next
  settings:
  - remote: The git remote; empty means origin.
  - into: The branch the pull request targets; empty means the base branch.
  - pull_title: The pull request title; empty means the task title.
  - pull_body: The pull request description; empty means the task description.
  - pull_branch: The branch the pull request comes from, such as chore/release-{{task.inputs.version}}; empty means the task branch.
  - pull_draft (on | off; default off): on: open the pull request as a draft.
watch: DuckDock keeps the open pull request healthy until it is merged, closed or the days run out: re-runs flaky checks, sends failures and remarks to the worker, merges the base in; it never merges, approves or force-pushes. performed by dock; outcomes: pass → next, fix → author (counts as a rework round)
  settings:
  - watch_days (default 7): How many days to watch the pull request.
  - watch_pushes (default 3): Fixes per problem; after that the problem goes to a person with what was tried.
  - watch_protected (default .github/**, CODEOWNERS, **/CODEOWNERS, AGENTS.md, **/AGENTS.md, CLAUDE.md, **/CLAUDE.md, .claude/**, **/.claude/**, .githooks/**, .husky/**, **/.git/hooks/**, .env, .env.*, **/.env, **/.env.*, **/*.pem, **/*.key, **/*.p12, **/id_rsa*, **/id_ed25519*, **/*secret*, **/*credential*, **/.npmrc, **/.netrc): Path patterns, one per line, that change only with a person's word; the watch never touches them.
  - watch_to_person (default redesign | comment | \b(redesign|re-?architect|rethink|different approach|start over)\b, security | comment | \b(security|vulnerab|CVE-\d|injection|XSS|CSRF|leaks? (a )?secret), security | check | \b(codeql|security|secret scanning|dependency review)\b, design debate | comment | \b(I disagree|not convinced|let'?s discuss|debatable|trade-?offs?)\b): Lines of "reason | comment or check | pattern"; a match goes to a person, not to the worker.
  - watch_flaky (default ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN, socket hang up, \b(502|503|504) (Bad Gateway|Service Unavailable|Gateway Time-?out), API rate limit|rate limit exceeded, The runner has received a shutdown signal, lost communication with the server, Could not resolve host, TLS handshake timeout, No space left on device): Patterns in a failed check's log that make it worth a re-run instead of a fix.
  - watch_never: Commands the worker must not run while watching, one per line, added to merge, approve, auto-merge and force-push.
  - watch_until (merged | green; default merged): merged: watch until the pull request is merged or closed; green: go on once the checks are green on the head and nothing waits for a fix, so that later steps can refresh and merge it.
  - watch_repeats (default 2): In how many pull requests a remark of one kind must come before the event review.repeated.
checks: DuckDock waits for the CI checks of the task's pull request on the exact commit the task pushed; by default only the checks the branch rules require, so an optional check that fails does not fail the task; a required failure goes back to the worker. performed by dock; outcomes: pass → next, fail → author (counts as a rework round); proves the work
  settings:
  - checks_scope (required | all; default required): required: wait for the checks the branch protection and rulesets of the target branch require; all: every check of the commit.
  - checks_without_rules (all | hold; default all): When the target branch requires no checks: all waits for every check; hold stops and asks the person.
refresh: DuckDock merges the current target branch into the task branch, pushes it to the pull request and waits for the CI checks on that new head; it passes only when the checks are green on a head that contains the current target, and merges again when the target moves meanwhile. A conflict goes back to the worker with the files; a required failure goes back to the worker. performed by dock; outcomes: pass → next, conflict → author (counts as a rework round), fail → author (counts as a rework round); records evidence: fresh; proves the work
  settings:
  - checks_scope (required | all; default required): required: wait for the checks the branch protection and rulesets of the target branch require; all: every check of the commit.
  - checks_without_rules (all | hold; default all): When the target branch requires no checks: all waits for every check; hold stops and asks the person.
fresh: A gate checked by code before a merge: DuckDock fetches the target branch and passes only when the pull request head is the commit the task made, contains the current target, and its CI checks are green. It changes nothing; otherwise it goes out by stale, which should lead to a refresh step. performed by dock; outcomes: pass → next, stale → author (counts as a rework round); records evidence: fresh
  settings:
  - checks_scope (required | all; default required): required: wait for the checks the branch protection and rulesets of the target branch require; all: every check of the commit.
  - checks_without_rules (all | hold; default all): When the target branch requires no checks: all waits for every check; hold stops and asks the person.
service: DuckDock does a ready action in a connected service, such as a comment, an issue or a workflow run. performed by dock; outcomes: pass → next, fail → author (counts as a rework round)
  settings:
  - connection (required): A shared service connection, or @author:<service> for the task author's own.
  - action (required): The action of that service; its fields follow.
own: DuckDock runs one of its own commands, as a button or a form would. performed by dock; outcomes: pass → next
  settings:
  - run (required): The command to run; its fields follow.
request: DuckDock sends a connected service a request signed with its stored key. performed by dock; outcomes: pass → next
  settings:
  - connection (required): A shared service connection, or @author:<service> for the task author's own.
  - method: The HTTP method; empty means GET.
  - path (required): A path on the service, starting with /.
  - body: The request body, JSON.
call: DuckDock runs another pipeline as a child task and waits for it. performed by dock; outcomes: pass → next, fail → author (counts as a rework round)
  settings:
  - flow (required): The pipeline to call; the fields of its start form follow.
each: DuckDock runs another pipeline once per item of a list and waits for all of them. performed by dock; outcomes: pass → next, fail → author (counts as a rework round)
  settings:
  - flow (required): The pipeline to run per item.
  - list (required): The list: a start form list, a JSON list from a step, or text by commas or lines.
  - item (required): The start form field of the called pipeline that gets the item.
condition: DuckDock compares values and goes on by pass (yes) or no. performed by dock; outcomes: pass → next, no → next
  settings:
  - checks (required): Rows of value, comparison, against, over the task, its start form and earlier steps.
  - combine (all | any; default all): Whether every check must hold or any one.
join: Where the branches of a fork meet: a list in next starts the branches, and the join gathers their results and passes them on. performed by dock; outcomes: pass → next, changes → author (counts as a rework round; only when returns is on), conflict → author (counts as a rework round; only when files is together)
  settings:
  - wait (all | first; default all): Wait for all branches, or go on with the first to arrive and stop the others.
  - gather (list | fields; default list): Pass the branches on as a list in order, or by fields: every output field becomes the list of the branches' values.
  - blind (off | on; default off): on: shuffle the branches and label them A, B, C without step or agent names, so the next steps judge them blind.
  - returns (off | on; default off): on: when a branch arrives by a returning outcome (a reviewer asked for changes), send the work back to the author with all the remarks.
  - files (apart | together; default apart): apart: changes stay in the branches' git branches for a later take step; together: merge them all into the task, with the outcome conflict when they clash.
  - ask: A text for the next steps, placed before the joined results.
take: DuckDock merges one branch a join kept apart, chosen later, into the task's working copy. performed by dock; outcomes: pass → next, conflict → author (counts as a rework round)
  settings:
  - take (required): The label of a branch of an earlier join (A, B…) or a git branch name.
switch: DuckDock takes the first branch whose checks fit, otherwise else. performed by dock; outcomes: else → next
  settings:
  - cases (required): The branches, each a way out with its own checks.
```

## Pipelines

A pipeline is a graph of steps. Each step has a type: who performs it (an agent, DuckDock itself, or a person)
and with which outcomes it can end. A line leads out of a step by an outcome. The dispatcher only interprets
the graph: it starts the performer of the current step and follows the line of its outcome.

A pipeline with a merge after acceptance:
- Build (`work`), by agent
- Project check (`check`), by DuckDock
- Code review (`review`), by agent
- Acceptance (`human`), by you
- Merge (`merge`), by DuckDock

Every step type is described in Step types.

**A word you will meet.**
In the interface a pipeline step is called a duck: a nod to the developer's rubber duck and to the name
DuckDock.

### How a task chooses a pipeline

A new project has no pipeline, and most tasks go to one agent. A task takes a pipeline when one is named for
it, when its *Type* is bound to one, or when the project has a default pipeline. The full order, and how the
lead agent picks and explains its choice, is in
How a route is chosen.

A pipeline has a *when to use* field (`purpose`). The lead agent takes a pipeline only when its purpose fits
the task, or the task's type carries one.

### Who works a step

A `work` step names its performer under *Who performs the step*: a specific agent, or
*The task's agent* (`$task` in `pipeline.save` and `pipeline.graph`).

- A step that names an agent is always worked by that agent. A pipeline whose work steps all name their agents
  sets who works it: the new task form shows those agents and offers no other, and `task.create` refuses a
  different agent for the task with "this pipeline sets who works its steps".
- A step set to *The task's agent* is worked by the agent chosen for the task (<Label>The task's
  agent</Label> in the new task form, `agent_id` in `task.create`). A task with no agent gets the agent of the
  project's default pipeline for changes (its first work step that names an agent that changes files), or else
  the first agent that changes files.
- The branches of a fork follow the same rule: a branch carries the agent of its task.

Review, knowledge and other agent steps always name their agent.

### Outcomes and lines

A step ends with one of the outcomes its type declares, for example `pass`, `changes` or `fail`. The task
follows the line drawn for that outcome.

- An outcome marked as **rework** sends the task back: `changes` from a review and `fail` from a check lead to
  the author, the last step before it where an agent changed files.
- A pipeline has a limit of rework rounds (`max_loops`, at most 10). When the rounds are used up, the task
  stops and waits for a person.
- An outcome with no line means *hand it to a person*: the task waits for you.

### Draft and published versions

A pipeline row is a draft that the editor changes. A version is the graph as it was at the moment of
publishing.

- A task never goes by the draft. A run records the version it started with and goes by it to the end; a new
  task takes the current one. Editing a pipeline does not change the route of tasks on their way.
- The editor saves the draft and publishes with the separate command `pipeline.publish`.
- `pipeline.save` publishes at once. The lead agent never calls it on its own: it shows the pipeline as a
  draft on the canvas and saves it only after you say yes.
- `pipeline.versions` lists the published versions; `pipeline.restore` copies a version back into the draft.
- `pipeline.delete` is refused while tasks that are not done go through the pipeline.

### The check before publishing

Before publishing, a pipeline is checked as a whole. Publishing refuses with a list of everything that is
wrong, instead of a task running into it on the way:

- there is an entry, and a line leads to every step;
- every outcome of every step has a line;
- **work is proved before it is trusted**: from a step that changes code one cannot reach a review, a person
  or a merge along the `pass` lines without going through a check, a command, a model check or CI checks;
- there is no loop that nothing stops: one with neither a person nor a return with a count of rounds.

### When a step fails

A step itself says what to do with its failure and its time. This is the step's **policy**:

| Field | What it is | Limit |
|---|---|---|
| `tries` | How many times the step is performed before its failure counts. | 1 to 5 |
| `wait_seconds` | The pause before the next try. | up to 3600 |
| `timeout_minutes` | How long one try may take. Only for step types that can be stopped. | 1 to 1440 |
| `on_fail` | After the last failure: `stop` (as usual) or `pass` (go on as if the step had passed). | |

A step fails when it breaks, runs out of time, or ends with an outcome its type marks as a failure. Review
remarks are not a failure. Only the step types DuckDock is able to stop have a time limit. The number of failed
tries is stored with the step, so a restart does not give the step all its tries back.

#### A pipeline for failures

A pipeline can name another pipeline for its failures (`failure_flow`). When a task stops because of a broken
step, DuckDock puts a new task on the named pipeline with what broke. A task that itself goes through
somebody's failure pipeline produces nothing on its own failure.

### What a step may reach

The rights of an agent are set on the agent, on the project and on the kind of step. A pipeline step can only
narrow them, with its **limits**:

| Limit | Effect |
|---|---|
| `files: read` | The step only reads the files of the task. |
| `network: local` | Only this machine, no network. |
| `browser: off` | No browser. |
| `tools` | Only the named tool servers. |

One setting of a step is about cost, not rights: `subagents`, how many sub-agents one run of the step may
start, 0 to 6. Left out, the step takes the agent's own setting, which is off unless changed. A sub-agent
works under the same rules, isolation and tools as the step, so a step may set it either way.

A step cannot widen the rights: otherwise a pipeline put together by an agent would become a way to give
itself access. The limits *no network* and *read only* run the step isolated even where the project's
isolation is off.

### Branches that run at the same time

An outcome can lead to several ducks at once. Draw a second line from the same outcome, and the task
**forks**: each line becomes a branch that runs at the same time as the others. The branches meet again at a
`join` duck. DuckDock finds the join by itself: it is the nearest join that every
branch reaches.

Every branch is a child task on the same version of the pipeline. It has its own history, evidence and spend
on the board. It runs the ducks of its branch and stops when its next duck would be the join. The join
waits for the branches and passes their results on as one output:

- **Wait for** all branches, or for the first to arrive (the others are then stopped).
- A branch that ends without reaching the join reaches it as *skipped*: a condition led it elsewhere, or it
  went to the end. A join waits only for branches that are still going, so it never waits forever.
- **How to combine:** as a list in the order of the branches, or by fields, where every field of the
  branches' outputs becomes the list of their values.
- **Blind:** the branches are shuffled and get the neutral labels A, B, C, without step or agent names. Who
  is behind each label is written in the task history for people. Agents never see it.
- **Send work back:** when a branch arrives by a returning outcome (a reviewer sent the work back), the join
  returns the work to the author with all the remarks in one numbered message.
- **Ask next:** a text for the next ducks, placed before the joined results. It can hold values of earlier
  steps.

A branch that only reads works in the task's own working copy. A branch with a duck that changes files gets
its own working copy, started from the task's current work. Its changes come back in one of three ways:

- the join merges them all into the task (**File changes: merge into the task**), with the outcome
  `conflict` when they clash;
- they stay as candidate branches, listed in the join's output;
- a later `take` duck merges the one that was chosen, for example by the judges.

The publish check refuses a fork whose lines never meet at a join, a branch that can go back to its own fork
without passing the join, and one join that collects two forks.

Two templates are built this way. **Council of models** forks the start to three agents that answer at
the same time and gathers their answers blind. Three judges vote on the labels, a second join gathers the
votes by field, and the last duck writes the answer. **Three reviewers** forks after the project check to
three reviewers whose verdicts meet at a join that sends the work back. Before your decision it checks the
change against the project's documented decisions (`decisions`). Pick either under *New pipeline →
From a template*. The copy is an ordinary pipeline that you can change.

Templates that need distinct roles name their agents: the proposers and judges of the council, the three
reviewers. The step that does the work of a generic template is left to *The task's agent*: the
author of *Three reviewers*, the code step of *Code → PR → watch*, the options of *Decision* and the prototype
of *Spike*. Give an agent for any step when you make the copy to name it instead.

Two more templates are for work that is not merged. **Decision** is a choice that belongs to you: an agent
that changes no files prepares the options with the recommended one first, you pick one in a form, and your
choice and reason go to the tasks that wait for the decision. **Spike** is a throwaway prototype: an agent
writes code, the project check runs, you read the result; nothing is merged, and accepting removes the branch
and keeps a snapshot of the work for 30 days (the person step's *Branch after accepting* setting).

### How a pipeline ends

DuckDock reads from the graph how a pipeline ends, and shows it in the pipeline settings as *Ends with*:
a delivered change (a merge, a push or a pull request), a kept branch (files change, nothing is delivered),
or a result only (an answer, a page or a decision; no files change). A new task says whether its result is a
change to files; a route that does not fit is refused, and the form offers only the routes that fit. Work
that changes no files and names no route goes to an agent that changes none; the project's default pipeline
is the default for changes. A pipeline whose delivery step has no step before it that writes files is not
published: there would be nothing to deliver.

Do not confuse a fork with a *group frame* on the canvas. A frame only draws a box with a name around
neighbouring steps, to explain the pipeline; it does not change how tasks go. See
Group frames.

### Steps that decide by data

A pipeline does not have to be a straight line. Some steps change nothing and only choose the way on:

- a **Condition** compares values of the task, its start form and earlier steps, and goes on by `pass` (yes)
  or `no`;
- a **Switch** checks its branches in order and takes the first that fits, or *otherwise*;
- **Another pipeline** and **For each** start other pipelines as child tasks and wait for them; several
  **Another pipeline** ducks on the lines of one outcome run at the same time and meet at a join.

They are described in Step types. The values they compare are
expressions.

### Start form and properties

A pipeline can have a **start form**: fields a person fills in when a task starts on it, such as a version
number or a list of platforms. A project has **properties** for its tasks, such as priority and type, shown
on the board. Steps read both: `{{task.inputs.version}}`, `{{task.props.priority}}`. See
Expressions.

### Without a pipeline

A new project has no pipeline. A task without one goes to a single agent and walks a short route: the agent,
the project check, your acceptance and a merge for an agent that changes files; the agent and your acceptance
for a read-only one. See Agents and routes.

Build a pipeline when one agent is not enough: a second agent's review, CI, a pull request, a release. Draw
it, ask the lead agent to build it with you, or start from one of the two templates under *New pipeline →
From a template* (see Branches that run at the same time).

A pipeline saved as a list of agent steps is completed the same way: DuckDock adds a *Project check* after every
step where an agent changes files, a person step at the end, and a merge after it when nothing delivers the
work yet. Change any of it on the canvas afterwards.

### Building your own

- **Draw it** on the canvas of the pipeline editor: add steps from the panel, connect their outcomes, fill in
  each step in its panel, try the path on a sample task and publish. See
  The pipeline editor.
- **Ask the lead agent.** It asks how work goes in your team, then proposes the statuses, the missing agents and
  the pipeline as drafts: the pipeline opens on the canvas and is played step by step in front of you. Nothing is
  saved until you say yes. See Drafts from the lead agent.
- **Save it as data.** Under the canvas these are the commands `pipeline.graph`, `pipeline.save` and
  `pipeline.publish`; a guide that saves a whole pipeline in one command is
  A pipeline through a pull request and CI.

A project can have as many pipelines as it needs. Bind one to a task type (a value of the *Type* property) so
that tasks of that type take it, or name it when a task is created.

## Step types

A step type says who performs the step and with which outcomes it can end. The built-in types are listed
here; a plugin can add more through the same registry.

### At a glance

| Type | Performer | What it does | Outcomes |
|---|---|---|---|
| `work` | agent | Changes code in the task's working copy. | `pass` |
| `review` | agent, read only | Reads the change and gives a verdict. | `pass`, `changes` |
| `decisions` | agent, read only | Checks the change against the project's documented decisions. | `pass`, `changes` |
| `knowledge` | agent, read only | Compares the project knowledge with what was done. | `pass` |
| `check` | DuckDock | Runs the project's check command. | `pass`, `fail` |
| `command` | DuckDock | Runs the command from the step settings. | `pass`, `fail` |
| `model` | DuckDock | Model check: tries every order of events and shows where the code breaks its own rules. | `pass`, `fail` |
| `sync` | DuckDock | Brings what landed on the target into the branch and checks again. | `pass`, `conflict`, `fail` |
| `merge` | DuckDock | Merges the task into the base branch. | `pass`, `conflict`, `fail` |
| `push` | DuckDock | Pushes the base branch to a remote. | `pass` |
| `pull` | DuckDock | Pushes the task branch and opens a pull request. | `pass` |
| `checks` | DuckDock | Waits for the checks of the pull request. | `pass`, `fail` |
| `watch` | DuckDock | Keeps the pull request healthy until it is merged or closed. | `pass`, `fix` |
| `fresh` | DuckDock | Passes only when CI is green on a head that contains the current base. Checked by code. | `pass`, `stale` |
| `refresh` | DuckDock | Merges the current base into the branch and waits for green CI on that head. | `pass`, `conflict`, `fail` |
| `environment` | DuckDock | Refreshes the project's environments. | `pass`, `fail` |
| `service` | DuckDock | Does a ready action in a connected service. | `pass`, `fail` |
| `request` | DuckDock | Sends a signed request to a connected service. | `pass` |
| `own` | DuckDock | Runs one DuckDock command, as a button or a form would. | `pass` |
| `wait` | DuckDock | Holds the task for some minutes or until a time. | `pass` |
| `condition` | DuckDock | Compares values and goes on by yes or no. | `pass`, `no` |
| `switch` | DuckDock | Takes the first branch whose checks fit. | one per branch, `else` |
| `call` | DuckDock | Runs another pipeline as a child task and waits for it. | `pass`, `fail` |
| `each` | DuckDock | Runs another pipeline once per item of a list. | `pass`, `fail` |
| `join` | DuckDock | Gathers the branches a fork started and passes their results on. | `pass`; `changes`, `conflict` by its settings |
| `take` | DuckDock | Merges one branch chosen earlier into the task's working copy. | `pass`, `conflict` |
| `human` | person | Waits for your decision. | `pass`, `changes` |

#### Where an outcome leads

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

#### Words used below

- **Proves** means the step counts as proof of the work. A pipeline cannot be published when a step that
  **needs proof** (`review`, `decisions`, `human`, `merge`) can be reached from code changes without a proving step in
  between.
- **Timed** means the step's policy can set a time limit per try.

### Steps an agent performs

#### `work`

The agent changes code in the task's working copy. It is the only built-in type where an agent writes files,
which makes its agent the *author* that rework returns to.

*Who performs the step* is a named agent or *The task's agent* (`$task`). See
Who works a step.

| Setting | Default | What it is |
|---|---|---|
| `output` | none | Data the agent must hand over at the end of the step, as named fields; later steps take it through *Insert value*. |
| `doubt` | `off` | The doubter check: the agent cannot hand in until a separate agent with an empty context has challenged the change and every remark is settled. See Doubt before handing over. |
| `marks` | `off` | Report marks: the report must answer what is not done, what changed on the way and what is not checked, with "nothing" when there is none. |
| `lessons` | `on` | *Lessons review*: after long work a separate review moves what the work taught into the project skills. It runs only while the DuckDock setting `learning` is on, and that is off by default. Turn the step setting off for small edits: they teach nothing, and the review costs tokens. See Lessons from finished work. |

- **Outcomes:** `pass`.
- **Timed.**
- When the work ends, DuckDock looks at the lines the task added relative to the base branch. On a comment in
  the code it returns the work to the same worker with the list of places, up to two times, then stops the task
  for a person.

#### `review`

The agent only reads and gives a verdict: done, or remarks. The write tool is rejected by a rule, and writing
from the shell is closed by isolation.

- **Outcomes:** `pass`; `changes` returns the work to the author as a rework round.
- **Timed. Needs proof.**

#### `decisions`

The agent only reads, and judges the change against what the project has decided, not how well it is written.
The decisions are the confirmed Knowledge pages and the decision files of the repository. A page an agent
wrote counts only after a person confirms it. DuckDock reads the files as they are on the base branch, so a
change cannot rewrite the decision it is checked against. For each decision the change breaks, the agent
names it, the file and lines, why, and a severity: blocker, major or minor. DuckDock refuses a finding that
names no decision the agent was given.

The result is evidence of the kind `decisions`. A clean result lists the decisions that were checked. A project
without decisions passes with "none recorded" and spends no model run. To hold your decision while one is
broken, give the person step the criterion `{{evidence.decisions.open}}` equals `0` and turn holding on. See
Decisions the change breaks.

| Setting | Default | What it does |
|---|---|---|
| `decision_pages` | `decision`, `standard`, `gotcha`, `note` | The kinds of confirmed Knowledge pages that count as decisions, one per line. |
| `decision_files` | `AGENTS.md`, `CLAUDE.md`, `docs/adr/*.md`, `doc/adr/*.md` | Path patterns of the repository that hold decisions, one per line. |

- **Outcomes:** `pass`; `changes` returns the work to the author as a rework round, or goes wherever you draw it.
  The shipped templates draw both outcomes to the person.
- **Timed. Needs proof.**

#### `knowledge`

The agent reads the task's changes and proposes changes to the project knowledge: fix what went out of date,
record a new decision. It does not touch files. The proposals become knowledge when the task is accepted. See
Knowledge.

- **Outcomes:** `pass`.
- **Timed.**

### Steps DuckDock performs

#### `check`

DuckDock runs the check command from the project settings in the task's working copy.

- **Outcomes:** `pass`; `fail` returns the task to the author with the output of the command.
- **Timed. Proves.** Without a time limit in the policy, the command has ten minutes.
- After the check has failed more than twice on a task, the task stops and waits for a person instead of
  going back again.
- In a project without a check command the step is skipped, and the pipeline's drawing leaves it out.

A pipeline saved as a list of agent steps gets this step after every step where an agent changes files.

#### `command`

DuckDock runs your command in the task's working copy. Exit code 0 goes on; anything else returns the task to
its author with the output.

| Setting | Required | What it is |
|---|---|---|
| `command` | yes | The command to run, for example `bun test`. |

- **Outcomes:** `pass`, `fail`.
- **Timed. Proves.**

#### `model`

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

#### `sync`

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

#### `merge`

DuckDock merges the task's branch into the chosen branch, without switching your own working copy. By default
it first brings the target into the task's branch and repeats the project check. A project's tasks merge one
at a time, in order.

| Setting | Default | What it is |
|---|---|---|
| `into` | the base branch | The branch the work goes into. |
| `merge_method` | `merge` | `merge` (a merge commit), `squash` (one commit with all the work), `rebase` (the task's commits one by one on top) or `fast-forward` (only when the target has not moved on). |
| `merge_title`, `merge_body` | `Merge <branch>: <task>` | The commit title and text; values can be inserted, such as `{{report}}`. |
| `merge_sync` | `on` | Bring the target in and run the project check first, so what is merged was checked. |
| `merge_cleanup` | `off` | Remove the task's working copy and branch afterwards, only when nothing unsaved is left in it. |
| `merge_through` | `branch` | `branch`: DuckDock merges the branch itself. `pull`: the service merges the task's open pull request at exactly the head the task checked (`merge`, `squash` or `rebase`); a push from elsewhere makes the service refuse, and the task waits for you. |

- **Outcomes:** `pass`; `conflict` returns the task to its author; `fail` returns it when the check no longer
  passes after the target was brought in.
- **Needs proof.**
- If your own checkout stands on the target and has changes that overlap, git refuses and the step waits for
  you with the reason; your changes are not touched.
- The result (target, method, commits, files) shows under the task's branch and is what `task.undo` reverses.

#### `push`

DuckDock runs `git push` of the base branch.

| Setting | Required | What it is |
|---|---|---|
| `remote` | no | Name of the remote. Empty means `origin`. |

- **Outcomes:** `pass`. If the push fails, the task waits for you.

#### `pull`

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

#### `checks`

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

#### `watch`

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
A pipeline through a pull request and CI.

#### `fresh`

*Green on fresh base* is a gate checked by code, not by an agent. Put it right before the person's decision or
the merge. DuckDock fetches the pull request's target branch and passes only when all three hold:

- the head of the pull request is the commit the task made;
- that head contains the current head of the target;
- its CI checks are green, read as the `checks` step reads them.

It changes nothing. Otherwise it goes out by `stale` with the reason, such as "the base moved ahead and the
branch head does not contain it". Draw `stale` to a `refresh` step, which merges the base and waits
for CI again.

| Setting | Default | What it is |
|---|---|---|
| `checks_scope` | `required` | As for `checks`. |
| `checks_without_rules` | `all` | As for `checks`. |

- **Outcomes:** `pass`, `stale`.
- Both `fresh` and `refresh` record the evidence `fresh` with the head and the base they saw. A person step's
  criteria can require `{{evidence.fresh.status}}` equals `passed`. The evidence becomes outdated when the
  branch changes.

#### `refresh`

A pull request whose checks went green some days ago was checked against the base of that day. Other pull
requests merged since may break it, and its green checks say nothing about that. The refresh step closes this
gap before a merge.

1. DuckDock reads the pull request's target branch from the host and fetches its current head.
2. If the task branch does not contain it yet, DuckDock merges it into the branch in the task's working copy
   and pushes the result to the pull request, never with force. Conflicts go to the worker (`conflict`), with
   the merge left in progress; conflicts in protected files stay yours.
3. Then it waits for the checks on the new head, exactly as the `checks` step does.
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

#### `environment`

DuckDock runs the refresh command of the project's environments and waits until they answer. It goes after
the merge.

- **Outcomes:** `pass`; `fail` returns the task to its author with the command's output.
- In a project without environments the step is passed by.

See Environments.

#### `service`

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
`request` step. A plugin can add services and actions: see Write a plugin.

Every field takes values: `{{task.id}}`, `{{task.title}}`, `{{task.description}}`, `{{task.branch}}`, `{{report}}`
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
  the answer. See Trying a step.

#### `request`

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

#### `wait`

The task waits a set time and goes on by itself. It holds no slot while it waits, and the wake-up time is
stored in the database, so the waiting survives a restart.

| Setting | Required | What it is |
|---|---|---|
| `minutes` | one of the two | How long to wait, up to 10080 (seven days). |
| `until` | one of the two | A date and time to wait until, like `2026-12-31T09:00`, or a value of the task, its form or an earlier step. |

- **Outcomes:** `pass`.

#### `own`

The step runs one DuckDock command: what a button or a form does, such as creating a task, changing a
property or archiving. Pick the command, then fill in its fields; a field that names a DuckDock object (a
project, a pipeline, an agent) is picked from a list, and *This task's project* is the default for a project.

| Setting | Required | What it is |
|---|---|---|
| `run` | yes | The command. Its fields follow. |

- **Outcomes:** `pass`.
- A command that removes something may stand only right after a person's step.

### Steps that route by data

These steps are performed by DuckDock, change no files and hold no slot while they decide or wait.

#### `condition`

Compares values and sends the task along `pass` (yes) or `no`.

| Setting | Required | What it is |
|---|---|---|
| `checks` | yes | Rows of *value*, *comparison*, *against*. Both sides take values of the task, its start form and earlier steps. |
| `combine` | no | `all` (every check must hold, the default) or `any`. |

The comparisons: equals, does not equal, contains, does not contain, is empty, is not empty, greater than,
less than, matches the pattern.

#### `switch`

Checks its branches in order and sends the task along the first whose checks fit; when none fits, along
`else` (*otherwise*).

| Setting | Required | What it is |
|---|---|---|
| `cases` | yes | The branches. Each is a way out of the step with its own checks, written like those of a condition. |

#### `call`

Creates a task on another pipeline, hands it the values of that pipeline's start form and waits until it
reaches the end. Its result is the output of the step.

| Setting | Required | What it is |
|---|---|---|
| `flow` | yes | The pipeline to call. The fields of its start form follow. |

- **Outcomes:** `pass` when the child task finishes; `fail` when it stops.

#### `each`

Takes a list and creates a task on the chosen pipeline for every item, waits for all of them and collects
their results. The tasks run side by side as far as the slots allow.

| Setting | Required | What it is |
|---|---|---|
| `flow` | yes | The pipeline to run per item. |
| `list` | yes | A list from the start form (`{{task.inputs.platforms}}`), a step output that is a JSON list, or text separated by commas or one item per line. |
| `item` | yes | The start form field of the called pipeline that gets the item. |

- **Outcomes:** `pass` when every child finishes; `fail` when any stops.

#### `join`

Where the branches of a fork meet. See Branches that run at the same time.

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

#### `take`

Merges one branch into the task's working copy: a branch a join kept with `files: apart`, chosen later.

| Setting | Required | What it is |
|---|---|---|
| `take` | yes | The label of a branch in an earlier join (A, B…) or the name of a git branch; values can be inserted, such as `{{step.Votes.fields.choice.0}}`. |

- **Outcomes:** `pass`; `conflict` when the branch does not merge.

### Steps a person performs

#### `human`

The task waits for you: accept it, or return it with a comment.

| Setting | Required | What it is |
|---|---|---|
| `decider` | no | Who decides: empty for anyone in the project, `role:<role id>` for the people of a role, `person:<person id>` for one person. Only they, and the people who manage DuckDock, accept or return the task here, and it waits in their *For me*. A rule decides only a step left to anyone. The route line of the pipeline, the step card and the route of a task name who it is. |
| `form` | no | A decision form: fields the person fills in when accepting, which later steps read. |
| `accept` | no | The name of the accepting button. Empty: *Apply changes* when a merge follows, *Accept result* when the task has no branch, otherwise *Accept*. |
| `back` | no | The name of the returning button. Empty: *Return with a remark*. |
| `criteria` | no | The decision criteria: checks over the evidence and the task's values, such as `{{evidence.check.status}}` equals `passed`, that must hold to accept. Without the evidence a criterion is not met. |
| `criteria_combine` | no | `all` (the default): every criterion must hold; `any`: one is enough. |
| `criteria_block` | no | `on`: the task cannot be accepted while the criteria do not hold, unless a person accepts anyway and gives a reason. |
| `kept_branch` | no | `snapshot`: when nothing is delivered after this step, accepting removes the task branch and keeps a snapshot of the work for 30 days (`snapshot.restore` brings it back). `keep`, the default, leaves the branch. |

- **Outcomes:** `pass`; `changes` sends the task back to the first step.
- **Needs proof.**
- A person step takes no slot.

A task given to one agent ends with this step, and with a merge after it when the agent changes files. See
Agents and routes.

### Common to every step

Any step can carry, besides the settings of its type:

- a **name** shown on the canvas and in the task;
- an **agent**, for the types an agent performs;
- **skills** the agent gets on this step;
- a **status**: the board column while the task is here;
- a **policy** for failures and time, and **limits** that narrow what the step may reach. Both are described
  in Pipelines.

## Expressions

A step field can hold a fixed text, or a text with values in double braces that DuckDock fills in when the step
runs: `Done: {{task.title}}`. The same values work in the fields of service actions, requests, merge and pull
request titles, conditions and the title of a task a schedule creates.

### The values

| Value | What it becomes |
|---|---|
| `{{task.id}}` | The task's id. |
| `{{task.title}}` | The task's title. |
| `{{task.description}}` | The task's description. |
| `{{task.branch}}` | The task's branch. Empty for a task that has no copy of its own, such as one a read-only agent answered. |
| `{{task.project}}` | The task's project. A field that names a project defaults to it ("This task's project"). |
| `{{report}}` | The summary of the work in the task's report. |
| `{{previous}}` | The result line of the step that finished last. |
| `{{task.inputs.<field>}}` | A field of the pipeline's start form, such as `{{task.inputs.version}}`. |
| `{{task.props.<property>}}` | A property of the task, such as `{{task.props.priority}}`. |
| `{{step.<Step name>}}` | The result line of an earlier step of the same run. |
| `{{step.<Step name>.<path>}}` | One field of what an earlier step answered: `{{step.Open the issue.number}}`, `{{step.Open the issue.user.login}}`, `{{step.Open the issue.labels.0.name}}`. |
| `{{event.<path>}}` | In a start by a service event: a field of what happened, such as `{{event.title}}` or `{{event.html_url}}`. See Schedules. |

A value the task does not have yet, a step that did not run, or a field that is not in the answer becomes an
empty text. An agent step with an `output` setting hands over named fields, which later steps read the same
way as a service's answer.

### Fixed and Expression

Every field that takes values has two modes, *Fixed* and *Expression*:

- *Fixed*: the text is taken as it is. A field that names an object is a picker.
- *Expression*: an inline editor for text with values.

In the Expression mode:

- *Insert value*, or typing `{{`, opens a list of the values this step can use: the task's own, the start form, the properties,
  and for every earlier step the fields of its latest answer with a sample of each;
- a value DuckDock knows is shown as a green pill, an unknown one in red, so a typo shows before the run;
- a value can be dragged from the input of the step panel, or from the *Values* tray, into any field;
- the result line under the field shows what the text becomes on the project's latest task. It is filled
  by the same function a running step uses, so the preview and the run cannot differ.

The fields of an earlier step are known once it has run or has been tried with *Try the step*. Until then
they are not in the list, but can be typed.

The lead agent fills text the same way, and can ask for the preview with the command `pipeline.preview_text`.
`pipeline.step_answers` lists the fields earlier steps can give.

### Where values are used

| Place | Example |
|---|---|
| A service action's fields | Message: `Done: {{task.title}}\n{{report}}` |
| A request's path and body | Body: `{ "title": "{{task.title}}" }` |
| Merge commit title and text | `Merge {{task.branch}}: {{task.title}}` |
| Pull request title and description | `{{report}}` |
| A condition or a switch | `{{task.props.type}}` equals `bug` |
| For each: the list | `{{task.inputs.platforms}}` |
| Wait: until | `{{task.inputs.release_date}}` |
| A start by a service event | Title: `Look at {{event.title}}` |
