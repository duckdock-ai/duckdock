---
title: A pipeline through a pull request and CI
sidebar_label: Pull request and CI checks
description: Build a pipeline that opens a pull request, waits for the checks of your hosting, and merges after a person accepts.
---

# A pipeline through a pull request and CI

This guide builds a pipeline where the task's branch becomes a pull request, the checks of your hosting run
on it, and a person decides after they pass.

A project has no pipeline by default: a task goes to one agent, and a Coder task ends with your decision and a
local merge. Build this pipeline when you want the pull request and CI on the way.

<Route label="A pipeline through a pull request and CI checks">
  <Step by="agent" name="Build" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="DuckDock" name="Pull request" kind="pull" />
  <Step by="DuckDock" name="CI checks" kind="checks" />
  <Step by="you" name="Acceptance" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
  <Step by="DuckDock" name="Push" kind="push" />
</Route>

## Before you start

- The project is a repository with a remote on GitHub.
- The `gh` program is installed on the machine DuckDock runs on. Both hosting steps call it. If it is not
  found, the step holds the task and says so.
- DuckDock can reach the repository. Connect GitHub under <Label>Settings › Connections</Label> (see
  [Code hosts and services](../using/code-hosts-and-services.md)). The push and the pull request then go
  through the task author's own connection, or a shared one, so the request is opened in the author's name.
  Without a GitHub connection, `gh` and git use the sign-in already on the machine (`gh auth login`).
