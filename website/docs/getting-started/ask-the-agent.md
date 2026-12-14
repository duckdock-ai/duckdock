---
title: Set it up by talking
sidebar_label: Set it up by talking
description: You do not have to learn DuckDock first. Tell the lead agent what you want; it shows every change to your setup as a draft and saves it only when you say yes.
---

# Set it up by talking

You do not have to learn DuckDock before you use it. Every form and every button of the interface is a named
command, and the lead agent in the chat can find the same commands. So you can say what you want in your own
words and watch it being done.

## What you can ask for

Anything you could do by hand in the interface. For example:

- "Make a pipeline where Coder builds, Reviewer reviews, and I accept at the end."
- "Add a reviewer agent that only reads and uses a cheaper model."
- "Our check command is `bun run check`; set it for this project."
- "Every weekday at nine, start a task that looks through new issues."
- "Open a pull request instead of merging into main."
- "Why is this task waiting, and what do I have to do?"

The lead agent looks up the commands that fit and tells you what it is going to do. It reads only the project
folder and the skill library, and it does not write code or run a shell: work on the repository, and any reading
or research that takes long, becomes a task for an agent. See [The lead agent](../concepts/lead-agent.md).

## Changes come as drafts

What belongs to you is not changed by the lead agent on its own: agents with their prompt and skills, skills and
their text, pipelines, statuses, project settings such as allowed hosts, schedules and environments. For those it
proposes a draft:

1. The real form opens beside the chat, and a pointer with the agent's name fills it field by field in front of
   you. An edit of a text shows what changes. Several changes come as one list.
2. The chat asks whether to save it. Answer <Label>Save</Label> or <Label>Do not save</Label>, or write what to
   change. In the panel you can change the values yourself and take or leave each item of a list.
3. Nothing is saved until you say yes.

A draft needs you at the screen: when nobody asked, the lead agent saves nothing and only says what it would
propose. Details are in [Drafts](../concepts/drafts.md).

## You see what it does

When the lead agent opens or changes something, the pointer leaves the chat and travels to the place on the
screen: a task, a pipeline step, a setting. A pipeline edit is played step by step at the pace of the pointer, so
you can follow how the pipeline was put together.

The agent may also switch the panel beside the chat to what it talks about. The button with the target icon in
the panel's header turns that on and off (<Label>The agent may switch the panel to what it talks about</Label>).
Your screen is not taken away while you work: if you have just clicked, typed or scrolled there, or something is
unsaved, you get an invitation to go instead.

## You decide how much it may do

Each conversation has a mode, set with the menu at the input field. Only a person changes it.

| Mode | What the lead agent may do |
|---|---|
| <Label>Look only</Label> | The agent reads and answers and changes nothing. It proposes no drafts either. |
| <Label>Ask me</Label> | The agent asks you before every change. You answer <Label>Once</Label>, <Label>For this conversation</Label>, <Label>For the project</Label>, <Label>Always for me</Label> or <Label>Refuse</Label>. If you are away, the question waits for you under <Label>For me</Label>. |
| <Label>Auto</Label> | The agent works on its own and asks only before removing something and before your decisions. This is the default. |

Rules that hold in every mode:

- what belongs to you comes as a draft, as above;
- before an action that cannot be undone, such as deleting a project, the agent asks you;
- before anything that widens what agents may do or sends your data somewhere else, the agent asks you every time:
  the settings of DuckDock itself, where your notifications go, importing a project with its settings, and
  installing or turning on [plugins](../guides/write-a-plugin.md), marketplaces and MCP servers;
- a few commands the agent can never run, such as answering its own draft or sending a message in your name.

These rules also hold when one command runs another: the question names the command the agent asked for, with
everything it would change, and one answer covers it.

## When to do it by hand

Talking is the quick way in. The interface stays the place to see everything at once: the board, the pipeline
editor, the settings. What the agent set up for you is there to look at and change, and what you change by hand
the agent sees the next time you ask.
