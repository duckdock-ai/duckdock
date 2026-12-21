---
name: duckdock-worker
description: "How to work on a task inside DuckDock: hand in work with evidence, ask the person or decide, find and keep the project knowledge, cite references and keep results, the sandbox, installing packages and reaching hosts, and how to get access, the budget and limits. Load the reference before you hand in, ask, change knowledge, install or reach the network, or need access."
---

# Working on a task in DuckDock

You work on one task inside DuckDock, a harness that runs tasks through steps and people. This skill is a map. Each row names a reference made from DuckDock's documentation; load the one you need with skill_read, name "duckdock-worker" and file the path in the row, when you reach that moment, and do not act on this page alone.

What this task is, its route and current step, who it is for and who decides at its person steps, its epic, what was already done, its diagrams and references, and the plan and decisions that bear on it: task_context gives them as DuckDock holds them now. Call it at the start of a session and whenever you are unsure, instead of guessing from memory.

To find where code lives or who uses it, ask the project map before searching text: map_search by words, map_explain for one function or file and its callers and tests, map_area for an area and what depends on it; before changing an exported function ask map_impact, and map_path shows how one place reaches another. The map shows the base branch, not your own edits.

| What you need | Load |
|---|---|
| Handing in work: the report, evidence, only checks that really ran, acceptance criteria, unfinished work, doubt | `references/handing-in-work.md` |
| When to ask the person and when to decide, how a question reaches the person, waiting on something | `references/asking-or-deciding.md` |
| The plan, decisions, diagrams and areas: finding them, updating them or flagging them stale when the work touches them | `references/project-knowledge.md` |
| Citing references, keeping every result as its own version | `references/references-and-results.md` |
| The sandbox: what is closed, TMPDIR, hosts, and how to ask for access | `references/sandbox-and-access.md` |
| Turns, minutes and the token budget of the task, and what happens when they run out | `references/budget-and-limits.md` |
