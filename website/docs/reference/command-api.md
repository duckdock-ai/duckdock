---
title: The command API
sidebar_label: Command API over HTTP
description: Every change in DuckDock is a named command. List them, read the input one takes and run it over HTTP.
---

# The command API

A change to DuckDock's data is a named command: `task.create`, `pipeline.publish`, `trigger.save`. The
interface, the lead agent, the command line and the outside connection all call the same commands, so a rule
written in a command cannot be bypassed from any of them.

Three routes of the server expose every command by name.

| Route | What it does |
|---|---|
| `GET /api/commands` | List the commands: `name`, `effect`, `description`, `lead`. |
| `GET /api/commands/<name>` | The input a command takes, as a JSON Schema. |
| `POST /api/commands/<name>` | Run the command. The body is its input. |

The `duckdock commands` and `duckdock run` commands of the [CLI](./cli.md) are these routes.

## Where the server is

The server listens on this machine only, at `http://127.0.0.1:4400` unless `DUCKDOCK_PORT` says otherwise. The
interface proxies `/api` to it, so the same routes answer on the interface's address.

The desktop app starts its own server on a loopback port it picks once and keeps in `desktop-port.json` in the
data folder, so the address stays the same between starts unless another program has taken that port.

## A command

| Field | What it is |
|---|---|
| `name` | `<area>.<verb>`, lower case: `task.create`, `task.stop`. |
| `effect` | `read` changes nothing. `write` changes DuckDock's data. `destructive` cannot be undone from the interface. |
| `description` | What the command does, written for whoever reads a list of tools. |
| `lead` | How the lead agent may run it. `free`: it runs it. `ask`: it asks the person first (every `destructive` command, unless it says otherwise). `draft`: it may only propose it as a [draft](../concepts/drafts.md), which the person saves or drops. `never`: the lead agent does not see it. |

Input fields are `snake_case`. Ids are strings. An optional field means *leave as is*.

## List the commands

```sh
curl http://127.0.0.1:4400/api/commands
```

```json
[
  { "name": "task.create", "effect": "write", "description": "Create a task in a project. It lands in the backlog; start: true queues it for the dispatcher at once. …", "lead": "free" },
  { "name": "pipeline.save", "effect": "write", "description": "Create a pipeline, or replace the steps of an existing one (pass id). …", "lead": "draft" }
]
```

## Read the input of a command

```sh
curl http://127.0.0.1:4400/api/commands/trigger.list
```

The answer wraps the JSON Schema of the input in `output`:

```json
{
  "output": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "properties": { "project_id": { "type": "string" } },
    "required": ["project_id"]
  }
}
```

## Run a command

```sh
curl -X POST http://127.0.0.1:4400/api/commands/task.create \
  -H 'content-type: application/json' \
  -d '{ "project_id": "<project id>", "title": "Fix the date format in the report", "start": true }'
```

The answer is `{ "output": … }` with what the command returned, or `null` when it returned nothing.

The input is checked against the command's schema before anything runs. This schema is the only check of the
input.

## Refusals

A command refuses with a code. The answer is `{ "error": "<text>" }` in the language of the workspace, with
the HTTP status of the code.

| Code | Status | When |
|---|---|---|
| `invalid` | 400 | The input does not fit the schema, or a rule of the command rejects it. |
| `forbidden` | 403 | The one who asks may not do this. |
| `not_found` | 404 | There is no such command, or what it names does not exist. |
| `conflict` | 409 | The state does not allow it now. |

Before a command is reached, the gate in front of `/api` answers `401` when a sign-in is required and missing,
and `403` when the role of the person does not allow the route.

## Who is asking

| How DuckDock is opened | Who a request is |
|---|---|
| To this machine only (the default) | The operator of the machine, who holds its key: the `x-duckdock-local` header, or the cookie a browser gets from the link of `duckdock dashboard`. |
| To people by invite | A signed-in person, by the `duckdock_session` cookie, with the rights of their role. |

A program on the same machine acts as the operator by sending the key of the machine in the `x-duckdock-local`
header. The key is in the file `local.key` in the data folder; whoever reads that file is the operator. The
`duckdock` command and the desktop app do this for you. A request without the key, or a session, gets `401`.

