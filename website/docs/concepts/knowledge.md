---
title: Knowledge
description: The plan, decisions and notes of a project, how agents get and search them, where every change came from, and why what an agent wrote waits for a person.
---

# Knowledge

Knowledge is the plan, decisions and notes of a project. Agents get it before a task and search it while they
work. What an agent learns comes back as a page, and it stays a note until a person confirms it.

## Pages and areas

Knowledge is a tree of pages. An **area** is a page at the top level: a name and a line about what is in it.
Pages go under it. An agent sees the areas in the index and puts a new decision or note into the one that
fits.

![A decision page in the Knowledge screen, with favourites and the tree of areas on the left](/img/screens/knowledge.png)

A **diagram** is a page too: blocks, notes, groups and links with labels. Its text is the diagram in a compact
form for an agent, so versions, search and proposals work for it as for any page. Every diagram, on a page, in a
task or on the project's <Label>State</Label> screen, opens <Label>Full screen</Label> with zoom and pan.

A task keeps the diagrams it draws. When its change makes a project diagram stale, the task agent edits that
diagram, and the edit becomes a proposal of the task: its Knowledge tab draws the proposed diagram above the text
diff. A person or the lead agent accepts it, or it lands with the task. See
[Task agents](./task-agents.md).

## What an agent gets

- **Pages attached to the task.** A task has up to ten knowledge pages. The task agent gets them in full, up
  to 24,000 characters together; a page that does not fit is named with the id to read it by.
- **Search while it works.** Agents search knowledge and read the section where the match was found, not the
  whole page.

## Where every change came from

Every version of a page keeps its source beside its text: who wrote it and where.

| Who | Where it points |
|---|---|
| <Label>A person</Label> | — |
| <Label>Lead agent</Label> | The conversation, and the message of yours that started that turn. |
| <Label>Memory review</Label> | The conversation, and the last message the review read. |
| A task agent | The task. |

The header of a page shows the source of its current version; its history shows the source of each. The
links go to the place: <Label>Open the conversation at this message</Label> opens the chat scrolled to that
message, <Label>Open the task</Label> opens the task.

An agent's change never lands unseen. When a turn of the lead agent, or a review of the conversation, wrote
to Knowledge, the conversation gets one short line with a link to every page it wrote:
<Label>Saved to knowledge</Label> <Label>(needs your confirmation)</Label>, or
<Label>Remembered from the conversation</Label>.

## What an agent wrote is a note until you confirm it

A page has a mark of confirmation by a person.

- What a person writes is confirmed at once. So is an agent's proposal that a person accepts.
- Everything an agent wrote by itself is <Label>Not confirmed by a person</Label> until a person confirms the
  page or edits it. That includes the lead agent and what a task brings back when it is done.
- Agents get unconfirmed pages with a mark and a rule: this is a note, not a decision of a person; check it
  against the code and the task, and do not cite it as a decision.

So text that got into Knowledge through an agent does not become an instruction for other agents by itself.