- The project has a [check command](../getting-started/first-project.md#set-the-check-and-prepare-commands).
- You have an agent that changes files. DuckDock starts with one called Coder; the <Label>Agents</Label> screen
  shows the names of all of them. The example uses `Coder`; put in another name if yours differs.
- The same GitHub connection also serves later steps that comment, label or merge through
  [service actions](../concepts/step-types.md#service).

## Build the pipeline

Draw it on the canvas, ask the lead agent for it, or save it with one command. `pipeline.save` takes the
steps in order: `pass` goes to the next step, and a returning outcome goes back to the nearest step that
changes code.

When you ask the lead agent, it does not save the pipeline itself. It opens a [draft](../concepts/drafts.md) in the
pipeline editor, and nothing is saved until you press <Label>Save</Label>.

```sh
duckdock run pipeline.save --input '{
  "name": "Through a pull request",
  "purpose": "Changes that must pass the checks of the hosting before a person looks.",
  "steps": [
    { "name": "Build", "type": "work", "agent": "Coder" },
    { "name": "Project check", "type": "check" },
    { "name": "Pull request", "type": "pull" },
    { "name": "CI checks", "type": "checks", "policy": { "timeout_minutes": 90 } },
    { "name": "Acceptance", "type": "human" },
    { "name": "Merge", "type": "merge" },
    { "name": "Push", "type": "push" }
  ]
}'
```

A pipeline saved this way is published at once. To make it the route of new tasks, pick it as the project's
<Label>Default pipeline</Label> in the project settings, or choose it for a single task when you create it.

## What each hosting step does

### Pull request

1. Commits what is left in the task's copy, pushes the task branch to the remote and sets its upstream. The
   remote is the step setting <Label>Where to push</Label>; empty means `origin`.
2. Looks for an open pull request of that branch. If there is one, the push has already updated it, and the
   step passes.
3. Otherwise opens one with `gh pr create` against the branch in <Label>Merge into</Label>, or the project's base
   branch when that is empty. <Label>Request title</Label> and <Label>Request description</Label> take
   [values](../concepts/expressions.md) such as `{{report}}`; empty, they are the task's title and description.
   With <Label>Draft</Label> on, the request opens as a draft.

When the remote is on GitHub and the task's author may not write to that repository, the step forks it
under the author's account (or finds the fork they already have), pushes the branch there and opens the
request from the fork. Later pushes to the request, such as a refresh, go to the fork as well. The step asks
GitHub with the same connection it pushes with, so whether a fork is needed is decided for that account.

The address of the request goes into the task's feed and report. If the push fails or the request cannot be
opened, the task waits for you with the reason.

### CI checks

The step reads the checks of the task's pull request.

| What the checks say | What the step does |
|---|---|
| Every check passed or was skipped | `pass`: the task goes on. |
| Any check failed or was cancelled | `fail`: the task returns to the worker with the names and links of the failed checks. |
| Something is still running, or no check has reported yet | The task is parked without a slot and read again half a minute later. |
| The time limit ran out | The task waits for a person, with the list of checks as it stood. |

The time limit is the step's `timeout_minutes`; without one it is an hour.

When the checks fail, the worker fixes the code, the project check runs again, the *Pull request* step pushes
the branch into the same request, and the checks are read anew. Each return is a rework round and counts
towards the pipeline's limit.

## Watch the pull request until it is merged

Instead of waiting for the checks once, a pipeline can keep the request healthy while people review it. The
template *Code → PR → watch* (*Pipelines → New pipeline → From a template*, or `pipeline.from_template` with
the key `code_pr_watch`) is made of four ordinary steps:

<Route label="Code, pull request and a watch">
  <Step by="agent" name="Code" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="DuckDock" name="Pull request" kind="pull" />
  <Step by="DuckDock" name="Watch the pull request" kind="watch" />
</Route>

After the request is open the task waits at the [watch step](../concepts/step-types.md#watch). It wakes only
when the request changes: a failed check, a new remark from someone who can write to the repository, a
conflict with the base, a merge or a close. A real failure or a remark goes back to the worker with the log or
the thread; the worker fixes it, answers the thread, the project check runs, and the *Pull request* step
pushes the fix into the same request. The watch then posts the answers and resolves the fixed threads.

What the watch never does: merge, approve, turn on auto-merge or force-push. The worker's shell refuses those
commands while the task watches, and changes to protected files (workflows, `CODEOWNERS`, agent instructions,
hooks, secret-shaped names) are not pushed until you allow that commit on the task. A problem that keeps
coming back after three fixes, and remarks that ask for a redesign, raise a security finding or open a design
debate, are handed to you under *For me* with what was tried.

You can also start a watch from the project's *Pull requests* view: **Finish or watch → Finish and watch**
works on the branch and then watches, **Watch only** waits and acts only when something is wrong. Stop a watch
on the task with **Stop watching**.

## Merging stays local

The merge is done by DuckDock in your repository, not by the hosting: the *Merge* step brings the base branch
into the task's branch, repeats the project check when the base had moved, and merges. The *Push* step then
pushes the base branch. Once the base branch on the remote contains the commits of the request, the hosting
marks the request merged on its own.

If you leave *Merge* and *Push* out, acceptance ends the task and the request stays open for you to merge on the hosting.

## Why this order passes the publishing check

A pipeline cannot be published when a person or a merge can be reached from code changes without proof.
Here both the *Project check* and the *CI checks* prove the work before *Acceptance*. See
[The check before publishing](../concepts/pipelines.md#the-check-before-publishing).

## Agents cannot push

A task agent's shell refuses `git push`, however the command is spelled. The push in this pipeline is performed
by DuckDock itself, at steps you placed, with the task author's connection.

## Work with PRs: merge only what is green on a fresh base

The template *Work with PRs* (key `work_with_prs`) takes a task all the way to a merged pull request. An agent
does the parts that need judgement, and fixed gates that code checks guard it. You keep the last word.

<Route label="Work with PRs">
  <Step by="agent" name="Work" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="agent" name="Review" kind="review" />
  <Step by="DuckDock" name="Pull request" kind="pull" />
  <Step by="DuckDock" name="Watch until green" kind="watch" />
  <Step by="DuckDock" name="Refresh branch" kind="refresh" />
  <Step by="DuckDock" name="Green on fresh base" kind="fresh" />
  <Step by="agent" name="Project decisions" kind="decisions" />
  <Step by="person" name="Your decision" kind="human" />
  <Step by="DuckDock" name="Merge the PR" kind="merge" />
</Route>

- The watch ends once the checks are green (`watch_until: green`).
- [Refresh branch](../concepts/step-types.md#refresh) merges the current base into the branch, pushes it and waits
  for CI on that head. Checks that went green on an older base do not count.
- [Green on fresh base](../concepts/step-types.md#fresh) checks it once more by code right before you decide.
  Your decision requires the evidence `fresh` too.
- [Project decisions](../concepts/step-types.md#decisions) checks the change against the project's documented
  decisions last. Your decision holds while one is broken: send the work back, or accept with a reason.
- Under autonomy the decision passes by itself.
- The merge goes through the service at exactly the head that was checked (`merge_through: pull`).
- Failed checks, conflicts and remarks go to an *Integrate* step. Give it the built-in **Integrator** agent: it
  never pushes, force-pushes, merges or reads your keys.

The template *Release* (key `release`) runs the same gates for a version pull request:

1. It asks for the version in its start form.
2. The **Release** agent bumps the version and writes the notes from the merged pull requests.
3. DuckDock opens the request from `chore/release-<version>`.
4. After the merge the agent claims the release.
5. *Publish* stays your step.
