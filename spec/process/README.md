# The DuckDock process specification, version `duckdock.process/v1`

This document defines how a project's process is kept as files in its repository. It covers the
project settings, statuses, task properties, pipelines, execution places, rule sets, rules,
permission rules and agents. Any tool may read and write these files.

The key words **must**, **must not**, **should** and **may** are used as in RFC 2119.

- The schemas in `schema/` are generated from the same definitions DuckDock reads the files with.
  The DuckDock repository fails its check when the two differ.
- The examples in `examples/` and the cases in `conformance/` are run by DuckDock's tests.

## 1. Files and layout

| Path | Content | Schema |
|---|---|---|
| `.duckdock/process.yaml` | Everything except agents. | `schema/process.v1.schema.json` |
| `.duckdock/agents/<name>.md` | One agent: YAML front matter between two `---` lines, then the agent's instructions as Markdown. | `schema/agent.v1.schema.json` (front matter) |

Rules for the files:

- Files are UTF-8 and YAML 1.2.
- Other files under `.duckdock/` are not part of the process, and a reader must ignore them.
- `<name>` is the agent's name made into a file name: lower case, every run of characters that are
  not letters or digits becomes one `-`, and the result is cut to 24 characters. Two agents whose
  names give the same file name get `-2`, `-3` and so on.

## 2. Compatibility

- **Version.** `.duckdock/process.yaml` must start with the field `version`, and its value must be
  `duckdock.process/v1`.
  - A reader must refuse a file without `version` and a file with a version it does not know.
  - A later version of this specification comes with a migration from the version before it.
  - A writer writes the latest version it knows.
- **Strict core.** A reader must refuse any field this document does not define, at any depth,
  except an extension field.
- **Extensions.** A field whose name starts with `x-` is an extension, at any depth and in agent
  front matter too.
  - A reader must ignore an extension field and must not refuse the file for it.
  - DuckDock does not keep extension fields when it writes the files again.
- **Lists are whole sets.** Every list in the files is the whole set, and `[]` clears it.
  - This holds for `hosts`, `carried`, `commands`, `risk_paths`, `statuses`, `properties`,
    `rule_sets`, `rules` and `permissions`.
  - A list or setting that is **left out** is not managed by the file and stays as it is.
  - `pipelines`, `places` and the agent files name what the project uses. These are shared by every
    project of a DuckDock workspace, so leaving one out never deletes it.
- **References by name.** Pipelines, steps, agents, statuses, places, rule sets and connections
  refer to each other by name, never by an internal id.

## 3. What is never in the files

- Secrets: keys, tokens, passwords, and the secret of an execution place.
- Model connections and service connections. They are named only: the agent's `connection`, a
  step setting that names a service connection, or `@author:<service>` for the task author's own.
- Data of the work itself: tasks, runs, knowledge pages, conversations, versions of pipelines, trial
  pins, canvas layout, sticky notes and step groups.
- Who may use DuckDock: people, roles, and permission rules of a person or of the whole workspace.
- The base branch. The files are read from the base branch, so they do not name it.
- Whether agents load the repository's own agent settings. Only a person sets this, in DuckDock.
- Which layer a project uses, where the layer is kept and the commits it was read at. A base never
  names a layer (section 8).

## 4. `.duckdock/process.yaml`

| Field | Type | Default | Meaning |
|---|---|---|---|
| `version` | string | required | `duckdock.process/v1`. |
| `project` | object | `{}` | The project settings, section 4.1. |
| `statuses` | list | left out | The board columns in order, section 4.2. |
| `properties` | list | left out | The task properties, section 4.3. |
| `pipelines` | list | `[]` | The pipelines the project uses, section 4.4. |
| `places` | list | `[]` | The execution places the project, its agents or its steps name, section 4.5. |
| `rule_sets` | list of strings | left out | The rule sets applied to the project, by shipped key (`solo`, `team`, `many_projects`, `make_it_a_check`, `system_problems`) or by the name a person gave a set. |
| `rules` | list | left out | The project's own rules, section 4.6. |
| `permissions` | list | left out | The permission rules, section 4.7. |
| `contract` | string | left out | A base's version for its layers, section 8. Required when `params` is given. |
| `params` | map | left out | What a layer may fill in, section 8. |

