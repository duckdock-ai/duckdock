---
title: Drafts from the lead agent
sidebar_label: Drafts
description: When the lead agent wants to change an agent, a pipeline, a skill or a project setting, it shows you a draft. Nothing is saved until you say yes.
---

# Drafts from the lead agent

Some things in DuckDock belong to you: agents, pipelines, board statuses, skills, project settings, scheduled
starts and environments. The lead agent can propose changes to them, but it never saves them itself. It shows
you a **draft**, and the change is saved only when you say yes.

## What you see

First the lead agent asks what is yours to decide, if your request did not settle it: what work an agent is
for, which model it runs on, whether it may change files, whether it may reach the internet. Then it proposes
the change. DuckDock shows it in one of two ways:

- **In the real form.** When the change has a screen of its own (the form of an agent, the pipeline editor, a
  project setting), the pointer of the lead agent opens that screen, fills the fields one by one in front of
  you (<Label>Lead agent fills in</Label>) and stops at the save button (<Label>Lead agent waits for your answer</Label>).
  A note under the form says <Label>Lead agent proposes this. Nothing is saved yet.</Label>
- **As a list of changes.** When the draft holds several changes, or a change with no screen of its own, a
  <Label>Draft</Label> card lists them. A change to a text shows <Label>What changes</Label> as a diff. With
  several changes, each has a switch, so you can save some and leave out the rest
  (<Label>Save the chosen 3</Label>).

In both cases you can edit the values before saving. The chat asks the same question at once: save it, or
write what to change.

An agent for a discipline, such as 3D, animation, world logic or tests, comes with skills of that discipline.
Before it drafts one, the lead agent looks through the skills installed here (`skill.list`) and what the added
marketplaces offer (`marketplace.plugins`). It puts the installed skills that fit into the agent's skills in the
draft, with a line on why each fits, and you keep or turn off each one in the form before saving. A
marketplace plugin that would fit is named in its answer with an offer to install it; installing asks you
first.

The pointer moves only when you let it. If the switch <Label>The agent may switch the panel to what it talks about</Label>
is off, or you are busy in the panel, a notice <Label>Lead agent proposes a draft</Label> offers to open it
instead.

## Your answer

| You | What happens |
|---|---|
| Press <Label>Save</Label> in the form or on the card, or answer <Label>Save</Label> in the chat | DuckDock runs the commands of the draft on your behalf, with the values you left in it. |
| Answer <Label>Do not save</Label>, or press it under the form | Nothing is saved. The lead agent is told not to save it another way and asks what you want instead. |
| Write what to change | Nothing is saved yet. The lead agent changes the draft and shows it again. |
| Save the form yourself, with your own edits | The draft closes as saved. The lead agent is told to read the result back before relying on it. |

A draft holds up to 12 changes. Only one draft is open in a project at a time. When nobody is at the screen,
the lead agent proposes nothing and says in its answer what it would have proposed.

## What a draft can never do

A draft is your yes to the change it shows, not a key to everything. The rules of each command still apply
when you save it:

- **Repository trust.** Whether agents may load the repository's own Claude Code settings
  (`repo_settings`) is changed only by a person in the project settings. A saved draft that tries to turn it
  on is refused.
- **Rights.** A draft saves with the rights of the person who saved it. A person who may not manage DuckDock
  cannot save a change that needs it.
- **The usual checks.** A pipeline that tasks are going through, a skill pinned by a person, a skill text with
  dangerous instructions: whatever a command refuses for you, it refuses in a draft too, and the lead agent is
  told why.

## Which commands go through a draft

For the lead agent these commands are draft only:

| Area | Commands |
|---|---|
| Agents | `agent.create`, `agent.update` |
| Process | `project.statuses`, `pipeline.save`, `pipeline.graph`, `project.pipeline` |
| Project | `project.update`, `environment.save`, `trigger.save` |
| Skills | `skill.create`, `skill.edit`, `skill.patch`, `skill.learn`, `skill.enable`, `skill.pin`, `skill.import`, `skill.file.write`, `skill.file.remove` |

The same commands from you, from the interface, the command line or an outside connection, run at once as
usual.

## Commands

| Command | What it does |
|---|---|
| `draft.save` | Save the open draft, with the changes you chose and edited, or record that you saved it from the form. |
| `draft.discard` | Close the open draft without saving. |
