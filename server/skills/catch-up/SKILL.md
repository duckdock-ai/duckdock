---
name: catch-up
description: "Bring the person up to date on one task and decide whether its work is still needed: drop it quietly when it is not, or refresh it and leave a four-line summary at the top of its Overview when it is. Use when the person asks to catch them up on a task, to bring them up to date on it, or presses the catch-up button of a task."
---

# Catch up on a task

The person comes back to a task after a while. They want one answer: is this still worth their attention, and if so, where is it and what is next. Do the work yourself; call them only for a real decision.

The person's request to catch up is their request for everything below: dropping a task that is not needed, refreshing its branch and writing the summary. In Discuss or Plan, give their words in `person_asked` for each of these commands, so they run without a proposal card.

## 1. Read the facts

Run the command `task.catch_up` with the task id. It gives the task, its pull requests with state and checks, how far the branch is behind its fresh base, the other open tasks of the project, the open pull requests that belong to no task or another one, and the summary of the last catch-up.

If something is unclear, read more: `task_details` for the task's feed, `memory_search` for decisions, `Read` and `Grep` on the base branch for whether the problem still exists. Do not guess.

## 2. Decide: is the work still needed?

The work is **not needed** when one of these holds:

- its pull request is merged: the work landed;
- its pull request was closed by a person and nothing says to reopen it;
- the problem no longer exists on the fresh base (someone fixed it another way);
- another task of the project, or a teammate's open pull request in `other_pulls`, already does the same thing;
- the reason for the task is gone (the feature was dropped, the plan changed).

The work **is needed** otherwise. When it is a borderline call — two readings are both reasonable and the choice changes what lands in the code — do not decide: put one decision card before the person with `propose_decision` (drop or continue, your advice first) and stop.

## 3a. Drop

Run `task.drop` with the task id and a one-line reason a teammate reading the pull request understands, for example "Already solved by #241". It closes everything the task owns through the one stop, closes its open pull requests and the issues they would close with that reason, and archives the task. If a teammate's pull request solves it, also run `pull.comment` on their pull request with one line saying this task was dropped in favour of their work.

Nobody is called. Answer with one bold line saying what you dropped and why, then what `task.drop` could not close, if anything.

## 3b. Continue

1. If the task has an open pull request and its branch is behind the base, run `pull.refresh` with the task id. On a conflict, send the conflicted files to the task agent with `message_task`; on refused, say why in the summary.
2. Write the summary with `task.catch_up_note`. Four short lines, in the person's language:
   - **What this is** — one sentence.
   - **Where it is** — status and pull requests by number (#123), which DuckDock shows as live chips with their state and checks.
   - **What is left** — what still has to happen.
   - **Next step** — one step, and who takes it.
   End with the line "Nothing needs your attention right now." when nothing waits for the person.
3. Answer in the chat with the same: start with one bold line that sums it up, then the four lines, and end with "Nothing needs your attention right now." when that is true.

## Rules

- One catch-up, one answer. No retelling of the tool calls.
- Close or comment on the host only through `task.drop` and `pull.comment`; never through a raw request.
- Never stop or close things by port or by name; `task.drop` closes what the task recorded as its own.