A file with the field `extends` is a layer, not a base. It holds other fields, section 8.

### 4.1 `project`

Every field is optional. A field that is left out is not changed.

| Field | Type | Meaning |
|---|---|---|
| `slots` | integer ≥ 1 | How many agents of the project work at once. |
| `archive_days` | integer ≥ 0 | How many days finished tasks stay on the board; `0` keeps them. |
| `check_command` | string | The project's check, run by `check` steps. |
| `prepare_command` | string | Run once in the fresh working copy of every task before its first agent. |
| `isolation` | `on` \| `off` | `on`: an agent's shell may write only inside its task and reach only `hosts`. |
| `agents_start` | `on` \| `off` | `on`: subtasks an agent proposes start at once, within slots and budgets. |
| `hosts` | list of strings | The hosts an isolated agent may reach: a name or `*.domain`. |
| `carried` | list of strings | Paths git ignores, copied into every task's working copy. |
| `commands` | list of `{name, command}` | Named shell commands a person starts with one click. Names are unique. |
| `gate` | object | Acceptance criteria of tasks without a pipeline: `criteria` (a list of conditions, each with `left`, `operator` and `right`), `combine` (`all` or `any`, default `all`) and `block` (default `false`; `true` means a task cannot be accepted while the criteria are unmet). |
| `risk_paths` | list of `{pattern, level, why}` | Sensitive places. `pattern` is a path pattern (`*` within a folder, `**` across folders), `level` names how risky it is, such as `medium` or `high`, and `why` is optional text. |
| `task_budget_tokens` | integer ≥ 0 | Weighted token limit per task; `0` for none. |
| `daily_budget_tokens` | integer ≥ 0 | The same, per day. |
| `weekly_budget_tokens` | integer ≥ 0 | The same, per seven days. |
| `place` | string \| null | The execution place of the project, by name; `null` for the machine DuckDock runs on. |
| `pipeline` | string \| null | The default pipeline of new tasks, by name; `null` for none. |
| `permission_template` | `read` \| `ask` \| `auto` \| `full` | The permission preset of the project. Its rules are not listed in `permissions`. |

### 4.2 `statuses`

| Field | Type | Meaning |
|---|---|---|
| `id` | string, optional | A stable id that tasks keep their status by. If it is left out, one is made from the name. |
| `name` | string | The column name. |
| `color` | string, optional | `gray`, `blue`, `orange`, `purple`, `green`, `red` or `yellow`. |
| `state` | string | The engine state the status stands for: `backlog`, `ready`, `running`, `review`, `blocked` or `done`. Every state must have a status. |

### 4.3 `properties`

| Field | Type | Meaning |
|---|---|---|
| `id` | string, optional | A stable id that task values are kept by. |
| `name` | string | The property name. |
| `type` | `select` \| `text` \| `number` \| `date` \| `checkbox` | The kind of value. |
| `options` | list, optional | The choices of a `select` property. Each choice has `name` and optionally `id`, `color`, and `flow`: a pipeline, by name, that a task with this choice goes through. |

### 4.4 `pipelines`

A pipeline is a graph of steps. Tasks go through it from its first step.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | string | required | Unique among the pipelines of the workspace. |
| `purpose` | string | `""` | Which tasks the pipeline is for. |
| `max_loops` | integer ≥ 0 | DuckDock's default | Rounds of rework before a task waits for a person. |
| `failure_flow` | string \| null | `null` | The pipeline, by name, that a new task is put on when a task of this one fails. |
| `inputs` | object \| null | `null` | The start form: a JSON Schema of type object. |
| `steps` | list, at least one | required | The steps. The first one is the entry. |

