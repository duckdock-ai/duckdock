---
title: The lead agent
description: What the lead agent in the chat does, what it reads, when it speaks, and how sending now and stopping work.
---

# The lead agent

The lead agent is the agent you talk to in the chat beside every screen of a project. It reads the project,
creates tasks, gives each one to an agent or a pipeline and tells you how things stand. Everything you can do in
the interface it can do through the same commands, so you can run your work from the chat; see
[Working through the main chat](../guides/main-chat.md). It never writes code. Work that changes
files, or that takes a lot of reading, becomes a task for a [task agent](./agents-and-connections.md).

A task the lead agent creates goes to the backlog and waits there, whatever the mode. It starts when you ask the
lead agent to start it, say go, or move it yourself.

## Your conversations and a task's thread

Each person has their own conversations with the lead agent in each project. Others see one only when its owner
shares it (<Label>Share with everyone in the project</Label> in the list of conversations), and the lead agent acts
with the rights of the person it answers, never more. Two people can talk to it at the same time.

Besides the main chat, each person has one thread with the lead agent per task: the task's
<Label>Chat and events</Label> tab. There the lead agent answers about that task with the task in view, what waits
for you on the task is answered in place, and the line of your decision lands. The main chat keeps a link to the
task. See [The task's thread](./tasks.md#the-tasks-thread).

A task, pull request, commit or knowledge page named in a reply becomes a live chip. A task chip is followed by
what the task made: a chip for each knowledge page or diagram it wrote and for each file its agents wrote, which
opens the page or the file beside the chat. The same chips stand under <Label>Made in this task</Label> on the
task's <Label>Overview</Label> and <Label>Report</Label>, and beside each row of <Label>Finished recently</Label> on
<Label>For me</Label>. They come from one record, the one the context panel lists as a conversation's outputs
(`task.outputs`).

When the lead agent changes several things of one kind in one answer, they share one card in the chat:
"Created 4 tasks", the titles, and <Label>Open</Label>. In a shared conversation the card names the person it
acted for.

## Several projects from one chat

A conversation belongs to the project you started it in, its home project, but the lead agent works across
every project of DuckDock from it. Ask "change the schedules API in server, then show it in web" and it creates a
task in each project, the web one waiting for the server one, without you switching projects.

- Everything it creates or changes goes to the home project unless it names another one. Every tool and command
  that works in a project takes the project by name.
- A name it does not know is refused with the list of projects; when two projects could fit, it asks you which.
- Every card, proposal and draft about another project carries that project's name, so you see where a change
  lands before and after it is made.
- In <Label>Discuss</Label> a task in another project always comes as a proposal card, even when you asked for
  it: you press <Label>Do it</Label> once you see the project is right.

## What it can do

The lead agent works through the same named commands as the interface. Each command has one rule for it:

| Rule | What it means |
|---|---|
| free | It runs the command. |
| ask | It runs the command only after you agree. Commands that remove something are *ask* by default. |
| draft | It never saves the change itself. It shows you a [draft](./drafts.md), and the change is saved only when you say yes. |
| never | The command is closed to it: commands that carry or return secrets, and the chat itself. |

Agents, pipelines, statuses, skills, project settings, scheduled starts and environments belong to you, so
their commands are *draft* for the lead agent. Decisions that are yours (accepting work, people and roles, the
settings of DuckDock itself) go through a question in the chat and run on your behalf once you agree. When
nobody is at the screen, such commands do not run.

### How much it does on its own

Every conversation has a mode, a switch above the message field (<Label>How much the agent does on its own</Label>).
A new conversation starts in <Label>Discuss</Label>.

| Mode | What happens to a command that changes something |
|---|---|
| <Label>Discuss</Label> | It is not run. It goes on a proposal card in the chat; all the changes of one answer share one card, and <Label>Do it</Label> runs them once, on your behalf. |
| <Label>Plan</Label> | It is not run. The agent proposes it as a draft: you see the filled form and save it or say what to change. |
| <Label>Do</Label> | The agent works on its own and asks only before removing something and before your decisions. |

Only a person changes the mode.

### A goal with a deadline or a budget

You can hand the lead agent work to carry on by itself: "finish the epic by 18:00, at most $20". It sets a goal for this conversation. The goal is your go for the backlog tasks it covers, so the lead starts them without asking again; it still asks before what belongs to you, and it works with your rights. DuckDock wakes it when a task is done, gets stuck, fails a check or a person answers, and every 15 minutes. The goal shows under the chat header and on top of the State screen, with **Stop**. At the deadline, at the budget, when the epic is done or when you press **Stop**, the lead stops and one report appears in the conversation: what is done, what is left, what was spent and which decisions wait for you. The budget counts everything the project spends from the moment the goal is set, and for an epic with tasks in other projects, what those projects spend too; tasks already running finish on their own.

## Where it runs

The lead agent runs on any working connection, like a task agent. Its model, its connection and its runtime
(<Setting>chat_runtime</Setting>: Claude Code, Codex or DuckDock's own) are set in
<Label>Settings › Models</Label>, under <Label>Model for each kind of work</Label>. When the connection cannot serve that
runtime, or its program is not installed, the lead agent moves to DuckDock's own runtime, then to the runtime
of the connection. So with only an OpenAI key, or your own OpenAI-compatible server, the chat works on
DuckDock's own runtime. On Codex it answers without streaming and takes your next message as a new turn.

A task agent with no connection and no model of its own runs on the lead agent's connection and model, so
choosing a model for the chat (or <Label>Use it</Label> on a model) moves those agents too. When the lead's connection does
not work, they take the first working connection in the order the connections were added.

## What it reads

The lead agent reads the folders of DuckDock's projects: its home project's and every other project's. Its file
tools (`Read`, `Grep`, `Glob`) are refused for any path outside them; it is told to propose a task instead, and a
Researcher reads that place for you. With more than one project, the start of a conversation names every project
with its folder.
It has no shell, no file writes, no web access and no sub-agents.

To know DuckDock itself, it reads the built-in skill `duckdock` with `skill_read`: a map of references about
tasks, pipelines and step types, forks and joins, rules, permissions, evidence, pull requests, knowledge,
agents, settings and troubleshooting. The references are made from these pages and from the step types
themselves, so they say what this version of DuckDock does. Turn the skill off under skills, and the lead
agent's prompt stops pointing to it.

Its own turns are kept short on purpose. Every step it takes sends the whole conversation to the model again,
so long reading goes into a task: more than a few files, anything outside the projects, a study of a
repository that is not a project here, or writing several files or skills. A Researcher reads and reports, a Coder changes files, and the
lead agent brings back what they found.

When a repository is not trusted (the project setting `repo_settings` is off, the default), the lead agent
starts without the repository's Claude Code settings: no hooks, permission rules or tool servers from
`.claude/settings.json`. DuckDock gives it the repository's `AGENTS.md` and `CLAUDE.md` itself. Only a person
can turn `repo_settings` on; the lead agent cannot, even from a draft you saved.

## It stays quiet until you write

Task events never start the lead agent. A finished task, an agent's question or a stopped step does not cost
a single token of the lead agent.

- **A line in the chat.** When a task starts waiting for you, the chat gets a short line,
  "A task waits for you:", with links that open each task on its thread. Lines that arrive within a few seconds
  are gathered into one. Above the chat, <Label>Waiting for you: 1</Label> counts everything that waits for you
  and opens <Label>For me</Label>.
- **A mailbox for your next message.** When you write next, the lead agent gets a short note from DuckDock
  before your words: which tasks changed state since its last answer, and what you decided about them in the
  meantime (accepted, returned, archived). It is told the person already sees them, and it reads a task in
  full only when your message needs it.
- **Which events it hears about** is a setting of the project: <Label>Settings › Project settings › Notifications</Label>,
  <Label>What the lead agent hears about</Label>. By default it hears about decisions, questions and stops, and
  not about finished tasks. How you yourself are told is your own
  [notification settings](../using/for-me-and-notifications.md).

There is one exception. When you ask the lead agent to go on by itself once a task is accepted (for example,
"when the research is accepted, propose the agents it suggests"), it notes what it means to do. When you accept
that task in the same conversation, DuckDock brings the plan back to it once. It then says in a sentence or two
what it proposes next and waits for your go.

## Cost

A few things keep its turns cheap:

- **A longer cache after a pause.** When you write after more than five minutes of quiet, the turn keeps the
  prompt cache for an hour instead of five minutes (on Anthropic models), so the next reply after another
  pause reads the conversation from the cache. An hour-long cache write costs more, and DuckDock counts it that
  way: see [Tokens and spending](./tokens-and-spend.md).
- **A small starting tool set.** Only the tools it uses all the time are loaded with every turn. The rest it
  finds by name with a tool search when it needs one.
- **No sub-agents.** The `Agent` tool is closed to it.
- **The limits hold it.** When the project's daily or weekly token limit is used up, the lead agent does not
  answer until the limit frees up or is raised. See [Tokens and spending](./tokens-and-spend.md#limits).

## Remembering a conversation

The lead agent remembers two kinds of facts between conversations. Facts about the project go to
[Knowledge](./knowledge.md). Facts about you go to your notes, which you see and edit in
<Label>Settings › General</Label>, <Label>What the lead agent remembers about you</Label>.

It writes them when you say something worth keeping. It can also reread a conversation in the background:
<Label>Review of a conversation</Label> in the same place sets how many of your messages pass between two
reviews. It is off by default (<Setting>chat_memory_interval</Setting> is `0`), because it is model work you
did not ask for. When it is on, it runs in every mode, <Label>Discuss</Label> and <Label>Plan</Label> too, in one short
call on the small model of the knowledge search terms. It saves with the rights of the person whose conversation
it is, so it never writes what that person could not. What it keeps shows as a line in the conversation, and what
it writes to Knowledge waits for your confirmation. The command `conversation.remember` runs it by hand.

## Talking while it works

While the lead agent is answering, you can keep writing.

- **Enter queues** a message. It shows above the input as <Label>Queued — the agent reads it at its next step</Label>.
- **<Label>Send now</Label>** on a queued message (or Cmd+Enter on macOS, Ctrl+Enter elsewhere) moves it to
  the front and interrupts the current turn. The agent keeps the work it has done so far and reads your message
  at once. If the agent was waiting on a question it asked you, your message replaces the answer.
- **<Label>Cancel</Label>** takes a queued message off the queue and puts its text back into the input.
- **Esc or <Label>Stop</Label>** stops the answer. What the agent wrote so far stays in the chat, marked as
  stopped, and its next turn is told how much of it you saw. Nothing starts by itself after a stop: every
  queued message of yours goes back into your input field with its pictures.

The same from a script or the command line: `chat.send_now`, `chat.unqueue` and `chat.stop`.

### Side questions

Start a message with `/btw` to ask a side question. The agent answers beside the chat, without stopping its
work and without adding to the conversation.

## Commands

| Command | What it does |
|---|---|
| `chat.send` | Send a message to the lead agent of a project. |
| `chat.send_now` | Deliver a queued message now, interrupting the current turn. |
| `chat.unqueue` | Take a message off the queue. |
| `chat.stop` | Stop the answer; queued messages go back to their authors. |
| `chat.compact` | Compact the conversation now. |
| `chat.clear` | Start a new conversation. |
| `conversation.update` | Rename, archive, or set the mode of a conversation. |
| `conversation.remember` | Review a conversation for facts to keep, now. |
