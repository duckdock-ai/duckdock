# Project knowledge pages, search, skills, lessons, tool servers and plugins

## Knowledge

Knowledge is the plan, decisions and notes of a project. Agents get it before a task and search it while they
work. What an agent learns comes back as a page, and it stays a note until a person confirms it.

### Pages and areas

Knowledge is a tree of pages. An **area** is a page at the top level: a name and a line about what is in it.
Pages go under it. An agent sees the areas in the index and puts a new decision or note into the one that
fits.

A **diagram** is a page too: blocks, notes, groups and links with labels. Its text is the diagram in a compact
form for an agent, so versions, search and proposals work for it as for any page. Every diagram, on a page, in a
task or on the project's *State* screen, opens *Full screen* with zoom and pan.

A task keeps the diagrams it draws. When its change makes a project diagram stale, the task agent edits that
diagram, and the edit becomes a proposal of the task: its Knowledge tab draws the proposed diagram above the text
diff. A person or the lead agent accepts it, or it lands with the task. See
Task agents.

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

- *Accept* makes the page a rule of the project (`memory.confirm`).
- *Return with a remark* sends what to fix to the lead agent in the chat; the page keeps waiting.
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

Agents search four kinds of knowledge with one search (`memory_search`, and `memory_read` to read a finding):

| Source | What is in it | Marked as |
|---|---|---|
| **Pages** | The knowledge pages of the project | `rule` when a person confirmed the page, `note` otherwise |
| **Documents** | Files of the repository: README and `docs/` when turned on, in every format DuckDock reads | `note`, as of a commit of the main branch |
| **Past tasks** | Done and stopped tasks: what was asked, the report and hand-off, the review, the decisions and what people said | `history` |
| **Conversations** | Earlier conversations with the lead agent: the questions, the final answers, what was decided and saved | `history` |

Every finding says which it is, so an agent follows a rule, checks a note against the code and treats history
as past work that may be out of date. Raw tool output and run logs are never indexed. Search is per project, so
findings follow the access to the project.

#### Documents of the repository

Documents stay in the repository and are read from the main branch: nothing is copied into knowledge. The first run turns them on by
itself; otherwise turn them on under *Documents* on the *Knowledge* screen, where
*Change* edits the masks, or with the command `knowledge.documents` and a list of globs (README and `docs/` by default). `AGENTS.md` and `CLAUDE.md` are never taken: agents get them
as rules already. A file is read again only when its content on the main branch changes: when DuckDock
starts, when a task starts and when a task is done.

These formats are read out of the box; a plugin adds others with `api.documentParser`:

| Format | How it is read |
|---|---|
| Markdown and text (`.md`, `.txt`, `.rst`, `.adoc`) | As written; headings become the sections of the search. |
| PDF | Page by page, so a finding cites the page (`section p12: page 12`). A scanned page is read by the pictures model. |
| Word (`.docx`) | As plain text, with its pictures read by the pictures model. |
| Excel (`.xlsx`) and CSV (`.csv`, `.tsv`) | Every sheet becomes a table under its name, up to 2,000 rows and 60 columns. |
| PowerPoint (`.pptx`) | Slide by slide, in the order of the deck: the title, the text, the tables, the pictures and the speaker notes. |
| HTML (`.html`) | Headings, lists, tables and code; scripts, navigation and hidden text are left out. |
| Pictures and screenshots (`.png`, `.jpg`, `.gif`, `.webp`) | A description and the text in the picture, written by the pictures model. |

An encrypted file or one over 20 MB is listed as left out, with the reason.

##### Pictures and scanned pages

Pictures are read by a model that sees pictures, once: when the document is added or changes. The model writes what
the picture shows and every word in it, or the text of a scanned page, and that text is searched like any other. A
picture that was read once is never read again, in any project. The original stays in the repository: an agent
that reads a picture with `memory_read` gets the description and the picture itself, and the document's panel
on the *Knowledge* screen opens it.

