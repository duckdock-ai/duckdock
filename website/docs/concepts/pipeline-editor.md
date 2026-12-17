---
title: The pipeline editor
description: The canvas, the step panel, trying a step and a whole pipeline, publishing versions and moving tasks onto a new version.
---

# The pipeline editor

A pipeline is drawn on a canvas. Each step (a duck) is a card; lines lead out of it by its outcomes. What you
draw is the pipeline's draft; tasks go by published versions only.

Pipelines are optional. A new project has none, and each task goes to one agent (see
[Agents and routes](./agents-and-routes.md)). Draw a pipeline when a task needs more steps than that.

New to the canvas? <Label>Tour of the pipeline</Label> in the editor's **⋯** menu points at the parts of the open
pipeline one by one, moving the canvas to each: the steps that do the work, the agent and instructions of a step,
a line taken on an outcome, a person step and a nested pipeline. Each tip has <Label>Next</Label> and
<Label>Skip</Label>. The first run shows the same tour.

## The canvas

A pipeline reads from left to right. A step has one input on its left edge and a dot for each outcome on its
right. The main outcome sits level with the input, so a plain chain of steps is one straight line.

![The pipeline editor showing the steps Build, Tests, Review, Accept and Merge with lines back on failure](/img/screens/pipeline-editor.png)

- **Add a step.** Press **N**, the **+** on the canvas, or the **+** at a free outcome, or drop a line on
  empty space. A panel of sections opens: agents, people, checks, git, services, branching, waiting,
  pipelines. Search covers every step type, including those a plugin added. Under *Services* each connection
  is listed by itself: open it and pick one of its actions, and the step is placed with that connection and
  action already set. The new step is connected at once.
- **Connect** an outcome to the next step by dragging its line. A line can also be chosen and pointed at
  another step in its own panel. Lines stay at right angles. Double-click a line to add a bend and drag it; double-click
  the bend to remove it.
- **The bar of a step** appears when you point at it: try it, turn it off or on, delete it, more. A step that is
  turned off is grey and struck through, and tasks pass it by its `pass` line. Only steps DuckDock performs
  itself can be turned off, so the work and the review are never skipped.
- **Notes.** A step can carry a note for people, shown on its card when you ask. Sticky notes with Markdown and
  one of seven colours sit anywhere on the canvas (**Shift+S**). They are saved with the layout and change no
  version.
- <Label>Tidy up</Label> lays the steps out again and resets the bends you set by hand.
- **Pass counters.** Pick a period (24 hours, 7 days or 30 days) and each step shows how many times it passed
  and failed, and each line how many tasks took it (`pipeline.counts`).
- **Code.** The <Label>Code</Label> tab shows the whole pipeline as JSON; the diagram follows when you apply it.

The lead agent does not save a pipeline by itself. When it proposes one, or a change to one, the editor opens
it as a [draft](./drafts.md): a pointer adds, changes and connects the steps on the canvas at the pace you can
follow, and the draft panel lists what changes. Nothing is saved until you press <Label>Save</Label>;
<Label>Do not save</Label> drops it. Once saved, the version before the change is kept under
<Label>Versions</Label>.

## Group frames {#group-frames}

A group frame draws a box with a name and a short description (up to 145 characters) around neighbouring
steps, such as "Checks" or "Delivery". It explains the pipeline to people. It does not change how tasks go.

- Select steps and press **⌘G** (or <Label>Group steps</Label> in the step menu). **⇧⌘G** or <Label>Ungroup</Label> removes the frame.
- Double-click the frame to rename it or change its description. Drag the frame to move its steps.
- Collapse a frame to a single chip to hide the detail. Lines that cross the frame are drawn dashed to the
  chip. Which frames are open is remembered in your browser, for you only.
- A collapsed frame shows one state for its steps after a trial or on a run: the worst of them, or passed
  when all passed.

A frame must hold one connected chain: lines from outside lead only into its first step, and lines leave only
from its last step. The start and the end of the pipeline are never in a frame, and a step is in one frame at
most. When an edit breaks this rule, the frame is removed before saving and you are told which. The lead agent
frames steps by name with `pipeline.group` and `pipeline.ungroup`.

