---
title: Knowledge
description: The plan, decisions and notes of a project, how agents get them, how they search them and how a task changes them.
---

# Knowledge

Knowledge is the plan, decisions and notes of a project. Agents are given it before a task and search it while
they work; what an agent learns goes back in with the task.

## Pages and areas

Knowledge is a tree of pages. An **area** is a record at the top level: a name and a line about what is in it.
Pages are put into it as children. An agent sees the areas in the index and puts a new decision or note into
the fitting one.

A **diagram** is a page too: blocks, notes, groups and links with labels. Its text is the diagram in a compact
form for an agent, so versions, search and proposals work for it as for any page.

## What an agent gets

- **Pages attached to the task.** A task has a list of up to ten knowledge pages. The task agent gets them in
  full text, with a common limit of 24,000 characters; what did not fit is named by a line with the identifier
  to read it by.
- **Search while it works.** Agents search knowledge and read the section where the match was found, not the
  whole page.

## Knowledge travels with the task {#knowledge-travels-with-the-task}

An edit of knowledge made by an agent inside a task is a **proposal**, not an entry. It behaves like the code
of the task in the working copy: the task itself sees its own edits, and the others read the page as it was.

- When the task becomes done, everything that was not rejected goes into knowledge.
- Edits of other sections made in the meantime are merged. A collision in one section leaves the proposal open
  for a person.
- A proposal can be accepted or rejected earlier in the task panel (`proposal.accept`, `proposal.reject`).

The chat with the lead agent and a person write into knowledge at once.

A [`knowledge` step](./step-types.md#knowledge) is an agent that does not touch files: it compares pages with
the changes of the task and proposes edits. It is not required: any step of a task can propose an edit with
the same tools.

## Whose words they are

A page has an origin (a person, the lead agent, a task agent, a review of a conversation, DuckDock itself) and
a flag of confirmation by a person.

- A person's entry, and an agent's suggestion accepted by a person, are confirmed at once.
- Everything an agent wrote itself stays unconfirmed until a person confirms the page or edits it.
- Unconfirmed pages are given to agents with a mark and a rule: this is a note, not a person's decision; check
  it against the code and the task.

So text that got into knowledge through an agent does not become an instruction for other agents by itself.

## Search

### By words

A page is cut into chunks: by `##` sections, and a long section into smaller parts. Chunks have their own
full-text index and are rebuilt when the page changes. Search by words always works.

### Search terms

So that a question finds a page written in other words or in another language, the connected agent writes
search terms for each chunk once, in Russian and English. The terms are part of the same full-text index. The
model is the setting `knowledge_terms_model`; empty turns this off.

### By meaning

Search by meaning is optional. It is turned on by the setting `knowledge_embed_model`, and the vector service
is at the address `knowledge_embed_url` (a service that speaks the Ollama API). Vectors are computed in the
background and compared in the server process, without a separate store. The two lists, by words and by
meaning, are merged by rank.

Failures are not hidden. If the service does not answer, search goes by words and says so in the tool answer
and on a banner in Knowledge.

All three settings are described in [Configuration](../reference/configuration.md#settings).

## Skills

Skills are instructions for a class of work that agents load when it fits. They live beside knowledge and are
described in [Skills, tools and plugins](./skills-and-plugins.md).