Every request must also come to an address of DuckDock's own (`localhost`, an IP address, `DUCKDOCK_HOST` or a
name in `DUCKDOCK_ALLOWED_HOSTS`). A request a browser sends from another page, and a change that is neither JSON
nor carries the header `x-duckdock-request`, `x-duckdock-local` or `authorization`, gets `403`.

The three command routes are open only to those who may manage DuckDock.

### Roles and effects

A role is data: which command effects it allows (`read`, `write`, `destructive`) and whether it may manage
DuckDock. A command is refused by its effect before it starts its work. This is why a command's `effect` must
be honest.

## The actor

A command knows who asks, and decides what that actor may do.

| Actor | Who it is |
|---|---|
| `operator` | A person at the interface or the command line. |
| `lead` | The lead agent, acting for the person who wrote to it. A `draft` command runs as `lead` only after the person saved the draft. |
| `agent` | A task agent, with its project and task. |
| `external` | An outside agent on the MCP connection, or a schedule. |

For example, a task agent is refused when it tries to change a task, and only a person may undo an accepted
task.

## Areas of commands

Run `duckdock commands` for the list your DuckDock has; a plugin can add its own. The built-in areas:

| Area | Examples |
|---|---|
| Projects | `project.create`, `project.update`, `project.repository`, `project.statuses`, `project.pipeline`, `project.release` |
| Tasks | `task.create`, `task.update`, `task.approve`, `task.reject`, `task.message`, `task.steer`, `task.stop`, `task.runFrom`, `task.undo`, `task.outputs` |
| Pipelines | `pipeline.save`, `pipeline.graph`, `pipeline.templates`, `pipeline.from_template`, `pipeline.publish`, `pipeline.versions`, `pipeline.trial`, `pipeline.pin`, `pipeline.group`, `pipeline.try_run`, `pipeline.runs` |
| Schedules | `trigger.list`, `trigger.save`, `trigger.fire`, `trigger.remove` |
| Webhooks | `webhook.list`, `webhook.save`, `webhook.secret`, `webhook.rotate`, `webhook.remove` |
| Environments | `environment.save`, `environment.refresh`, `environment.stop`, `environment.remove` |
| Agents and connections | `agent.create`, `agent.update`, `connection.create`, `connection.check`, `connection.usage`, `connection.spend`, `connection.costs`, `tool_server.create` |
| Drafts of the lead agent | `draft.save`, `draft.discard` |
| Services and code hosts | `service.connect`, `service.check`, `service.request`, `service.options`, `host.device_start`, `host.device_poll`, `host.repositories`, `source.hosts` |
| Notifications and reports | `notify.settings`, `notify.save`, `digest.today`, `digest.send`, `report.week` |
| Harness improvements | `improvement.list`, `improvement.review`, `improvement.accept`, `improvement.reject` |
| Knowledge and skills | `memory.save`, `proposal.accept`, `skill.inspect`, `skill.install` |
| Plugins | `plugin.list`, `plugin.install`, `plugin.enable`, `plugin.disable`, `plugin.reload`, `plugin.update`, `plugin.remove`, `plugin.forget_data`, `plugin.check` |
| People | `people.invite`, `people.approve`, `people.roles` |
| Spend | `spend.task`, `spend.project`, `spend.people`, `spend.agent` |
| Releases and processes | `release.create`, `process.run`, `process.stop` |
| DuckDock itself | `config.get`, `config.set`, `backup.create`, `setup.status`, `license.show`, `harness.measure`, `harness.caches` |

## Other entries

- **The event stream.** The interface gets changes over server-sent events at `/api/stream`.
- **MCP for an outside agent.** `/mcp/operator` serves a set of tools over MCP, opened by a key sent as
  `Authorization: Bearer <key>`. <Label>Settings › Accounts</Label>, under <Label>External connection (MCP)</Label>,
  issues the key and gives the command that connects Claude Code with it, once.
- **The OpenAI-compatible API.** `POST /v1/chat/completions` and `GET /v1/models`, opened by a person's API
  token: see [OpenAI-compatible API](./openai-api.md).
- **Health.** `GET /healthz` answers `{ "ok": true }` without a sign-in.
