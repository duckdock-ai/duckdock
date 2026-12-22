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
- Your own skills (`~/.claude/skills`, `~/.agents/skills`) and the skills of plugins can also be turned off
  as a whole with the switch beside their group on the Skills page (`skill.source`); skills added there later stay
  off too.
- A pipeline step can attach skills to its agent; a task can carry skills of its own.
- Only library skills can be edited and deleted in DuckDock; the others are changed where they came from.
- A skill is installed from a git repository or a folder in two steps: `skill.inspect` downloads the source
  into quarantine and checks every file; `skill.install` installs what was chosen, only with a person's
  consent. A skill with findings is not installed.
- A person can pin a skill so that agents do not change it.
- Each skill opens as its own page under *Settings → Skills*: where it comes from, its file, how often agents
  loaded it, its files and, for library skills, the history of changes.

Built-in skills include `doubt`, which a work step turns on with its `doubt` setting (see
[Doubt before handing over](./review-and-acceptance.md#doubt-before-handing-over)). Every task agent gets the built-in
skill `duckdock-worker` without anyone picking it (see [Task agents](./task-agents.md)).

### Lessons from finished work

Lessons are off by default. Like any background model work, they run only when you turn them on:
<Label>Learn from the agents' work</Label> in <Label>Settings › Skills</Label> (the setting
<Setting>learning</Setting>).

When they are on, a background review starts after an agent run that ended well, once enough tool calls have
passed (<Setting>learning_interval</Setting>, 10 by default; `0` leaves only the review you start by hand). The
review is a fork of that agent's session, so it reads the whole conversation from the cache, and it works what
the run taught into the skill library: a correction from a person or a reviewer, a non-obvious technique that
worked, a mistake in a loaded skill. Environment failures, ways around a refusal and one-off wishes are not
saved.

- The text an agent writes into a skill is first checked for danger, and on a finding is not saved at all.
- An agent does not change a skill pinned by a person, or a skill of the project, the user or a plugin.
- Every change is journaled (`skill.history`) and can be rolled back (`skill.rollback`).
- The task feed has a line after every review: what was saved, or that there was nothing, and what the review
  cost. Its tokens are counted as <Label>Lessons</Label>.
- A skill made this way is marked as learned in the project and offered to every agent of that project.
- A learned skill nobody has loaded or changed for 14 days is marked as not used for a while; after 30 days
  DuckDock turns it off and marks it archived. Turning it on brings it back. Pinned skills are never archived.
- To run the review by hand, choose <Label>Review the work and update skills</Label> in the task menu
  (`task.learn`). This works whether lessons are on or off.

A work step can turn the review off for itself with its <Label>Lessons review</Label> setting
(<Label>Never</Label>), since small edits teach nothing. See [Configuration](../reference/configuration.md#settings).

What lessons do for one task, the [improvement loop](../using/improvements.md) does for the whole project: it
proposes changes to pipelines, prompts, skills and tools for a person to accept.

## Tool servers

A tool server is an MCP server. Add it under <Label>Customize</Label> with an address or a command to run; DuckDock connects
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
