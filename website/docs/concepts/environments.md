---
title: Environments
description: An environment is a place where the project runs so that it can be looked at. DuckDock refreshes it and checks that it is alive.
---

# Environments

An environment is a place where the project is running so that it can be looked at, for example a local stack.
The rule: everything that can be checked is done by DuckDock itself, not by an agent.

## What an environment is made of

An environment is described in the project settings, under <Label>Access and environments</Label>, or with the
`environment.save` command. Only a person who manages DuckDock may: the commands run on this machine. The lead
agent proposes an environment as a [draft](./drafts.md); nothing is saved until you press <Label>Save</Label>.

| Field | Required | What it is |
|---|---|---|
| `project_id` | yes | The project the environment belongs to. |
| `name` | yes | Its name. |
| `refresh_command` | yes | What DuckDock runs to bring the environment up to date. |
| `status_command` | no | What DuckDock runs to ask whether it is alive. |
| `stop_command` | no | What DuckDock runs to stop it. |
| `url` | no | Its address. Two environments on one address are not saved. |
| `dir` | no | A folder on this machine the environment belongs to. It must exist. |
| `serves` | no | Related projects that run in the same environment: an API and its interface in one stack. |

## How DuckDock runs it

- DuckDock runs the commands of an environment in its folder (`dir`), or in the project's repository folder when
  it has none.
- Refreshes go one at a time per environment. After the refresh command DuckDock runs the status command until
  the environment answers, and records the commit of every project that runs in it. An environment that does
  not answer counts as a failed refresh.
- Once a minute it asks whether the environment is alive.
- A task agent only reads an environment: the address, the state and the commit are in its instructions. An
  agent cannot refresh or stop one.

## Commands

| Command | What it does |
|---|---|
| `environment.save` | Describe an environment, or change one by id. |
| `environment.refresh` | Bring an environment up to what the main checkouts of its projects hold now. Answers at once; the state of the environment shows how it went. |
| `environment.stop` | Stop an environment with its stop command. |
| `environment.remove` | Forget an environment. What it runs is not stopped. |

## In a pipeline

A step of the type [`environment`](./step-types.md#environment) refreshes the environments of the project. It
goes after the merge. On a failure it returns the task to the author with the output of the command. In a
project without environments it is passed by.

A pipeline that delivers to a local stack can end this way:

<Route label="A pipeline that refreshes the environment">
  <Step by="agent" name="Build" kind="work" />
  <Step by="DuckDock" name="Project check" kind="check" />
  <Step by="agent" name="Architecture and quality" kind="review" />
  <Step by="agent" name="Knowledge update" kind="knowledge" />
  <Step by="you" name="Acceptance" kind="human" />
  <Step by="DuckDock" name="Merge" kind="merge" />
  <Step by="DuckDock" name="Environment refresh" kind="environment" />
</Route>

## What is not built

An environment per task does not exist: an environment follows the base branch of its projects.