A step:

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Unique within the pipeline. |
| `type` | string | The step type: `work`, `review`, `check`, `human`, `command`, `merge`, `push`, `pull`, `join`, `take`, or a type a plugin adds. |
| `agent` | string, optional | The agent that performs the step, by name. `$task` means the agent chosen for the task (only for `work`). Required for steps an agent performs. |
| `skills` | list of strings, optional | Skills added for this step. |
| `settings` | map of strings, optional | The settings the step type declares. A setting that names pipelines holds pipeline names separated by commas. A setting that names a service connection holds the connection's name. |
| `note` | string, optional | A note for people, at most 200 characters. |
| `note_shown` | boolean, optional | Show the note on the diagram. |
| `place` | string, optional | The execution place of the step, by name. |
| `status` | string, optional | The project status, by name, that tasks show while on this step. |
| `policy` | object, optional | `tries` (1–5), `wait_seconds`, `timeout_minutes`, `on_fail` (`stop`, `pass` or `error`), `answer_hours`, `alone`, and `off` (the step is kept but passed by). |
| `limits` | object, optional | Narrows what the step may reach: `files` (`read`), `network` (`local`), `browser` (`off`), `tools` (tool server slugs; `[]` means none), and `subagents`. A step never widens what its agent may reach. |
| `next` | map, optional | Where each outcome leads: a step name, `done` for the end, or a list of step names that run at the same time and meet at a `join`. An outcome left out goes to the next step in order (`pass`) or back to the nearest step that changes code (a returning outcome). In a base, `point:<name>` leads to the steps a layer puts there (section 8). |
| `when` | string, optional | In a base: the `switch` parameter, by name, that turns the step on. When it is `off`, the step is kept and passed by, as with `policy.off`. |

### 4.5 `places`

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | string | required | Unique in the workspace. |
| `kind` | string | required | The kind of place, such as `docker`. |
| `settings` | map | `{}` | The settings of the kind, such as `image`, `network`, `cpus`, `memory_mb`. Never a secret. |
| `idle_minutes` | integer ≥ 1 | `30` | How long an idle place is kept. |

### 4.6 `rules`

A rule says: when `event` happens, if the `checks` hold, run `command` with `input`.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | string | required | Rules are matched by name on import. |
| `event` | string | required | A task event, such as `task.waits`. |
| `checks` | list of `{left, operator, right}` | `[]` | Conditions over `{{task.…}}`, `{{evidence.…}}`, `{{gate.…}}` and `{{event.…}}` values. |
| `combine` | `all` \| `any` | `all` | How the checks combine. |
| `command` | string | required | A command that rules may run. |
| `input` | map of strings | `{}` | The command's input. Values may hold `{{…}}` values. |
| `decides` | boolean | `false` | Whether the rule may run a command that decides for a person. |
| `off` | boolean | `false` | The rule is kept but does not run. |

The person who imports the file turns the rules on, and a rule runs in that person's name.

### 4.7 `permissions`

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | string | required | `command`, `tool`, `host`, `edit`, `app`, or a kind a plugin adds. |
| `pattern` | string | required | For a command, the words it starts with, plus `*`. For an edit, a path glob. For a host, a name or `*.domain`. For a tool, a name with `*`. |
| `effect` | `allow` \| `ask` \| `deny` | required | A `deny` anywhere wins, then `ask`, then `allow`. |
| `place` | `any` \| `inside` \| `outside` | `any` | Inside or outside the isolated box. |
| `match` | any | left out | A finer match in the form its kind defines. |
| `scope` | `project` \| `step` \| `agent` | required | What the rule applies to. |
| `pipeline` | string | — | For `scope: step`: the pipeline, by name. |
| `step` | string | — | For `scope: step`: the step, by name. |
| `agent` | string | — | For `scope: agent`: the agent, by name. |
| `note` | string | `""` | A note for people. |
| `risk` | string | `""` | The line shown with the question or the refusal. |
| `remember` | boolean | `true` | Whether an answer may be remembered as a rule. |

## 5. `.duckdock/agents/<name>.md`

The front matter fields, all optional:

