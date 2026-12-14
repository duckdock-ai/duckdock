# Project knowledge pages, search, skills, lessons, tool servers and plugins

## Knowledge

Knowledge is the plan, decisions and notes of a project. Agents get it before a task and search it while they
work. What an agent learns comes back as a page, and it stays a note until a person confirms it.

### Pages and areas

Knowledge is a tree of pages. An **area** is a page at the top level: a name and a line about what is in it.
Pages go under it. An agent sees the areas in the index and puts a new decision or note into the one that
fits.

A **diagram** is a page too: blocks, notes, groups and links with labels. Its text is the diagram in a compact
form for an agent, so versions, search and proposals work for it as for any page.

### What an agent gets

- **Pages attached to the task.** A task has up to ten knowledge pages. The task agent gets them in full, up
  to 24,000 characters together; a page that does not fit is named with the id to read it by.
- **Search while it works.** Agents search knowledge and read the section where the match was found, not the
  whole page.

### Where every change came from

Every version of a page keeps its source beside its text: who wrote it and where.

| Who | Where it points |
|---|---|
| *A person* | — |
| *Lead agent* | The conversation, and the message of yours that started that turn. |
| *Memory review* | The conversation, and the last message the review read. |
| A task agent | The task. |

The header of a page shows the source of its current version; its history shows the source of each. The
links go to the place: *Open the conversation at this message* opens the chat scrolled to that
message, *Open the task* opens the task.

An agent's change never lands unseen. When a turn of the lead agent, or a review of the conversation, wrote
to Knowledge, the conversation gets one short line with a link to every page it wrote:
*Saved to knowledge* *(needs your confirmation)*, or
*Remembered from the conversation*.

### What an agent wrote is a note until you confirm it

A page has a mark of confirmation by a person.

- What a person writes is confirmed at once. So is an agent's proposal that a person accepts.
- Everything an agent wrote by itself is *Not confirmed by a person* until a person confirms the
  page or edits it. That includes the lead agent and what a task brings back when it is done.
- Agents get unconfirmed pages with a mark and a rule: this is a note, not a decision of a person; check it
  against the code and the task, and do not cite it as a decision.

So text that got into Knowledge through an agent does not become an instruction for other agents by itself.

Unconfirmed pages wait for you on the For me
page and on the page itself:

- *Confirm* makes the page a rule of the project (`memory.confirm`).
- *Discard* takes the page back to the last version a person wrote or confirmed. A page no person
  ever confirmed is deleted (`memory.discard`).

Only a person can confirm or discard.

### Knowledge travels with the task

An edit of knowledge made by an agent inside a task is a **proposal**, not an entry. It behaves like the code
of the task in its working copy: the task sees its own edits, and everyone else reads the page as it was.

- When the task is done, everything that was not rejected goes into Knowledge, signed with the task and
  unconfirmed: finishing a task is not a person reading its knowledge.
- A proposal you accept in the task panel goes in confirmed (`proposal.accept`); one you reject is dropped
  (`proposal.reject`).
- Edits of other sections made in the meantime are merged. A collision in one section leaves the proposal open
  for a person.

The lead agent and people write into Knowledge at once, not through proposals. The lead agent's pages are
unconfirmed like any agent's.

A `knowledge` step is an agent that does not touch files: it compares pages with
the changes of the task and proposes edits. It is not required: any step can propose an edit with the same
tools.

### Search

#### By words

A page is cut into chunks: by `##` sections, and a long section into smaller parts. Chunks have their own
full-text index, rebuilt when the page changes. Search by words always works.

#### Search terms

So that a question finds a page written in other words or another language, a small model writes search
terms for each chunk once, in Russian and English. The terms go into the same full-text index. The model is
the setting `knowledge_terms_model` (`haiku` by default); empty turns this off.

#### By meaning

Search by meaning is optional. It is turned on by the setting `knowledge_embed_model`, and the
vector service is at `knowledge_embed_url` (a service that speaks the Ollama API). Vectors are
computed in the background and compared in the server process, with no separate store. The two lists, by
words and by meaning, are merged by rank.

Failures are not hidden. If the service does not answer, search goes by words and says so in the tool answer
and on a banner in *Knowledge*.

All three settings are in Configuration.

### Skills

Skills are instructions for a class of work that agents load when it fits. They live beside knowledge and are
described in Skills, tools and plugins.

## Skills, tools and plugins

Three ways extend what agents and DuckDock can do:

