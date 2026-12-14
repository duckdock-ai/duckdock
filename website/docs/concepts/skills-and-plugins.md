---
title: Skills, tools and plugins
sidebar_label: Skills, tools and plugins
description: How agents get instructions for a class of work, tools from MCP servers, and how plugins add step types, services and commands.
---

# Skills, tools and plugins

Three ways extend what agents and DuckDock can do:

| | What it is | Runs code |
|---|---|---|
| **Skill** | Instructions for a class of work, in a `SKILL.md`. Agents load it when it fits. | No |
| **Tool server** | An MCP server whose tools agents may call. | Yes, as a separate program |
| **Plugin** | Code that adds step types, services, commands, task fields and interface parts. | Yes, inside the server |

## Skills

A skill is a folder with a `SKILL.md`, in the format Claude Code and other agents share. Skills come from
several places, in order of precedence: the project repository, the DuckDock library (`skills/` in the data
folder), the user's folder and plugins, with the skills built into DuckDock last.

- A skill is on or off for the whole DuckDock. One that is off is visible in the list but reaches no run.
- A pipeline step can attach skills to its agent; a task can carry skills of its own.
- Only library skills can be edited and deleted in DuckDock; the others are changed where they came from.
- A skill is installed from a git repository or a folder in two steps: `skill.inspect` downloads the source
  into quarantine and checks every file; `skill.install` installs what was chosen, only with a person's
  consent. A skill with findings is not installed.
- A person can pin a skill so that agents do not change it.
- Each skill opens as its own page under *Settings → Skills*: where it comes from, its file, how often agents
  loaded it, its files and, for library skills, the history of changes.

Built-in skills include `doubt`, which a work step turns on with its `doubt` setting (see
[Doubt before handing over](./review-and-acceptance.md#doubt-before-handing-over)).

### Lessons from finished work

When an agent run has ended successfully and enough tool calls have passed, a background review reads the
conversation and works what it taught into the skill library: a correction from a person or a reviewer, a
non-obvious technique that worked, a mistake in a loaded skill. Environment failures and one-off wishes are not
saved.

- The text an agent writes into a skill is first checked for danger, and on a finding is not saved at all.
- An agent does not change a skill pinned by a person, or a skill of the project, the user or a plugin.
- Every change is journaled (`skill.history`) and can be rolled back (`skill.rollback`).
- The task feed has a line after every review: what was saved, or that there was nothing, and what the review
  cost.

- A skill made this way is marked as learned in the project and offered to every agent of that project.
- A learned skill nobody has loaded or changed for 14 days is marked *not used for a while*; after 30 days
  DuckDock turns it off and marks it archived. Turning it on brings it back. Pinned skills are never archived.
- To run the review by hand, choose **Review the work and update skills** in the task menu (`task.learn`).

The review is off by default: it is background model work, and it costs a reading of the whole
conversation. Turn it on in Settings (`learning`); a work step can still turn it off with its *Lessons
review* setting (`lessons`), since small edits teach nothing. The DuckDock-wide settings are
`learning` (`on` or `off`) and `learning_interval` (10 by default; `0` leaves only the review a person starts
by hand). See [Configuration](../reference/configuration.md#settings).

What lessons do for one task, the [improvement loop](../using/improvements.md) does for the whole project: it
proposes changes to pipelines, prompts, skills and tools for a person to accept.

## Tool servers

A tool server is an MCP server. Add it under *Customize* with an address or a command to run; DuckDock connects
to it and shows which tools it offered. A step can narrow its agent to some of the tool servers with its
[limits](./pipelines.md#what-a-step-may-reach).
DuckDock can search the public MCP Registry and fill in the server for you (`mcp_registry.search`,
`mcp_registry.install`), and checks a server with `tool_server.check`.

A server started by a command runs on this machine with its environment, outside the agents' sandbox. Add one
only if you trust its author.

## Plugins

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

:::warning Plugins are not sandboxed
A plugin's code runs inside the server process with everything the server can reach. Turning a plugin on is
trusting its author. The lead agent asks before turning one on.
:::

How to write one, step by step: [Write a plugin](../guides/write-a-plugin.md).
