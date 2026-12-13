---
title: Improving the harness
sidebar_label: Improving the harness
description: DuckDock reviews how the agents' work went and proposes changes to pipelines, prompts, skills and tools. Nothing changes until a person accepts.
---

# Improving the harness

[Lessons](../concepts/skills-and-plugins.md#lessons-from-finished-work) improve skills from one task. The
improvement loop looks across the work of a whole project and proposes changes to DuckDock's setup itself:
pipelines and what each is for, agent prompts, skills, and the tools of a step. **Nothing changes until a person
accepts.**

## Where proposals come from

- **A review of the work.** Once a week (the setting `improvement_days`), and only when agents worked since the
  last one, a model reads what DuckDock recorded over the last 14 days. It reads where review returned work,
  why people rejected it, which steps were held, failed or retried, which tool calls were refused or failed,
  how many tokens each step took, which skills lessons changed, and which tasks the lead agent routed to the
  wrong pipeline. It proposes a change only when it is fairly sure (confidence 0.7 or more) and has evidence.
  Most reviews propose nothing.
- **The lead agent.** When a missing tool, a rule or a pipeline stands in its way, it files a proposal that
  says what it was trying to do.
- **By hand.** **Review the work** in the inbox runs a review now. The review is recorded as a run of the kind
  *Harness improvement*, so you see what it cost.

## The inbox

Proposals wait in **Harness improvements** on the *For me* page, and as an *Improvement proposed* notice. Each
proposal shows:

- what kind of change it is: pipeline, pipeline purpose, agent prompt, skill, tools, something missing, or a
  rule in the way;
- **Why**, and for one from the lead agent **What was being attempted**;
- **Evidence**: the signal, how many times it happened, and links to the tasks;
- **What runs on acceptance**: the exact commands, from a fixed list (pipeline, agent, skill and project
  changes). A proposal with no command says so, and accepting it puts a task for it on the board.

## Decide

| Button | What happens |
|---|---|
| **Accept** | DuckDock runs the commands in order, on your behalf, so the pipeline history and the skill log name you. If a command fails, the proposal is marked *Did not apply*, with the reason. |
| **Accept without eval** | For a change to prompts, skills or tools that has not been judged yet. Then it is your call. |
| **Reject** | You give a reason. The reason is kept: the same change is not proposed again, and the next review reads it. |

A change to prompts, skills or tools is first judged by the evals battery on real tasks: better, same or
worse. Until then it shows *Waits for evals*. After *worse*, only **Accept without eval** applies it.

Decided proposals stay below the open ones, with who decided and when. The lead agent may accept or reject
only after asking you.

## Settings and commands

`improvement_days` (7 by default; `0` for reviews by hand only) is in
[Configuration](../reference/configuration.md#settings).

| Command | What it does |
|---|---|
| `improvement.list` | Open and decided proposals of a project. |
| `improvement.review` | Run a review now. |
| `improvement.signals` | The counts a review reads. |
| `improvement.accept` | Accept a proposal; `without_eval` to skip the evals. |
| `improvement.reject` | Reject with a reason. |
