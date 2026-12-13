---
title: The pipeline editor
description: The canvas, the step panel, trying a step and a whole pipeline, publishing versions and moving tasks onto a new version.
---

# The pipeline editor

A pipeline is drawn on a canvas. Each step (a duck) is a card; lines lead out of it by its outcomes. What you
draw is the pipeline's draft; tasks go by published versions only.

## The canvas

- **Add a step** from the panel of sections (agents, checks, git, services, branching, pipelines, people), with
  a search over every step type, including those a plugin added. A service action is one choice: pick the
  service and the action in one go.
- **Connect** an outcome to the next step by dragging its line. A line can also be chosen and pointed at
  another step in its own panel.
- **The bar of a step** appears under the pointer: try it, turn it off, delete it, more. A step that is turned
  off is grey and struck through; tasks pass it by.
- **Notes.** A step can carry a note, shown when asked. Sticky notes with Markdown and a colour sit anywhere on
  the canvas and are saved with the layout.
- **Pass counters.** Over a chosen period the canvas shows how many times each step passed and failed and how
  many times each line was taken (`pipeline.counts`).
- **Code.** The whole pipeline can be edited as JSON; the diagram follows when you apply it.

When the lead agent changes a pipeline you have open, you see it happen step by step: which step it adds,
changes or connects. Your own unsaved edits stay on the screen, and the version before the agent's change is
kept under *Versions*.

## The step panel

Opening a step opens its panel. The header holds the name, the type, the note and on/off. Below it:

- **Parameters**: what the step does. For an agent step, the agent is picked like an account and shown as a
  card of what it brings: model, effort, skills, browser. The model and the effort belong to the agent and are
  changed in the agent's own dialog, never copied onto the step. Optional parameters wait behind
  **Add option**.
- **Settings**: how the step runs: tries and the pause between them, what to do after the last failure, the
  time limit, one at a time, and the board column a task shows while it stands here. See
  [When a step fails](./pipelines.md#when-a-step-fails).
- **What this step can reach**: only what the step narrows on top of its agent, one control per row. See
  [What a step may reach](./pipelines.md#what-a-step-may-reach).

The full view of the panel adds, around the parameters, the **input** (the lines that lead in and the values
that can be dragged into a field) and the **output** (where each outcome leads).

A field that names a DuckDock object (a project, a pipeline, an agent, a task, a page, a connection) is picked
from a list by name, or given by id or by a DuckDock link. A field that takes text has two modes, *Fixed* and
*Expression*; see [Expressions](./expressions.md).

Everything in the panel is the step's own data and is saved with the pipeline, so the lead agent changes the
same fields you do.

## Trying a step {#trying-a-step}

A step that talks to a service (`service`, `request`) has **Try the step** in its panel. It sends what the step
would send, right now, and shows the request and the answer. The action is real: a message is posted, a run
is started. Pick a task to fill in the task's values from it; without a task they stay empty, and so do the
fields of earlier steps. After a try, later steps know the fields of its answer. The lead agent does the same
with the command `pipeline.try_step`.

## Trying the whole pipeline

**Try it** walks the saved draft without running anything: you give the outcome each step ends with, and see the
path a task would take by the engine's own rules: rework rounds and their limit, steps skipped because the
project has nothing for them (no check command, no environments), and how the walk ends: done, waiting for a
person, or stuck. The command is `pipeline.try_run`.

## Publishing

**Publish** shows the running version and the draft side by side and asks for a short name of the version and
what changed. New tasks take the new version; tasks on their way finish on the version they started with.

- *Versions* lists the published versions; **Restore this version** copies one back into the draft.
- **Move tasks onto the current version** puts tasks on their way onto the new version: a task standing on a step the new version also
  has (by name) continues there; a running task, or one on a step the new version dropped, stays on its own
  version, and you are told why (`pipeline.move_tasks`).
- Publishing refuses a pipeline that fails [the check before publishing](./pipelines.md#the-check-before-publishing),
  with the list of what is wrong.

## Runs

*Runs* lists the recent runs of a pipeline: which task, on which version, its state, and the step it is at or
stopped on. Opening a run draws it over the pipeline, with every step it passed: status, outcome, times, input
and output. From a task, **Run from this step** starts it again from that step on the version it runs on
(`task.restart_at`).