| Field | Type | Meaning |
|---|---|---|
| `name` | string | The agent's name. If it is left out, the name is the file name. If it is given, the file name must be made from it (section 1). Otherwise the file is refused. |
| `about` | string | When to give it work. |
| `role` | string | A free label. |
| `runtime` | string | The runtime it runs on, such as `claude-code`. |
| `model` | string | The model. |
| `effort` | `""` \| `low` \| `medium` \| `high` \| `xhigh` \| `max` | How hard it thinks. |
| `read_only` | boolean | It may read and run, but never change the project's files. |
| `browser` | boolean | Whether it gets a browser. |
| `internet` | `open` \| `off` | Whether it may reach the internet. |
| `subagents` | integer 0–6 | How many sub-agents one run may start. |
| `skills` | list of strings | Skills it always has, by name. |
| `max_turns` | integer ≥ 1 | Turns one run may take. |
| `preset` | `read`, `ask`, `auto` or `full` | Its own permission preset in every project; left out, it follows each project. |
| `look` | string | How its duck looks. |
| `connection` | string \| null | The model connection, by name; `null` for the first connection of its runtime. |
| `place` | string \| null | Its execution place, by name; `null` for the machine DuckDock runs on. |

The Markdown after the front matter is the agent's instructions (its `prompt`).

## 6. Import

Every DuckDock entry imports the same way: the interface, the command line, the lead agent and the
command `process_file.import`.

1. **Read.** The files are read against the schemas. Every problem in a file is reported with its
   file and field path, and nothing changes.
2. **Plan.** The files are compared with the project by name, and the import plan lists:
   - every item that would be created, changed or removed;
   - removals first, then changes that widen what agents may do (isolation off, new hosts, an
     `allow` rule, a rule that decides, an agent that may write or reach the internet, a step that
     loses a limit, a freer template);
   - for each shared pipeline or agent, the other projects that change with it;
   - with a layer, whether each item comes from the base, the layer or both (a base pipeline whose
     point the layer filled).

   Equal items are left out, so importing the same files again changes nothing.
3. **Apply.** Each item runs as the same DuckDock command that the interface uses, in order: places,
   agents, statuses, pipelines, properties, project settings, template, removals, rule sets, rules,
   permissions.
   - Every check of those commands applies, including the checks before a pipeline is published:
     every outcome leads somewhere, no loop runs without a limit, code is checked before it reaches
     review, a person or a merge, and pipelines do not call themselves in a circle.
   - All items run in one transaction. The first refusal leaves everything as it was, and reports
     the item and the reason.
4. **Shared items.** A pipeline or agent that another project also uses is changed only when the
   person agrees to change those projects too.
5. **Who may import.** A person who may manage DuckDock. The lead agent may only propose an import,
   as a draft that the person saves. A project's rules may never import.

`duckdock process check [folder]` reads the files and imports them as a trial into a new,
empty DuckDock that it starts itself. It prints the plan and every refusal, and exits non-zero on
any refusal. It needs no running DuckDock, so CI can run it.

- Connections that this empty DuckDock does not have are listed as not checked here; they do not
  fail the check.
- A step type that is not built in fails the check, as it would fail to publish.

## 8. Layers

A base is an ordinary process file that declares `contract` and `params`. A layer is a process folder
whose `.duckdock/process.yaml` has `extends`. A layer fills the base's parameters and adds its own
pipelines, agents and `deny` or `ask` rules. Reading a base with a layer gives one ordinary process,
which is imported as in section 6.

### 8.1 Parameters of a base

Each entry of `params` is a parameter, by name:

| Field | Type | Meaning |
|---|---|---|
| `type` | `text` \| `switch` \| `steps` | What the layer gives: a string, `on` or `off`, or a list of steps. |
| `default` | string, optional | The value without a layer. For `text` it is `""`; for `switch`, `off`; for `steps`, `done` or a step of `pipeline`. |
| `about` | string, optional | What the parameter is for. |
| `pipeline` | string | For `steps`: the base's pipeline, by name, with the point. |
| `exits` | map, optional | For `steps`: the ways back, each a name and a step of `pipeline`. A layer's step leads to one as `exit:<name>`. |

### 8.2 Fields of a layer

| Field | Type | Meaning |
|---|---|---|
| `version` | string | `duckdock.process/v1`. |
| `extends` | string \| object | The base: `<from>@<range>`, or `from`, `dir` and `range`. |
| `params` | map, optional | The values of the base's parameters. |
| `pipelines` | list | Pipelines the layer adds, section 4.4. |
| `permissions` | list, optional | `deny` and `ask` rules the layer adds, section 4.7. |