Unconfirmed pages wait for you on the [For me](../using/for-me-and-notifications.md#knowledge-waiting-for-confirmation)
page and on the page itself:

- <Label>Accept</Label> makes the page a rule of the project (`memory.confirm`).
- <Label>Return with a remark</Label> sends what to fix to the lead agent in the chat; the page keeps waiting.
- <Label>Discard</Label> takes the page back to the last version a person wrote or confirmed. A page no person
  ever confirmed is deleted (`memory.discard`).

Only a person can confirm or discard.

## Knowledge travels with the task {#knowledge-travels-with-the-task}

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

A [`knowledge` step](./step-types.md#knowledge) is an agent that does not touch files: it compares pages with
the changes of the task and proposes edits. It is not required: any step can propose an edit with the same
tools.

## Search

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

### Documents of the repository

Documents stay in the repository and are read from the main branch: nothing is copied into knowledge. The first run turns them on by
itself; otherwise turn them on under <Label>Documents</Label> on the <Label>Knowledge</Label> screen, where
<Label>Change</Label> edits the masks, or with the command `knowledge.documents` and a list of globs (README and `docs/` by default). `AGENTS.md` and `CLAUDE.md` are never taken: agents get them
as rules already. A file is read again only when its content on the main branch changes: when DuckDock
starts, when a task starts and when a task is done.

These formats are read out of the box; a [plugin](./skills-and-plugins.md) adds others with `api.documentParser`:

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

#### Pictures and scanned pages

Pictures are read by a model that sees pictures, once: when the document is added or changes. The model writes what
the picture shows and every word in it, or the text of a scanned page, and that text is searched like any other. A
picture that was read once is never read again, in any project. The original stays in the repository: an agent
that reads a picture with `memory_read` gets the description and the picture itself, and the document's panel
on the <Label>Knowledge</Label> screen opens it.

Reading pictures is paid background work, so it is off until you choose a model for it: <Label>Settings</Label> →
<Label>Model for each kind of work</Label> → <Label>Pictures</Label> (the role `pictures` of `serviceModel.set`). It runs
through your connections and counts in the spend of the project and of the connection; when the budget of the
project or the connection is spent, it stops and goes on later. A document with more pictures and scanned pages
than <Setting>knowledge_pictures_cap</Setting> (20) waits with the estimated price until you press
<Label>Read them</Label> (`knowledge.document_read`).

#### How a document was read

<Label>Documents</Label> on the <Label>Knowledge</Label> screen lists every file with its parts. A row shows a state
only when something needs a look: a file that could not be read, pictures waiting for your yes, pictures that were
not read, or parts left out. A row opens a side panel with how the file was read: its parts and pages, what the
pictures model read, and what was left out and why: a picture too small or in a format a model does not take, a
sheet cut at the limit, hidden text of a page, pictures a page only links to, no pictures model, a spent budget, a
failed reading, or pictures waiting for your yes.

### Knowledge about the files an agent touches

A page that names a file or a folder in backquotes (`` `src/billing/fees.ts` ``) reaches the agent that opens,
edits or runs that file, once per session, the same way the rules of a folder do. A confirmed standard or
gotcha comes whole; any other page comes as a pointer. A page that names many paths is an overview and is left
out.

### At the start

A task agent starts with a short list of what is related to its task, as pointers with the section that
matched, from the same search. A new conversation with the lead agent starts with a pointer to earlier
conversations on the same subject when they are among the first findings.

### By words, terms and meaning

Every source is cut into chunks by sections, with the path of headings (`Payments › Refunds`). Search by
words always works. So that a question finds text written in other words or in another language, the model
of a connection writes search terms for every chunk once, in English and, when the chunk is in another language, in that language too, so a question in English finds every chunk (the role `terms` of `serviceModel.set`; on a
connection that does not serve that model, its cheapest one).

Search by meaning is optional and runs through a connection with the OpenAI API: Ollama, LM Studio, vLLM or a
cloud service. Choose the connection and the model in <Label>Settings</Label> → <Label>Knowledge</Label> → <Label>Search by meaning</Label>, or with `knowledge.vectors`; the
model answers a real request before anything is saved. A local model is the default; a connection that is
not on this machine is marked, because the text of the knowledge goes there, and the lead agent asks a person
before choosing it. `bge-m3` finds text written in another language than the question. The lists by words
and by meaning are merged by rank.

Failures are not hidden. If the service does not answer, search goes by words and says so in the tool answer
and in Knowledge.

### Text that gives orders

Text from documents, tasks and agents may try to give orders to an agent. Invisible characters are taken out
of what is searched, and a chunk whose text reads like instructions (ignore the earlier rules, speak as the
system, send secrets out, hidden HTML) is marked in every finding and listed for a person in Knowledge →
search. The mark is a signal, not a block: what agents may do is set by the rights of their step and by a
person's confirmation.

All settings are described in [Configuration](../reference/configuration.md#settings).

## Skills

Skills are instructions for a class of work that agents load when it fits. They live beside knowledge and are
described in [Skills, tools and plugins](./skills-and-plugins.md).
