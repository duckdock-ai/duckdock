# Evidence, kinds of evidence, the gate, proof before review, a person and a merge, acceptance

## Review and acceptance

A worker judges its own work badly: it reads what it meant. So work in DuckDock is checked by somebody else:
by a command, by another agent when the route has a review, and always by you.

### The order of checks

1. **Proof.** After an agent changes code, a proving step runs: the project check, a command, a model check
   or the CI checks of a pull request. A pipeline that lets work reach a reviewer, a person or a merge without
   one cannot be published.
2. **Review by another agent.** A `review` step reads the change and gives a verdict. It cannot write: the
   write tool is rejected, and its shell runs with the working copy closed for writing.
3. **Acceptance by a person.** A `human` step waits for you. Every route ends with one: a task given to one
   agent gets it added at the end, and so does a pipeline saved as a list of agent steps.

There is no separate judge model. The independent check is the review steps and the person.

### Rework rounds

A reviewer's `changes` returns the task to its author with the remarks. A pipeline limits the rounds
(`max_loops`). When they are used up, the task stops and waits for a person rather than circling.

### What you see when a task waits for you

The task's report comes first:

- what the worker did, and which checks it ran;
- an answer on every acceptance criterion, with evidence;
- what is not finished;
- the last review: the verdict, a summary and the number of findings;
- when DuckDock holds the task, the reason why.

Then the diff of the task's branch against the base branch, when the task has one.

### Decisions the change breaks

A `decisions` step checks the change against what the project has decided.
That means confirmed Knowledge pages, `AGENTS.md` and `CLAUDE.md`, and the decision records in `docs/adr`. When
the change breaks one, the decision bar says "Breaks:" with the decision's title. Each broken decision gets a
row with its severity, the file and lines, and why. A row has two actions:

- *Send back with this* opens the return form, filled with the finding.
- *Accept with a reason…* asks why you accept. When the person step holds on the decisions, this
  is accepting anyway, and your reason becomes a confirmed decision page in Knowledge. The exception is then
  documented for the next check.

The report has a *Project decisions* part. It lists every decision that was checked and every
finding with its state.

### Your decision

| Decision | Command | What happens |
|---|---|---|
| Accept | `task.approve` | The task goes on along the `pass` line of the person step. What happens next is what the pipeline has there: a merge, a pull request, a push, or nothing. |
| Return | `task.reject` | The task goes back along the `changes` line with your comment. |

Above the buttons DuckDock says what follows your acceptance, by the names of the steps up to the next
decision of a person: "After you accept: Merge → Deploy to staging → On staging". When nothing follows, it says
that the changes stay on the task's branch.

The accepting button says what it does when the person step leaves it unnamed: *Apply changes*
when a merge follows, *Accept result* when the task has no branch (a research answer, a review, a
worker that changed nothing, whose copy and branch are already removed), and *Accept* when the
task has a branch but no merge follows. See
Accept result or apply changes.

The two buttons can carry your own words. The person step has two optional settings, the name of the accepting
decision and the name of the returning one: "Approve the release" and "Reject" instead of the default accepting
label and *Return with a remark*.

After you press the accepting button there are five seconds to undo it. Then the task panel says what happened
and what follows, in one line: "Accepted: … Nothing to merge; the task is done", "Changes applied to main
(3 files)", "Returned to Coder with your note". The same line goes into the task's thread, its
*Chat and events* tab, of the person whose conversation the task came from (or of its author); the
main chat keeps only the line that links to the task. It costs no model turn; only when you asked the lead agent to go on once the task
is accepted does the accepted result bring it back, once, to propose the next step.

### Supervised or autonomous

A task or an epic has *How it runs* in its panel:

- *Supervised*, the default: a step that waits for a person waits for your decision.
- *Autonomous*: the pipeline runs to the end. A person step is passed on behalf of whoever set it, and
  a person is called only when a check fails, the decision criteria are not met or a step has no way on. Setting it
  needs the right to decide every person step of the route; on an epic it holds for every task that has no setting
  of its own.

The lead agent sets it too (`task.set_autonomy`), with the rights of the person it talks to.

On the board and in the table an autonomous task has a small mark next to its state. Hover it to see whether the
task runs on its own setting or as its epic.

### Merging is yours

An agent cannot merge into the base branch, and its shell refuses `git push`. The merge is performed by
DuckDock itself at a merge step of the pipeline, never by the acceptance itself. It is always a separate commit
that names the task's branch, so an accepted task can be undone later with `task.undo`.

How accepted work is delivered is therefore the route's business. A task given to an agent that changes files
ends with a `merge` step after the person, and so does a pipeline saved as a list of
agent steps. Put a pull request there instead, add a push or a
request to a service after the merge, or leave delivery out and the accepted changes stay on the task's branch.

### Doubt before handing over

For work where a quiet mistake is expensive, the worker can hand its result to a doubter before the review: a
separate agent with an empty context. It gets the task statement, the acceptance criteria, the change from the
working copy (not the worker's retelling) and the worker's claim, and answers only with what is wrong. The
worker must settle every remark: fix it, disprove it with a line of code or the output of a command, or name
it as open in the report. There are at most three rounds per step run.

A work step turns this on with its `doubt` setting (*Doubter check* in the step panel). The doubter
runs on the model of the role `doubt` of `serviceModel.set`, or the model of the lead agent when it is empty; a different model
than the worker's catches other mistakes.

### When a task needs you

A task waits for a person for one of these reasons: an agent's question, acceptance, a decision where DuckDock
could not go further, an agent asking to reach an internet host, an agent whose actions were refused again and
again (see Agents and routes), or a stop. The
*For me* page shows what is waiting as cards with the decision inside,
so you can answer or accept right there. The same card sits at the end of the task's thread, on its
*Chat and events* tab, and is answered there with the same buttons.

You accept or return a task only where a person decides: at a person step, or when an agent that changes
nothing has finished. When the agent asked a question or stopped at a limit, the task shows
*The agent waits for your answer*: write your answer in the task's thread and the agent goes on
with it. `task.approve` and `task.reject` refuse such a task, and your words reach the agent through
`task.message`.

How you hear about it is your own choice: the bell in DuckDock, a system notification, or a message in a
connected chat, per kind of event, with quiet hours and a daily digest. See
For me and notifications.

A project also chooses which of these events the lead agent hears about (*Settings › Project › Notifications*,
*What the lead agent hears about*). The chat shows a short "waits for you" line with links, and the lead agent
gets the same list with your next message; it never starts a turn by itself for a task event. Ask it about a
task and it proposes a decision with options: *Accept result* (nothing is delivered),
*Apply changes* (the route merges or opens a pull request), *Return to the author*,
*Write to the task agent*, *Run again*, *Archive* or
*Do nothing*. It only proposes; a person chooses. A proposal goes stale when the task moves on
before you pick, and DuckDock then refuses it.

## Evidence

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


## Holds

A rule or a person can **hold** the decision on a task that waits for a person (`decision.hold`). A held task
cannot be accepted, except by a person who gives a reason. A hold put by a rule stands while that rule is on and
its conditions still pass; a hold put by a person stands until it is taken off (`decision.release`) or the
decision is made.


## Words used below

- **Proves** means the step counts as proof of the work. A pipeline cannot be published when a step that
  **needs proof** (`review`, `decisions`, `human`, `merge`) can be reached from code changes without a proving step in
  between.
- **Timed** means the step's policy can set a time limit per try.