A frame is not the same as a [fork](./pipelines.md#branches), which runs several ducks at the same time.

## Several lines from one outcome {#forks}

Dragging a new line from an outcome adds a line; the lines already there stay. Two or more lines from one
outcome make a fork, and the branches meet at a [`join`](./step-types.md#join) duck. Dragging the end of an
existing line moves only that line. In the step panel, *Another branch* under an outcome adds a line to a
chosen step, and each extra line has its own field to move or remove it. The join's card shows how it
gathers in one line, for example *all · as a list · blind*.

## The step panel

Opening a step opens its panel. The header holds the name, the type, the note and on/off. Below it:

- **Parameters**: what the step does. For an agent step, the agent is picked like an account and shown as a
  card of what it brings: model, effort, skills, browser. The model and the effort belong to the agent and are
  changed in the agent's own dialog, never copied onto the step. Optional parameters wait behind
  <Label>Add option</Label>.
- **Settings**: how the step runs: tries and the pause between them, what to do after the last failure, the
  time limit, one at a time, and the board column a task shows while it stands here. See
  [When a step fails](./pipelines.md#when-a-step-fails).
- <Label>What this step can reach</Label>: only what the step narrows on top of its agent, one control per row. See
  [What a step may reach](./pipelines.md#what-a-step-may-reach). <Label>Sub-agents</Label> follows the agent
  unless you pick off or a number up to six for this step; sub-agents are off unless allowed, because each one
  reads the context again.

The full view of the panel adds, around the parameters, the **input** (the lines that lead in and the values
that can be dragged into a field) and the **output** (where each outcome leads).

A field that names a DuckDock object (a project, a pipeline, an agent, a task, a page, a connection) is picked
from a list by name, or given by id or by a DuckDock link. A field that takes text has two modes,
<Label>Fixed</Label> and <Label>Expression</Label>; see [Expressions](./expressions.md).

Everything in the panel is the step's own data and is saved with the pipeline, so the lead agent changes the
same fields you do.

## Trying a step {#trying-a-step}

A step that talks to a service (`service`, `request`) has <Label>Try the step</Label> in its panel. It sends what the step
would send, right now, and shows the request and the answer. The action is real: a message is posted, a run
is started. Pick a task to fill in the task's values from it; without a task they stay empty, and so do the
fields of earlier steps. After a try, later steps know the fields of its answer. The lead agent does the same
with the command `pipeline.try_step`.

## Trying the whole path {#trying-the-whole-path}

<Label>Try the path</Label> runs the draft for real on a sample task of the project, without touching the board.
Pick a task, press <Label>Try</Label>, and see where it goes and what each step gave.

- Conditions, switches, commands, checks, requests and service actions are **performed for real**. Commands
  and checks run in a throwaway copy of the task's branch, removed afterwards.
- Steps that would change the board, a branch or the code (agents, people, merges, pull requests, pushes,
  DuckDock commands, other pipelines) are **not performed**. They end with their **pinned output** instead.
  A step that needs one and has none stops the trial and says <Label>A step needs a pinned output.</Label>
- A step that is turned off, or has nothing to do in this project, is skipped.
- The task itself does not move, and nothing about the trial shows in the counters or the run list.

The trial panel lists every step with its input (what the step before gave) and its output, side by side, and
draws the path on the canvas. The last 20 trials of a pipeline are kept. Unsaved edits are tried as they are
on the screen. The lead agent runs the same with `pipeline.trial` and reads past ones with `pipeline.trials`.

### Pinned outputs

A pinned output is what a step should end with in a trial: an outcome, a note and output fields. Pins never
act on real tasks.

- <Label>Pin this output</Label> in the trial panel keeps what a step just gave.
- In the step's <Label>Pinned output</Label> panel you can pin the output of a past real run
  (<Label>From past runs</Label>) or <Label>Write a sample</Label> by hand: an outcome, a note and fields as JSON.
- <Label>Unpin</Label> removes it. Deleting the step removes its pin too.

A pinned step carries a purple pin on the canvas. Save the draft before you pin a step you just added. The
lead agent pins and unpins with `pipeline.pin` and `pipeline.unpin`.

### Outdated marks

After a trial, or when a real run is drawn over the canvas, a step that passed gets a yellow **outdated** mark
when its result may no longer hold. Point at the mark to see why:

| Why | When |
|---|---|
| Settings | The step's settings changed since it ran. |
| Incoming lines | The lines into the step changed, or a step before it was turned on or off. |
| Pin | Its own pin was removed, or a pin on a step before it changed, after it ran. |
| Loop | A step inside a loop changed; the mark goes on the loop's first step. |

The trial panel counts the outdated steps. Try the path again to clear them.

### Walking the path by hand

<Label>Try it</Label> runs nothing at all. You pick the outcome each step ends with and see
where a task would go by the engine's own rules: rework rounds and their limit, steps passed by because the
project has nothing for them (no check command, no environments), and how the walk ends: done, waiting for a
person, or stuck. It uses the saved pipeline. The command is `pipeline.try_run`.

## Publishing

<Label>Publish</Label> shows the running version and the draft side by side and asks for a short name of the version and
what changed. New tasks take the new version; tasks on their way finish on the version they started with.

- <Label>Versions</Label> lists the published versions; <Label>Restore this version</Label> copies one back into
  the draft.
- <Label>Move tasks onto the current version</Label> puts tasks on their way onto the new version: a task standing on a step the new version also
  has (by name) continues there; a running task, or one on a step the new version dropped, stays on its own
  version, and you are told why (`pipeline.move_tasks`).
- Publishing refuses a pipeline that fails [the check before publishing](./pipelines.md#the-check-before-publishing),
  with the list of what is wrong.

## Runs

<Label>Runs</Label> lists the recent runs of a pipeline: which task, on which version, its state, and the step it is at or
stopped on. Opening a run draws it over the pipeline, with every step it passed: status, outcome, times, input
and output. From a task, <Label>Run from this step</Label> starts it again from that step on the version it runs on
(`task.restart_at`).
