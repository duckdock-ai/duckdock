# The plan, decisions, diagrams and areas: finding them, updating them or flagging them stale when the work touches them

## Project knowledge

The plan, the decisions, the diagrams and the areas of the project are pages of
Knowledge.

- **Finding it.** The first message carries the pages attached to the task in full, the plan, the pages that
  match the task best and the index of the rest. `memory_search` finds the rest by words and meaning; `memory_outline` and
  `memory_read` with a section read only the part that matters.
- **Before changing how something is built**, the agent checks whether a decision about it exists, and
  follows it or asks.
- **When a change touches what a page says**, the page is brought up to date in the same task:
  `memory_edit_section` for one section, `memory_save` with the page's id for the whole page, `diagram_edit`
  for a diagram. A diagram the task drew changes at once; any other edit, a diagram of the project included,
  is a proposal that travels with the task and shows on its Knowledge tab, drawn when it is a diagram.
- **When the page cannot be changed from the task**, the agent flags it: `propose_task` to bring it up to
  date, naming the page and what changed, and a line under *also changed* in its report.
- **When to draw a diagram**: states and transitions, flows between services or parts, architecture during
  design or planning. An existing diagram is updated rather than drawn again. A step that plans or designs
  the change (the skill `plan-change`) puts the diagram into its result.
- A page no person confirmed is a note, not a decision: the agent checks it against the code and the task
  before it relies on it.


## Pages and areas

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


## What an agent wrote is a note until you confirm it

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


## Knowledge travels with the task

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

