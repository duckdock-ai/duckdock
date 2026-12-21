---
title: Task agents
description: What an agent working on a task is told about DuckDock, and how it hands in work, asks, keeps the project knowledge, cites references, stays in its sandbox and fits its limits.
---

# Task agents

An agent that works on a task works inside DuckDock: the task has a route, people who decide, project
knowledge and limits around it. Every task agent gets the built-in skill `duckdock-worker` for this, without
anyone picking it, whether a person or the lead agent made the agent and whatever skills its step or task
attach.

The prompt of the agent carries one line that points to the skill. The agent loads the skill with
`skill_read` and then the one reference it needs at that moment: handing in work, asking, knowledge,
references and results, the sandbox, the limits. The references are made from the sections of this
documentation named below, so they say what DuckDock does now, not what someone remembered.

The skill is on or off like any skill, under *Settings → Skills*. While it is off, it reaches no run and the
line leaves the prompt. A skill with the same name from the project, the library, the user's folder or a
plugin replaces the built-in one.

## The task as DuckDock holds it {#task-context}

A task agent calls `task_context` for the ground truth of its task, at the start of a session and whenever it
is unsure, instead of guessing from memory. The tool answers what DuckDock holds now:

- the task, its state, its statement and acceptance criteria, the comments on it;
- the current step, the pipeline and the steps after it, and the limits of the step;
- who the task is for and who decides at its person steps, by the names people show: one person, a role
  with the people who hold it now, or anyone who may decide;
- the epic, its other tasks with their state and last report;
- what was already done in this task: the last work report, review and decision of a person;
- the diagrams of the task, the pages attached to it or named in its description, and the plan, the
  decisions and the pages of the project that match it.

It is made by the same code as the first message of a step, so the two never disagree.

## Handing in work {#handing-in-work}

Work is handed in with `report_result`, once, at the end. The call moves the task on, not the text of the
answer.

- **Summary**: what changed and why, briefly. It is read first.
- **Checks**: only the commands a tool call of this run really ran, and whether each passed. DuckDock compares
  them with the calls of the run and then runs the project check itself; a check that was not run is not
  listed.
- **Criteria**: an answer for every acceptance criterion of the task: met or not, and what shows it, such as
  a test, a file, or a command and its result. An unmet criterion is said honestly.
- **Unfinished**: when the work could not be finished, where it stopped, what is done and what is needed to
  go on. The report is made then too.
- **Also changed** and **unverified**: what was changed beyond the task, and what the report states without
  having checked it. A claim with nothing behind it goes under unverified, not into the summary.

A step can ask for every mark answered, with "nothing" when there is nothing, and for a doubter before the
report; the tool says so when it refuses a report.

A file made for the steps after this one, such as an image, a model or a report, is handed over with
`attach_file` by its path in the working copy. It reaches them even uncommitted, and the id it answers goes
into the report's data when a field asks for a file.

A review step hands in its verdict with `submit_review`, once, at the end; the call moves the pipeline on, not
the text. *pass* means nothing to fix. *changes* lists the findings to fix, each naming the file, the fault
and the fix.

## Asking or deciding {#asking-or-deciding}

The agent decides what the task, the code and the knowledge can settle, and asks a person only what only a
person can decide: a preference, a choice between designs, a change to something that was agreed.

- Before it asks, it reads: the task and its comments, the decisions in knowledge (`memory_search`), the code
  (`map_search`, `map_explain` and the files).
- A question goes through `ask_operator`, with the options it sees and the one it recommends. Then it ends
  its turn: the task waits, and the answer comes as the next message in the same session.
- Several people with different roles can work through the same pipelines. A question is written to the
  people who decide at the task's person steps, by the names `task_context` gives, never to "the user", and
  the agent does not assume that whoever made the task is the one who answers.
- A decision it made that later tasks depend on is recorded with `memory_save`, kind decision: what was
  chosen and why.
- A study too large to read itself goes to a read-only agent: `propose_task` with that agent, then
  `block_task` with kind task to wait for its answer.
- Work outside the task is proposed with `propose_task`, not done. The description is self-contained: what,
  where, how to check, and why. The proposed task waits in the backlog unless agents may start tasks in the
  project; `same_epic` puts it into the epic of the current task.
