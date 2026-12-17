---
name: plan-change
description: "Say what code you are going to add and change before you write it, so a person can accept or correct the shape of the change while it is still cheap. Use when a step asks for a plan or a design, or when a task changes more than a couple of functions, a public signature, or code many places use."
---

# Plan a change before writing it

A plan is not prose. It is the list of declarations you will add and change, which DuckDock draws on the real map of the code: the person sees what you will touch, what uses it and what it uses, and later the same map shows what was done as planned, what was not done and what was done beyond the plan.

## Write the plan

1. Read the code first. Find where the change belongs and what already uses it. A plan written before reading names things that do not exist.
2. Call `plan_change` once with every item. An item is one function, method, class or top-level value:
   - `file`: the path from the repository root.
   - `name`: the name as declared; a method is `Class.method`.
   - `action`: `add` for something new, `change` for something that exists, `remove` for something you will delete.
   - `why`: one sentence a person can judge without opening the file: what this piece will do or why it must change, not how.
3. Keep it to what the task needs. Every item is a promise; an item you will not touch is noise, and a change you make that is not in the plan shows up as done beyond the plan.

## When the step is only the plan

If the step asks for a plan or a design and not for code, stop after `plan_change`: write no product code. Report in a few lines what shape you chose, what you decided against and why, and what you are unsure about. The person reads the map and your report and either accepts or sends it back.

## Draw the shape when it has one

If the change has states and transitions, flows between services or parts, or a piece of architecture, the plan includes its diagram. Look for an existing one with `memory_search` first. Update it with `diagram_edit` when the plan changes what it shows: a project diagram changes as a proposal the person reviews with the plan. Draw a new one with `diagram_create` only when none shows this part. Name the diagram in your report.

## When you go on to write the code

Follow the plan. If the code shows the plan was wrong, call `plan_change` again with the corrected plan before you go further, and say in the report what changed and why. Do not leave a plan that the code no longer follows.
