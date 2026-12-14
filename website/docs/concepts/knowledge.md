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

A **diagram** is a page too: blocks, notes, groups and links with labels. Its text is the diagram in a compact
form for an agent, so versions, search and proposals work for it as for any page.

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

- <Label>Confirm</Label> makes the page a rule of the project (`memory.confirm`).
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

### By words

A page is cut into chunks: by `##` sections, and a long section into smaller parts. Chunks have their own
full-text index, rebuilt when the page changes. Search by words always works.

### Search terms

So that a question finds a page written in other words or another language, a small model writes search
terms for each chunk once, in Russian and English. The terms go into the same full-text index. The model is
the setting <Setting>knowledge_terms_model</Setting> (`haiku` by default); empty turns this off.

### By meaning

Search by meaning is optional. It is turned on by the setting <Setting>knowledge_embed_model</Setting>, and the
vector service is at <Setting>knowledge_embed_url</Setting> (a service that speaks the Ollama API). Vectors are
computed in the background and compared in the server process, with no separate store. The two lists, by
words and by meaning, are merged by rank.

Failures are not hidden. If the service does not answer, search goes by words and says so in the tool answer
and on a banner in <Label>Knowledge</Label>.

All three settings are in [Configuration](../reference/configuration.md#settings).

## Skills

Skills are instructions for a class of work that agents load when it fits. They live beside knowledge and are
described in [Skills, tools and plugins](./skills-and-plugins.md).
