---
title: Find anything
sidebar_label: Find anything
description: Open a task, a conversation, a knowledge page, a screen, a setting, a pipeline or an agent, or run a chat command, from one search on Ctrl+K.
---

# Find anything

Press **<kbd>Ctrl</kbd>+<kbd>K</kbd>** (<kbd>⌘</kbd>+<kbd>K</kbd> on a Mac) on any screen. One search box opens
over the screen. Type a few words and press <kbd>Enter</kbd> for the first row, or move to another with the
arrow keys; <kbd>Esc</kbd> closes it. You never need the mouse. The mouse picks a row only once you move it.

## What it finds

- **Tasks** of every project, by the words of their title or by the first characters of their id.
  Each row says the project, the state of the task and the start of its id.
- **Conversations** of every project, by their title or by words said in them, once you type two
  characters. Each row says its project; opening one from another project switches to that project.
- **Knowledge pages** of every project, by their title.
- **Screens** of the current project: For me, Board, Knowledge, Pull requests and the others.
- **Settings**: every section, the parts of the project settings and the fields you can search for
  in <Label>Search settings</Label>. Picking a field opens its section and points at it.
- **Pipelines** and **agents**, by name.
- **Chat commands** while the chat is open, such as `/state` or `/new`.
- **Skills and agent commands** when what you type starts with `/`.

Every word you type must appear, in any order. Results are grouped by kind. A title that is exactly
what you typed comes first, then titles that start with it; the group holding the closest title is
shown first.

## Recent

Before you type, the list shows what you picked last under <Label>Recent</Label>, then the tasks
changed most recently, the screens and the settings sections. What you pick moves to the top of
Recent the next time. Once you type, Recent is gone and only matches are shown.

## What Enter does

The highlighted row names its action beside <kbd>Enter</kbd>:

- <Label>Open</Label> goes to the task, page, screen, setting, pipeline or agent, or opens the conversation in
  the chat. When only the chat was on screen, the panel comes back to show a place.
- <Label>Run</Label> runs a chat command at once, for example a new conversation.
- <Label>Write in the chat</Label> puts a command that needs more words into the chat field for you to finish.

## Other keys

On the settings screen <kbd>Ctrl</kbd>+<kbd>K</kbd> moves to the settings search, and on the code screen
<kbd>Ctrl</kbd>+<kbd>P</kbd> finds a file. Press <kbd>?</kbd> anywhere you are not typing to see every key.
