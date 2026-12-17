---
title: Working through the main chat
sidebar_label: Working through the main chat
description: A day with DuckDock through the lead agent. A bug from a screenshot into the backlog, saying go, reviewing in the task's thread, a release as its own task, and stopping work to talk it over.
---

# Working through the main chat

You can run a whole day from the chat with the lead agent and open the board only to look. This guide follows
one such day. Nothing here needs a pipeline; where one helps, it says so.

## Before you start

The chat is beside every screen of a project. Each person has their own conversations with the lead agent;
nobody else sees them unless you share one. Above the message field is the mode of the conversation:

- <Label>Discuss</Label>, where every new conversation starts: the lead agent reads and proposes. Whatever it
  would change comes as one card with <Label>Do it</Label>, which runs those changes once.
- <Label>Plan</Label>: each change comes as a draft in its real form, and you save it or say what to change.
- <Label>Do</Label>: it acts on its own and asks only before removing something and before your decisions.

A task it creates waits in the backlog in every mode. See [The lead agent](../concepts/lead-agent.md).

## 1. A bug from a screenshot

You see a misaligned button. Paste or drop the screenshot into the message and write a line:

> The save button on the settings page sits under the footer at 1024 pixels. Fix it.

The lead agent looks at the picture and the project, and creates a task with a title, a statement and
acceptance criteria. It gives the task to Coder and says why. In <Label>Discuss</Label> the task comes as a
proposal first; press <Label>Do it</Label> and it is created. When one answer creates several tasks, they share
one proposal and then one card, "Created 3 tasks", with each title linked.

The task goes to the backlog and waits there. Asking for a fix is not asking to start: the lead agent says that
the task waits and how to start it.

## 2. Say go

When you are ready, write "go", or "start the button fix". The lead agent queues the task, and a free agent takes
it. You can also start it yourself: drag the card to the queue, or pick tasks on the board and press
<Label>Start</Label> in the bar.

While the task runs, its head says who works on which step, what it does now and for how long. The task opens on
<Label>Overview</Label>:

- the route as a small diagram of steps, each with its state: passed, going, waiting for a decision, failed or
  skipped, and who decides at a person step;
- the brief: what the agent was sent at its step, word for word, with the project context folded under it;
- <Label>Where to look</Label>: the report, the changes, the diagrams, the screenshots and the runs, once there
  is something in them.

Across projects, the line in the header counts what runs, what waits for you and what is stuck. The project's
<Label>State</Label> screen shows the whole picture: every epic with its tasks, what each agent does now, what
waits for a person, what the project knowledge holds and what changed this week.

## 3. Review in the task's thread

When Coder finishes and the check passes, the task waits for you. The chat gets one short line,
"waits for you", with a link; <Label>Waiting for you: 1</Label> above the chat opens <Label>For me</Label>.

Open the task on <Label>Chat and events</Label>. This is the task's thread: the brief of each step, what the agent
asked and reported, and your own talk with the lead agent about this task, in order. What waits for you sits at
the end of it, and you answer there:

- <Label>Accept</Label> or <Label>Apply changes</Label>, after you read the report and the diff;
- <Label>Return with a remark</Label>, and the agent reworks it with your words;
- a question from the agent, answered in place.

Write in the thread while the agent works, and the message goes to the agent. When no agent runs, it goes to the
lead agent, which answers about this task with the task in view: "why did it change the footer too?". The line
of your decision ("Changes applied to main (3 files)") lands in this thread, not in the main chat.

When a task is clear and its route is known, let it run without you: set <Label>How it runs</Label> to
<Label>Autonomous</Label> on the task or its epic, or ask the lead agent to. A person step is then passed on
behalf of whoever set it, and you are called only when a check fails, the criteria are not met or a step has no
way on. Keep <Label>Supervised</Label> where your decision matters. See
[Review and acceptance](../concepts/review-and-acceptance.md#supervised-or-autonomous).

## 4. A release as its own task

By the afternoon several tasks wait on staging. Write "make a release from everything on staging". The release
is one task that holds the others and goes through its own pipeline: a summary of what goes out, your rollout,
a wait for it to finish. It shows on the board, opens like any task, and has its own thread. When it ends, the
tasks it holds take the status you chose for released. Setting it up once is in
[Release many tasks at once](./release-many-tasks.md).

## 5. Stop and talk it over

Halfway through a refactor you doubt the approach. Write "stop the refactor tasks, I want to rethink this", or
pick the tasks on the board and press <Label>Stop and discuss</Label>. A running task stops with its working copy,
branch and session kept; a queued one goes back to the backlog. For one task, its thread opens; for several, one
new conversation does. Its first line says who stopped what.

Talk it over with the lead agent there. When you know what to do, change the task, or say so and let the lead
agent change it, then press <Label>Continue</Label> in the task's menu, or tell the lead agent to continue. The
agent goes on from where it stopped.

## A question that needs the web

The lead agent does not search the web or read pages itself: a page could carry instructions aimed at it, and it
holds the commands that change DuckDock. Ask it something only the web can answer, such as the latest version of
a tool, and it hands the question to a research task with a Researcher, which reads the web and names its
sources. The task waits in the backlog like any other; in <Label>Discuss</Label> it comes as a card you run.

## What stays yours

- Agents, pipelines, skills and project settings change only through a draft you save.
- Accepting, returning and undoing work, and deleting anything, need your yes.
- Changes reach your base branch only at a merge step after a person decided, or after an autonomous task passed
  every check.

## Next

- [Tasks](../concepts/tasks.md): the task panel, its thread and how a task moves.
- [For me and notifications](../using/for-me-and-notifications.md): how you hear that something waits.
- [Set it up by talking](../getting-started/ask-the-agent.md): changing DuckDock itself through the chat.
