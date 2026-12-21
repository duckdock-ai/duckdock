---
title: Undo, redo and the trash
sidebar_label: Undo and the trash
description: Take back a change with Ctrl+Z or the Undo button, redo it, and bring back what was deleted from the trash.
---

# Undo, redo and the trash

Every change you make in DuckDock can be taken back: an edited field, a removed acceptance criterion,
a moved task, a deleted task. DuckDock writes down what each change did to the fields it touched
("before" and "after"), and undo puts "before" back.

## Undo and redo

- **<kbd>Ctrl</kbd>+<kbd>Z</kbd>** (<kbd>⌘</kbd>+<kbd>Z</kbd> on a Mac) undoes your last change. It works anywhere
  outside a text field; inside a field the key undoes your typing, as usual.
- **<kbd>Shift</kbd>+<kbd>Ctrl</kbd>+<kbd>Z</kbd>** (<kbd>Shift</kbd>+<kbd>⌘</kbd>+<kbd>Z</kbd>) redoes what you undid.
  Once you make a new change, there is nothing left to redo.
- After a change a short notice at the bottom names what changed and offers <Label>Undo</Label>. After an
  undo it offers <Label>Redo</Label>.

Undo is per person: the keys take back your own changes, not someone else's.

One action is one change. Creating a project also adds its board views and its permission rules, yet the notice
reads `Created project "Shop"`, and undo takes all of it back. What DuckDock made outside its data stays: undoing
the creation of a project whose folder DuckDock made (a clone, or the folder it keeps for a project without one)
says that the folder stays on disk and where it is.

### When undo is refused

Undo never overwrites someone else's work. When a field your change touched was changed again since,
nothing is changed and the notice says what is in the way, for example:

> Cannot undo: criteria of "Fix the login page" was changed since by Anna (17/12/2026, 14:05) and is
> now ["tests pass","reviewed"]. Nothing was changed.

When the later change was made by an agent or by DuckDock itself (a task that started running, a step
that moved it), the notice says so and shows the value now.

## The trash

Deleting a task does not remove it for good. It goes to the trash, together with what was deleted with
it (its history, its runs), and stays there for 30 days. The work a task's worktree held is kept as a
snapshot for the same 30 days (<Label>Work of deleted tasks</Label> in the project settings).

Open <Label>Settings</Label> → <Label>Trash</Label>:

- <Label>Restore</Label> brings an item back as it was when it was deleted. If something with the same
  identity exists again, the restore is refused with the reason.
- <Label>Delete for good</Label> removes one item; <Label>Empty trash</Label> removes everything. Both ask
  first, and cannot be undone.

After 30 days DuckDock forgets a deletion on its own, and with it the files that were attached to a
deleted task.

## The lead agent

The lead agent undoes through the same commands: it can undo its own last change, and a change made by
someone else when the person it works for has the right to make that change. Ask it, for example,
"undo what you just did" or "restore the task I deleted this morning". The commands are
`change.undo`, `change.redo`, `change.list`, `trash.list` and `trash.empty`; see the
[command API](../reference/command-api.md).