Reading pictures is paid background work, so it is off until you choose a model for it: *Settings* →
*Model for each kind of work* → *Pictures* (the role `pictures` of `serviceModel.set`). It runs
through your connections and counts in the spend of the project and of the connection; when the budget of the
project or the connection is spent, it stops and goes on later. A document with more pictures and scanned pages
than `knowledge_pictures_cap` (20) waits with the estimated price until you press
*Read them* (`knowledge.document_read`).

##### How a document was read

*Documents* on the *Knowledge* screen lists every file with its parts. A row shows a state
only when something needs a look: a file that could not be read, pictures waiting for your yes, pictures that were
not read, or parts left out. A row opens a side panel with how the file was read: its parts and pages, what the
pictures model read, and what was left out and why: a picture too small or in a format a model does not take, a
sheet cut at the limit, hidden text of a page, pictures a page only links to, no pictures model, a spent budget, a
failed reading, or pictures waiting for your yes.

#### Knowledge about the files an agent touches

A page that names a file or a folder in backquotes (`` `src/billing/fees.ts` ``) reaches the agent that opens,
edits or runs that file, once per session, the same way the rules of a folder do. A confirmed standard or
gotcha comes whole; any other page comes as a pointer. A page that names many paths is an overview and is left
out.

#### At the start

A task agent starts with a short list of what is related to its task, as pointers with the section that
matched, from the same search. A new conversation with the lead agent starts with a pointer to earlier
conversations on the same subject when they are among the first findings.

#### By words, terms and meaning

Every source is cut into chunks by sections, with the path of headings (`Payments › Refunds`). Search by
words always works. So that a question finds text written in other words or in another language, the model
of a connection writes search terms for every chunk once, in English and, when the chunk is in another language, in that language too, so a question in English finds every chunk (the role `terms` of `serviceModel.set`; on a
connection that does not serve that model, its cheapest one).

Search by meaning is optional and runs through a connection with the OpenAI API: Ollama, LM Studio, vLLM or a
cloud service. Choose the connection and the model in *Settings* → *Knowledge* → *Search by meaning*, or with `knowledge.vectors`; the
model answers a real request before anything is saved. A local model is the default; a connection that is
not on this machine is marked, because the text of the knowledge goes there, and the lead agent asks a person
before choosing it. `bge-m3` finds text written in another language than the question. The lists by words
and by meaning are merged by rank.

Failures are not hidden. If the service does not answer, search goes by words and says so in the tool answer
and in Knowledge.

#### Text that gives orders

Text from documents, tasks and agents may try to give orders to an agent. Invisible characters are taken out
of what is searched, and a chunk whose text reads like instructions (ignore the earlier rules, speak as the
system, send secrets out, hidden HTML) is marked in every finding and listed for a person in Knowledge →
search. The mark is a signal, not a block: what agents may do is set by the rights of their step and by a
person's confirmation.

All settings are described in Configuration.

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
- Your own skills (`~/.claude/skills`, `~/.agents/skills`) and the skills of plugins can also be turned off
  as a whole with the switch beside their group on the Skills page (`skill.source`); skills added there later stay
  off too.
- A pipeline step can attach skills to its agent; a task can carry skills of its own.
- Only library skills can be edited and deleted in DuckDock; the others are changed where they came from.
- A skill is installed from a git repository or a folder in two steps: `skill.inspect` downloads the source
  into quarantine and checks every file; `skill.install` installs what was chosen, only with a person's
  consent. A skill with findings is not installed.
- A person can pin a skill so that agents do not change it.
- Each skill opens as its own page under *Settings → Skills*: where it comes from, its file, how often agents
  loaded it, its files and, for library skills, the history of changes.

Built-in skills include `doubt`, which a work step turns on with its `doubt` setting (see
Doubt before handing over). Every task agent gets the built-in
skill `duckdock-worker` without anyone picking it (see Task agents).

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