`from` is a folder relative to the layer's folder, or the project's own repository as
`github:<owner>/<repo>` or its address. `dir` is the folder inside it that holds `.duckdock/`, `.` by
default. `range` is a semver range that the base's `contract` must fall in. The layer's agents are its
`.duckdock/agents/` files.

### 8.3 Reading a base with a layer

The result is one ordinary process. It is made in this order, and a reader must refuse the files, with
the reason, when a rule is broken:

1. **One level.** A base must not have `extends`. A layer's base must have `contract`, and `contract`
   must fall in `range`.
2. **The base's parameters.** A file with `params` must have `contract`. Every parameter must be used:
   a `text` or `switch` as `{{params.<name>}}`, a `switch` also as a step's `when`, a `steps` as
   `point:<name>` in the `next` of exactly one step of its `pipeline`. A placeholder must name a `text`
   or `switch` parameter. A step's `when` must name a `switch`. The `default` and the `exits` of a
   `steps` parameter must name steps of its pipeline, or `done`.
3. **Where a parameter may stand.** Only in an agent's instructions, a step's `settings` values, a
   step's `note` and a pipeline's `purpose`. A placeholder in any other field, such as a permission
   rule, `hosts` or a name, is refused.
4. **Values.** A layer may give only parameters the base declares, each of its type. A text value that
   looks like a key or a token is refused.
5. **Substitution.** Each placeholder is replaced, in one pass, by the layer's value or the default. The
   instructions of an agent lose trailing blank lines after it. Values of the task (`{{task.…}}`,
   `{{evidence.…}}` and others) are left for DuckDock to fill while it works.
6. **Switches.** A step whose `when` switch is `off` gets `policy.off: true`; the field `when` is
   dropped.
7. **Points.** Without a value, `point:<name>` becomes `default`. With one, it becomes the first of the
   layer's steps, which are added to the end of the pipeline. A layer's step leads only to another of
   its steps, to `done` or to `exit:<name>`, which becomes the step the base declares for that exit. Its
   name must differ from every step of the pipeline.
8. **Additions.** The layer's pipelines and agents are added. Their names must differ from the base's.
   Its permission rules are added after the base's.
9. **No wider rights.** A layer may only narrow what agents may do. In this version an `allow` rule
   from a layer is refused. `deny` and `ask` rules are added. A layer may not set the project
   settings, statuses, properties, places, rule sets or rules.

### 8.4 Import, export and drift with a layer

- The person names the layer when importing. DuckDock reads the base from the layer's `extends` and
  imports the result as in section 6. It remembers the layer, the items the layer brought and the
  commits both were read at.
- Writing the files of a project with a layer writes only the base: the base's parameters and points
  come back, and no item or value of the layer is written.
- When the base on the base branch or the layer changes, DuckDock reads them together again and offers
  the plan. While neither has changed, it offers nothing. When the layer cannot be read, DuckDock says
  so and keeps what was last applied.
- Who may be offered a layer, such as only people who may push to the repository, is DuckDock's
  behaviour, not part of the format.

## 9. Examples

`examples/` holds complete, valid process folders. DuckDock's tests import each one.
`conformance/valid/` holds more valid cases. Each case in `conformance/invalid/` holds a
`.duckdock/` folder, or a `base/` and a `layer/` folder, and an `error.txt` file with the exact message
DuckDock gives for it. Each case in `conformance/layered/` holds `base/`, optionally `layer/` (whose
`extends` is `../base`), and `resolved/`: reading the base with the layer must give the files in
`resolved/` byte for byte, and they must import without a refusal.

A minimal file:

```yaml
version: duckdock.process/v1
project:
  check_command: bun test
pipelines:
  - name: Build and check
    steps:
      - name: Build
        type: work
        agent: Builder
      - name: Check
        type: check
      - name: Accept
        type: human
```

with `.duckdock/agents/builder.md`:

```markdown
---
name: Builder
model: sonnet
---

Make the change the task asks for. Keep it small.
```
