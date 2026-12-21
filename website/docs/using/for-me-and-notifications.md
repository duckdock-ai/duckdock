---
title: For me and notifications
sidebar_label: For me and notifications
description: The For me page shows what waits for you. Your notification settings decide how you hear about it, with quiet hours and a daily digest.
---

# For me and notifications

Agents work on their own. Only decisions reach you. The <Label>For me</Label> page is where they wait, and your
notification settings decide how you hear about them.

## The For me page

The rail on the left shows For me, Board, Live, then Knowledge, Agents and Pipelines; State, Week, Project
review, Pull requests, Examples and Customize sit in <Label>More sections</Label>. Hovering a button names it with
its keys: <kbd>G</kbd> then a letter opens a screen (<kbd>G</kbd> <kbd>F</kbd> For me, <kbd>G</kbd> <kbd>B</kbd> the
board, <kbd>G</kbd> <kbd>,</kbd> Settings). <kbd>?</kbd> lists them all.

Open <Label>For me</Label> on the rail, or press <Label>Waiting for you: 1</Label> above the chat. The page heading,
that line and the number on the rail count the same: every task, question, pull request, knowledge page, problem
report and harness proposal on the page. The line in the header across all projects adds up the same count for every project. The line is hidden when nothing waits; a section with nothing in it is
not shown. The same cards also sit at the end of each task's thread, on its
<Label>Chat and events</Label> tab. From top to bottom:

1. **<Label>Waiting for you</Label>.** One card per task that needs you, with the answer inside the card:

   | Card | What you do |
   |---|---|
   | <Label>The agent asks</Label> | Type the answer. The agent goes on with it. |
   | <Label>Done, waits to be accepted</Label> | <Label>Accept</Label>, or return it with a remark and the agent reworks it. |
   | <Label>Your decision is needed</Label> | Return it with directions on what to do next. |
   | <Label>The work stopped</Label> | Write to the agent; it starts from what you wrote. |

   When two or more tasks wait only to be accepted and are alike, they share one row: <Label>5 tasks are ready,
   all green, none touch risky paths</Label> with <Label>Accept all</Label>. A task joins that row when its agent
   reported it finished, every check was really run and passed, nothing its report names is missing, it touches
   none of the project's [risky places](../concepts/rules.md) and no hold stands on the decision. Anything else keeps
   its own card, and a card that waits to be accepted says in one line why it is not in the row, for example
   <Label>Changes a risky path: db/0001.sql</Label> or <Label>Its checks did not run</Label>. A click on the row opens the tasks one by one. <Label>Accept all</Label> accepts each task the way
   its own <Label>Accept</Label> does: each goes through its own merge and, on a conflict, its own conflict route,
   and one <Label>Undo</Label> takes them all back while the acceptance waits to be carried out. The lead agent can
   do the same with the commands `task.ready_to_accept` and `task.accept_ready`, after you agree.

   Above the cards, <Label>Questions from agents</Label> lists what agents asked to be allowed to do, with the
   answers of [Permissions and questions](../concepts/permissions.md).

   Pull requests wait here too: a review asked of you, failed checks of your request, a problem a
   [watch](../concepts/step-types.md#watch) handed you with what it tried (<Label>Give back to the watch</Label>
   once you dealt with it), and a watched request that is green and waits for your merge.