- When it cannot go on for another reason, `block_task` says why and ends the turn. With kind *task*, another
  task must end first (`task_id`), and the task resumes in the same session with that task's result, or why it
  failed. With *access*, a person must give access, a key or a tool. With *later*, something outside is down,
  and the task comes back within the minutes given, a day at most. A question for a person is never a block:
  it goes through `ask_operator`.
- `ask_operator` is not for what the code can tell: the agent reads the code, or proposes a study.
- When the task or its environment looks broken, `report_problem` tells a person without stopping: a file or
  service the task names is missing, a key or connection does not work, a tool fails without an error, the
  task contradicts itself or the project knowledge. The report goes to the person's *For me*, grouped with
  other reports on the same task or environment. Nobody answers during the run, so the agent goes on with
  what it can still do. A report never holds a secret value or the contents of a file.

## Project knowledge {#project-knowledge}

The plan, the decisions, the diagrams and the areas of the project are pages of
[Knowledge](./knowledge.md).

- **Finding it.** The first message carries the pages attached to the task in full, the plan, the pages that
  match the task best and the index of the rest. `memory_search` finds the rest by words and meaning; `memory_outline` and
  `memory_read` with a section read only the part that matters.
- **Before changing how something is built**, the agent checks whether a decision about it exists, and
  follows it or asks.
- **When a change touches what a page says**, the page is brought up to date in the same task:
  `memory_edit_section` for one section, `memory_save` with the page's id for the whole page, `diagram_edit`
  for a diagram. A diagram the task drew changes at once; any other edit, a diagram of the project included,
  is a proposal that travels with the task and shows on its Knowledge tab, drawn when it is a diagram.
- **When the page cannot be changed from the task**, the agent flags it: `propose_task` to bring it up to
  date, naming the page and what changed, and a line under *also changed* in its report.
- **When to draw a diagram**: states and transitions, flows between services or parts, architecture during
  design or planning. An existing diagram is updated rather than drawn again. A step that plans or designs
  the change (the skill `plan-change`) puts the diagram into its result.
- A page no person confirmed is a note, not a decision: the agent checks it against the code and the task
  before it relies on it.

## References and results {#references-and-results}

- **Citing.** When the work follows a page, a decision, an example or a file given as a reference, the agent
  names it where it uses it: in its report and in the pages it writes, as a link
  `[title](/p/<project id>/memory?page=<page id>)` or by its id. A person can then check where each choice
  came from.
- **References that disagree** are not settled by a guess: the agent asks which one holds.
- **Results.** A file made for the steps after this one or for a person, such as an image, a model or a
  report, is handed over with `attach_file`. Every call keeps a new file, so every try stays as its own
  version: the agent attaches each one under a name that says which try it is, and does not replace an
  earlier one. Changes to the code are committed on the task's branch by DuckDock after the step. Pages and
  diagrams keep their versions themselves.

## Sandbox and access {#sandbox-and-access}

The agent works in the working copy of its task. With isolation on, its shell runs in the
[sandbox](./isolation.md#what-an-isolated-agent-can-reach): the home folder and the shared temporary folder
are closed, `TMPDIR` points to a temporary folder of its own run, and only the project's allowed hosts are
open.

- A host that is not listed is asked for when the agent reaches it; the agent does not look for the same
  content another way.
- A key, a tool or a folder it lacks is asked for with `block_task`, kind access, saying what is missing and
  why. The task waits for a person.
- A server is started with `start_process`, not in its own shell: what it starts itself is not seen and not
  cleaned up.
- A refused action is not tried again by another path. DuckDock stops a run whose actions keep being refused.

## Budget and limits {#budget-and-limits}

The first message of a step names its limits: the turns, the minutes, and how much of the task's token
budget is left.

- When the turns run out, the step pauses and the work continues from where it stopped.
- When the minutes run out, the step is stopped.
- When the task's budget is used up, the run stops at its next tool call and the task waits until a person
  raises the [limit](./tokens-and-spend.md#limits).

The agent plans the work to fit them. When it will not fit, it reports what is done under *unfinished*
rather than rush the rest. Tokens of sub-agents count toward the same budget.
