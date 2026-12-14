---
title: For me and notifications
sidebar_label: For me and notifications
description: The For me page shows what waits for you. Your notification settings decide how you hear about it, with quiet hours and a daily digest.
---

# For me and notifications

Agents work on their own. Only decisions reach you. The **For me** page is where they wait, and your
notification settings decide how you hear about them.

## The For me page

Open **For me** on the rail. From top to bottom:

1. **Digest.** A summary of the last 24 hours (see [The daily digest](#the-daily-digest)), with **Week** to
   open the [Week view](./week.md), **Set up** for your settings and **Send to me** to get it now.
2. **Waiting for you.** One card per task that needs you, with the answer inside the card:

   | Card | What you do |
   |---|---|
   | The agent asks | Type the answer. The agent goes on with it. |
   | Done, waits to be accepted | **Accept**, or return it with a remark and the agent reworks it. |
   | Your decision is needed | Return it with directions on what to do next. |
   | The work stopped | Write to the agent; it starts from what you wrote. |

   Pull requests wait here too: a review asked of you, failed checks of your request, a problem a
   [watch](../concepts/step-types.md#watch) handed you with what it tried (**Give back to the watch** once you
   dealt with it), and a watched request that is green and waits for your merge.

3. **Harness improvements.** Proposals to change pipelines, prompts, skills or tools. See
   [Improving the harness](./improvements.md).
4. **Going on now** and **Finished recently.**

When people sign in to DuckDock, **Whose tasks** at the top switches between *Mine* (tasks you posted) and
*The whole team*. When nothing waits, the page
says so: the agents manage by themselves.

**Open the task** on a card shows the full report and the diff before you decide.

## Notification settings

Each person has their own. Open *Settings → Notifications*, or ask the lead agent to change them while you
talk.

### What to tell you and where

A table: one row per kind of event, one column per channel. Tick where each kind should reach you.

| Kind | When |
|---|---|
| Waits for your decision | Work to accept, or a decision on what to do next. |
| An agent asks | An agent stopped to ask you. |
| Returned or failed | A task stopped or a step did not pass. |
| Done | A task finished or was merged into its branch. |
| Token budget | A project spent 80% or all of its daily or weekly limit. |
| Improvement proposed | A change to a pipeline, an agent or a skill waits for a decision. |
| Daily digest | The summary once a day. |

| Channel | What it is |
|---|---|
| In DuckDock | The bell on the side rail. |
| Notification | A system notification while DuckDock is open. The browser asks once to allow it. |
| Chat | A message to a connected Slack, Telegram or Discord. |

By default decisions, questions, stops and budgets go to the bell and as a notification. *Done*,
improvements and the digest go to the bell only. Chat is off until you set it.

A notice closes by itself when the task leaves that state. What you did yourself does not notify you.

### Quiet hours

Turn on **Quiet hours** and pick *From* and *To* (22:00 to 08:00 by default), by this computer's clock.
Notifications and chat stay silent then. The bell keeps everything for you.

### Chat

To get messages in a chat:

1. Connect Slack, Telegram or Discord under *Settings → Connections* (see
   [Code hosts and services](./code-hosts-and-services.md)).
2. In *Chat*, pick the **Connection** and type the **Channel or chat**: a channel id in Slack or Discord, a chat
   id in Telegram.
3. Press **Save**, then **Send a test** and look in the chat.
4. Tick the *Chat* column for the kinds you want there.

If a message does not arrive, the section says *The last message did not arrive*, with the reason.

## The daily digest {#the-daily-digest}

Once a day DuckDock gathers the last 24 hours from its own records, with no model:

- tasks done and merged;
- tasks waiting for you, and agents' open questions;
- work that was returned, failed or stopped, with the reason;
- tokens by project and kind of work, against the day before.

It is on by default, at 09:00 by this computer's clock. In *Settings → Notifications → Daily digest*:

- **Send the digest** turns it on or off; **Time** sets when.
- The channels are in the *Daily digest* row of the table above.
- **Opening by a model** adds two or three sentences on top of the facts. It costs tokens. If the text holds a
  number the facts do not, the opening is left out.
- **Send now** gathers the last 24 hours and sends them at once.

If DuckDock was off at the time, the missed digest is sent once when it starts.

## What the lead agent hears

Separately from your own settings, a project chooses which task events the lead agent hears about: *Settings →
Project → Notifications*, *What the lead agent hears about*. Your chat gets a short line, "A task waits for you",
with links to the tasks. The lead agent does not start by itself for it and spends nothing: it gets the same
short list with your next message, and reads a task in full only when your message needs it. Ask it about a
waiting task and it proposes options. When you ask the lead agent to go on by itself once a task is accepted,
it comes back once, at that moment, to propose the next step. See
[Review and acceptance](../concepts/review-and-acceptance.md#when-a-task-needs-you).

## Commands

| Command | What it does |
|---|---|
| `notify.settings` | Your notification settings. |
| `notify.save` | Change them. |
| `notify.test` | Send a test message to your chat. |
| `digest.today` | The digest of the last 24 hours, as the For me page shows it. |
| `digest.send` | Send the digest now through your channels. |
