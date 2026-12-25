---
name: model-check
description: "Prove a rule of the code for every order of events, not only the cases a test lists: write a small TLA+ model of one promise the code makes, check it with model_check, and leave it in the repository so the pipeline's Model check step guards that promise on every task. Use for races, retries, state machines, queues, locks, joins, and whenever the task says to model, prove or verify a rule. The checker is DuckDock's own and model_check runs it: never search the disk for it."
---

# Check a rule with a model

A test checks the cases somebody thought to write. A model checker walks every order of steps of a small model and either finds the shortest path to a broken rule or shows there is none within the bounds. Your work here ends with three things in the repository: the model, its plain description, and a pass you have also seen fail.

## Pick the promise

Choose from the code, not from what is easy to model. A good target is a promise the code makes where a break harms people and tests rarely reach the order of events that breaks it: two things happening at once, a retry after a partial failure, a restart in the middle, a join that must wait for everyone. If the task names the area or the bug, start there. Take one promise. A second model is a second task: propose it with propose_task.

## Write the model

Put the files where the task or the project says models live. For each model write three files side by side:

- `Name.tla` — the model. Write `Next` as a disjunction of named actions (`MemberEnds \/ GroupJoins`), so each step has a name people can read.
- `Name.cfg` — the bounds and the rules: `INIT`, `NEXT`, `CONSTANTS` kept small, and every rule under `INVARIANT` or `PROPERTY`. A valid end state with no step out counts as a deadlock: give it an action that changes nothing.
- `name.model.json` — the description DuckDock reads:

```json
{
  "title": "Join of a group of steps",
  "spec": "Group.tla",
  "config": "Group.cfg",
  "rules": { "NoEarlyJoin": "The group gives no outcome before every member has ended." },
  "steps": { "MemberEnds": "a member ends", "GroupJoins": "the group gives its outcome" },
  "shows": ["phase"],
  "covers": ["server/src/flows/group.ts"]
}
```

`rules` gives every rule the config checks one plain sentence a person can judge without reading TLA+. `steps` names each action in the words of the product. `shows` lists the variables whose values make a state of the chart; keep it to what a person cares about, or the chart will not fit. `covers` lists the files of the code the model describes. Do not write `synced` by hand.

`view` turns the model's variables into the chart a person reads. Always write it: without `view` the chart shows variable names and summaries such as `justCleared: yes, used: 2 items`, which only the author of the model can read. Write it for someone who has never seen the model: the product owner, a reviewer comparing the chart with a screenshot. Name each state in the plain words of the product, as the person sees it on the screen ("Two tasks, one done", "List just cleared"), never a variable, a TLA+ value or a code identifier.

```json
"view": {
  "regions": {
    "Task": [
      { "when": { "status": "running", "step": "review" }, "name": ["In work", "Review"], "phase": "work" },
      { "when": { "status": "done" }, "name": ["Done"], "phase": "done" }
    ],
    "Connection": [
      { "when": { "link": "limited" }, "name": ["Out of limit"], "phase": "human" },
      { "when": { "link": "ok" }, "name": ["Answers"], "phase": "done" }
    ]
  },
  "phases": { "work": "blue", "human": "yellow", "done": "teal" }
}
```

- A rule names every model state whose variables equal `when`; the first rule that fits wins, so put the narrow ones first. Values are written without TLA+ quotes.
- `name` is what the person sees in that state, in their words, never a variable. Two or more words nest the state: `["In work", "Review"]` draws Review inside the box In work. Nest what shares a way out.
- `regions` draws parts of the system that live at the same time side by side, each with its own states. Use one region per thing that changes on its own (the task, the connection, the other device). For a model with one such thing, give `states` (the same list of rules) in place of `regions`.
- `phases` gives each phase one of: blue, orange, purple, yellow, teal, tan, pink. Colour by what the state means to the person (waiting, working, needs them, finished), not by variable.
- Aim for a chart of at most twenty arrows. If a region has more than sixty states DuckDock draws nothing: name more coarsely.

DuckDock finds every broken rule in one check, not only the first: each gets a number, a red state on the chart and its sentence under it.

## What makes it worth having

- **True to the code.** Every action points to code a reviewer can open, and names come from this repository. What the model treats as one indivisible step must be one indivisible step in the code; if the code reads, awaits and then writes, the model has two steps.
- **Able to fail.** A check you have never seen fail proves nothing. For each rule, break the model the way the code could be broken (drop a guard, swap two steps), run model_check, see the rule break, then put it back.
- **A finding stays a finding.** When the current code breaks the rule, report it with the path. Never weaken the rule or the model until it passes, and do not change product code outside your task to hide it.
- **Honest about bounds.** Say what is checked, under which constants and assumptions, and what is left out. A pass covers the model within its bounds, not the whole system.

## Run and confirm

1. Run `model_check` with the folder of the models. Read each result. When a rule is broken you get the shortest path as numbered steps: replay it against the real code, one step per line. If a step cannot happen in the code, the model is wrong; fix the model and say what was wrong. If every step can happen, it is a bug in the code.
2. When the model describes the code as it is now, call `model_confirm` with the path of its `.model.json`. That stamps the covered files. Until then the check refuses to count the model.
3. Run `model_check` once more and see it pass. DuckDock draws the statechart of the model into the task and into the project's review: the whole system when the checker could walk it, with every broken rule marked on it.

## When the checker is missing

The checker is DuckDock's own: `model_check` runs it and says what this machine lacks and which Java it found. Never look for TLC, `tla2tools.jar` or Java on the disk (`which`, `find`, Homebrew folders) and never run `java -version` yourself: your shell may not see the Java DuckDock runs, so its answer is not this machine's. Run `model_check` first and report what it says. When `model_check` says Java or the checker is missing, do not download, build or copy a checker yourself, and write nothing into DuckDock's own folder. End your turn with a question to the person that names only what `model_check` says is missing, Java first: the person installs Java; DuckDock installs the checker with Install in Settings › Models › Model check or through the lead agent. Your model stays in the repository and the check runs once they have.

## When you change code a model covers

The check fails as soon as a covered file differs from its stamp, even if the rules would still hold: a pass on a model of old code looks like a proof and is not one. Read your change against the model. Decide which it is: nothing the model describes changed; the shape changed (a step became two, a branch or a new path appeared), so the model must follow; or the promise itself changed on purpose, so the rule and its sentence must change and your report must say so. Update the model from the code before you rerun, not from what makes it pass. Then `model_confirm` and `model_check`.

## Report

In report_result say in plain words: the promise you checked, the bounds, what the check found, what you broke to see it fail, and what the model does not cover.