2. **<Label>Knowledge waiting for confirmation</Label>.** See [below](#knowledge-waiting-for-confirmation).
3. **<Label>Problems agents reported</Label>.** What task agents marked as broken in their task or in the
   environment while they went on working, one group per task and one for the environment of the project; the
   same report is counted in one line. <Label>Dealt with</Label> closes a group. See
   [Reporting a broken task or environment](../concepts/agents-and-connections.md#reporting-a-broken-task-or-environment).
4. **<Label>Harness improvements</Label>.** Proposals to change pipelines, prompts, skills or tools, each folded to
   its title, the first line of why and <Label>Accept</Label>; the rest opens on a click. See
   [Improving the harness](./improvements.md).
5. **<Label>Going on now</Label>** and **<Label>Finished recently</Label>**. Each finished task carries chips for the
   pages and files it made, and where its work went: the branch, the pull request or the merge.

When people sign in to DuckDock, <Label>Whose tasks</Label> at the top switches between <Label>Mine</Label>
(tasks you posted) and <Label>The whole team</Label>. When nothing waits, the page says so: the agents manage by
themselves. With several projects, <Label>This project</Label> and <Label>All projects</Label> switch between this
project and every project at once, one section per project; a task of another project opens beside the page,
without leaving this one.

The page holds only what needs you. What changed over the days is on <Label>State</Label> under <Label>More sections</Label> on the rail and in the
[Week view](./week.md); the [daily digest](#the-daily-digest) comes through your channels.

<Label>Open the task</Label> on a card shows the full report and the diff before you decide.

### Knowledge waiting for confirmation {#knowledge-waiting-for-confirmation}

Pages that agents wrote to the project [knowledge](../concepts/knowledge.md) and no person has confirmed yet.
Until you confirm them, other agents read them as notes, not as rules. Each page shows where it came from, with
a link to the conversation message or the task. <Label>Accept</Label> makes it a rule of the project; <Label>Return with a remark</Label> sends what to fix to the lead agent in the chat;
<Label>Discard</Label> takes the page back to the last version a person wrote or confirmed, or deletes a page
no person ever confirmed.

## Notification settings

Each person has their own. Open <Label>Settings › Notifications</Label>, or ask the lead agent to change them
while you talk.

### What to tell you and where

<Label>What to tell you and where</Label> is a table: one row per kind of event, one column per channel. Tick
where each kind should reach you.

| Kind | When |
|---|---|
| <Label>Waits for your decision</Label> | Work to accept, or a decision on what to do next. |
| <Label>An agent asks</Label> | An agent stopped to ask you. |
| <Label>Returned or failed</Label> | A task stopped or a step did not pass. |
| <Label>Done</Label> | A task finished or was merged into its branch. |
| <Label>Token budget</Label> | A project spent 80% or all of its daily or weekly limit. |
| <Label>Improvement proposed</Label> | A change to a pipeline, an agent or a skill waits for a decision. |
| <Label>Daily digest</Label> | The summary once a day. |

| Channel | What it is |
|---|---|
| <Label>In DuckDock</Label> | The bell on the side rail. |
| <Label>Notification</Label> | A system notification while DuckDock is open. The browser asks once to allow it. |
| <Label>Chat</Label> | A message to a connected Slack, Telegram or Discord. |

By default decisions, questions, stops and budgets go to the bell and as a notification. Finished tasks,
improvements and the digest go to the bell only. Chat is off until you set it.

A notice closes by itself when the task leaves that state. What you did yourself does not notify you.

### Quiet hours

Turn on <Label>Quiet hours</Label> and pick <Label>From</Label> and <Label>To</Label> (22:00 to 08:00 by
default), by this computer's clock. Notifications and chat stay silent then. The bell keeps everything for you.

### Chat

To get messages in a chat:

1. Connect Slack, Telegram or Discord in <Label>Settings › Connections</Label> (see
   [Code hosts and services](./code-hosts-and-services.md)).
2. In <Label>Chat</Label>, pick the <Label>Connection</Label> and type the <Label>Channel or chat</Label>: a
   channel id in Slack or Discord, a chat id in Telegram.
3. Press <Label>Save</Label>, then <Label>Send a test</Label> and look in the chat.
4. Tick the <Label>Chat</Label> column for the kinds you want there.

If a message does not arrive, the section says <Label>The last message did not arrive</Label>, with the
reason.

## The daily digest {#the-daily-digest}

Once a day DuckDock gathers the last 24 hours from its own records, with no model:

- tasks done and merged;
- what waits for you: tasks, agents' open questions, and pages of knowledge to confirm;
- work that was returned, failed or stopped, with the reason;
- tokens by project and kind of work, against the day before.

It is on by default, at 09:00 by this computer's clock. In <Label>Settings › Notifications</Label>, under
<Label>Daily digest</Label>:

- <Label>Send the digest</Label> turns it on or off; <Label>Time</Label> sets when.
- The channels are in the <Label>Daily digest</Label> row of the table above.
- <Label>Opening by a model</Label> adds two or three sentences on top of the facts. It costs tokens. If the
  text holds a number the facts do not, the opening is left out.
- <Label>Send now</Label> gathers the last 24 hours and sends them at once.

If DuckDock was off at the time, the missed digest is sent once when it starts.

## What the lead agent hears

Apart from your own settings, a project chooses which task events the lead agent hears about:
<Label>Settings › Project settings › Notifications</Label>, <Label>What the lead agent hears about</Label>.
Your chat gets a short line, "A task waits for you:", with links to the tasks. The lead agent does not start by
itself for it and spends nothing: it gets the same short list with your next message, and reads a task in full
only when your message needs it. Ask it about a waiting task and it proposes options. When you ask the lead
agent to go on by itself once a task is accepted, it comes back once, at that moment, to propose the next step.
See
[The lead agent](../concepts/lead-agent.md#it-stays-quiet-until-you-write).

## Commands

| Command | What it does |
|---|---|
| `notify.settings` | Your notification settings. |
| `notify.save` | Change them. |
| `notify.test` | Send a test message to your chat. |
| `digest.today` | The digest of the last 24 hours. |
| `digest.send` | Send the digest now through your channels. |
| `memory.confirm`, `memory.discard` | Confirm or discard a page an agent wrote. |