| | What it is | Runs code |
|---|---|---|
| **Skill** | Instructions for a class of work, in a `SKILL.md`. Agents load it when it fits. | No |
| **Tool server** | An MCP server whose tools agents may call. | Yes, as a separate program |
| **Plugin** | Code that adds step types, services, commands, task fields and interface parts. | Yes, inside the server |

### Skills

A skill is a folder with a `SKILL.md`, in the format Claude Code and other agents share. Skills come from
several places, in order of precedence: the project repository, the DuckDock library (`skills/` in the data
folder), the user's folder and plugins, with the skills built into DuckDock last.

- A skill is on or off for the whole DuckDock. One that is off is visible in the list but reaches no run.
- A pipeline step can attach skills to its agent; a task can carry skills of its own.
- Only library skills can be edited and deleted in DuckDock; the others are changed where they came from.
- A skill is installed from a git repository or a folder in two steps: `skill.inspect` downloads the source
  into quarantine and checks every file; `skill.install` installs what was chosen, only with a person's
  consent. A skill with findings is not installed.
- A person can pin a skill so that agents do not change it.
- Each skill opens as its own page under *Settings → Skills*: where it comes from, its file, how often agents
  loaded it, its files and, for library skills, the history of changes.

Built-in skills include `doubt`, which a work step turns on with its `doubt` setting (see
Doubt before handing over).

#### Lessons from finished work

Lessons are off by default. Like any background model work, they run only when you turn them on:
*Learn from the agents' work* in *Settings › Skills* (the setting
`learning`).

When they are on, a background review starts after an agent run that ended well, once enough tool calls have
passed (`learning_interval`, 10 by default; `0` leaves only the review you start by hand). The
review is a fork of that agent's session, so it reads the whole conversation from the cache, and it works what
the run taught into the skill library: a correction from a person or a reviewer, a non-obvious technique that
worked, a mistake in a loaded skill. Environment failures, ways around a refusal and one-off wishes are not
saved.

- The text an agent writes into a skill is first checked for danger, and on a finding is not saved at all.
- An agent does not change a skill pinned by a person, or a skill of the project, the user or a plugin.
- Every change is journaled (`skill.history`) and can be rolled back (`skill.rollback`).
- The task feed has a line after every review: what was saved, or that there was nothing, and what the review
  cost. Its tokens are counted as *Lessons*.
- A skill made this way is marked as learned in the project and offered to every agent of that project.
- A learned skill nobody has loaded or changed for 14 days is marked as not used for a while; after 30 days
  DuckDock turns it off and marks it archived. Turning it on brings it back. Pinned skills are never archived.
- To run the review by hand, choose *Review the work and update skills* in the task menu
  (`task.learn`). This works whether lessons are on or off.

A work step can turn the review off for itself with its *Lessons review* setting
(*Never*), since small edits teach nothing. See Configuration.

What lessons do for one task, the improvement loop does for the whole project: it
proposes changes to pipelines, prompts, skills and tools for a person to accept.

### Tool servers

A tool server is an MCP server. Add it under *Customize* with an address or a command to run; DuckDock connects
to it and shows which tools it offered. A step can narrow its agent to some of the tool servers with its
limits.
DuckDock can search the public MCP Registry and fill in the server for you (`mcp_registry.search`,
`mcp_registry.install`), and checks a server with `tool_server.check`.

A server started by a command runs on this machine with its environment, outside the agents' sandbox. Add one
only if you trust its author.

### Plugins

A plugin adds to DuckDock through the same contract the built-in parts use. The built-in step types, services
and performers are plugins themselves. A plugin can add:

- a step type, with its outcomes, settings and the code that performs it;
- a service, with its connection form, ready actions and events that start tasks;
- a command, which then reaches the interface, HTTP, the command line, the lead agent and the outside
  connection like any other;
- a tool for agents, task fields, actions and badges, settings, its own data and its own tab in the
  interface.

A plugin lives in `plugins/<id>/` in the data folder, with a `plugin.json` that is read without running the
plugin. It is off until a person who manages DuckDock turns it on (`plugin.enable`); `plugin.disable` takes
what it added away at once. Plugins install from a folder or a git repository (`plugin.install`).

**Plugins are not sandboxed.**
A plugin's code runs inside the server process with everything the server can reach. Turning a plugin on is
trusting its author. The lead agent asks before turning one on.

How to write one, step by step: Write a plugin.
