---
title: Set it up by talking
sidebar_label: Set it up by talking
description: You do not have to learn DuckDock first. Tell the lead agent what you want; it does it in front of you and asks before anything that changes your setup.
---

# Set it up by talking

You do not have to learn DuckDock before you use it. Every form and every button of the interface is a named
command, and the lead agent in the chat can find and run the same commands. So you can say what you want in your
own words and watch it being done.

## What you can ask for

Anything you could do by hand in the interface. For example:

- "Make a pipeline where one agent builds, another reviews, and I accept at the end."
- "Add a reviewer agent that only reads and uses a cheaper model."
- "Our check command is `bun run check`; set it for this project."
- "Every weekday at nine, start a task that looks through new issues."
- "Open a pull request instead of merging into main."
- "Why is this task waiting, and what do I have to do?"

The agent looks up the commands that fit, tells you what it is going to do and does it. It does not write code
itself: work on the repository always becomes a task for a worker agent.

## You see what it does

When the lead agent opens or changes something, a pointer with its name leaves the chat and travels to the
place on the screen: a task, a pipeline step, a setting. A pipeline edit is played step by step, so you can
follow how the pipeline was put together.

The agent may also switch the panel beside the chat to what it talks about. The button with the target icon in
the panel's header turns that on and off. Your screen is not taken away while you work: if you have just
clicked, typed or scrolled there, or something is unsaved, you get an invitation to go instead.

## You decide how much it may do

Each conversation has a mode, set with the menu at the input field. Only a person changes it.

| Mode | What the lead agent may do |
|---|---|
| Look only | Read and explain. A command that changes data is refused. |
| Ask me | Before a command that changes data it asks you: once, for this conversation, for the project, always for you, or no. If you are away, the question waits for you under For me. |
| Auto | Reads and changes freely. This is the default. |

Three rules hold in every mode:

- before an action that cannot be undone, such as deleting a project, the agent asks you;
- before anything that widens what agents may do or sends your data somewhere else, the agent asks you every time:
  the settings of DuckDock itself, where your notifications go, importing a project with its settings, and
  installing or turning on [plugins](../guides/write-a-plugin.md), marketplaces and MCP servers;
- a few commands the agent can never run, such as sending a message to itself in your name.

These rules also hold when one command runs another: the question names the command the agent asked for, with
everything it would change, and one answer covers it.

## When to do it by hand

Talking is the quick way in. The interface stays the place to see everything at once: the board, the pipeline
editor, the settings. What the agent set up for you is there to look at and change, and what you change by hand
the agent sees the next time you ask.
