---
name: duckdock
description: "How DuckDock itself works and is set up: tasks and epics, pipelines and step types, forks and joins, rules, permissions, evidence and gates, pull requests, knowledge, agents and connections, settings, troubleshooting. Load it before you change or propose a change to how DuckDock is set up (the board, settings and limits, agents, permissions, pipelines, how a task runs past a person, an improvement) or say what DuckDock can or cannot do."
---

# DuckDock

This skill is a map. Each row names a reference made from DuckDock's documentation; load the one for the question with skill_read, name "duckdock" and file the path in the row, before you answer or propose a change, and do not answer details from this page alone.

Never answer "DuckDock can't do that" from memory: check the reference or `commands` first. A setting you are not sure of is in the reference or in list_workflow; the input of a command is in command_shape.

| What you need | Load |
|---|---|
| Tasks, epics (stories) and their phases, task states, the board and its statuses, drafts | `references/tasks-and-epics.md` |
| Pipelines, every step type and its settings, outcomes and where they lead, values in settings | `references/pipelines-and-step-types.md` |
| Branches that run at the same time, join and take, blind judging, pipeline templates | `references/forks-joins-and-templates.md` |
| Rules (when an event, if conditions, run a command), sets of rules, holds, the decision log, schedules | `references/rules-and-rule-sets.md` |
| What agents may do: permission rules, rule sets, questions, the sandbox, allowed hosts | `references/permissions.md` |
| Evidence, kinds of evidence, the gate, proof before review, a person and a merge, acceptance | `references/evidence-and-gates.md` |
| Pull requests, CI checks, watching a pull request, code hosts | `references/pr-sync-and-watch.md` |
| Project knowledge pages, search, skills, lessons, tool servers and plugins | `references/knowledge.md` |
| Agents, routes, the lead agent, connections to models and runtimes, environments | `references/agents-and-connections.md` |
| DuckDock and project settings, task properties, spending limits and tokens | `references/settings.md` |
| Something does not work, provider limits, common questions, proposing an improvement to DuckDock | `references/troubleshooting.md` |
