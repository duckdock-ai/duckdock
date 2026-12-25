---
title: Writing a plugin
sidebar_label: Write a plugin
description: Add a step type and a command to DuckDock with a plugin. The manifest, the register function, and turning it on.
---

# Writing a plugin

A plugin adds to DuckDock through one contract: an object with an `id` and a `register(api)` function. The
built-in parts go through the same contract: the built-in step types are the plugin `duckdock.steps`, and
their performers are the plugin `duckdock.performers`.

Through the contract a plugin can add:

- **a step type**, with its outcomes, its settings, the words the editor shows, and the code that performs it;
- **a command**, which then reaches HTTP, the command line, the lead agent and the outside connection like any
  other command.

:::warning A plugin is trusted code
A plugin's code runs inside the server process with everything the server can reach. There is no sandbox:
turning a plugin on is trusting its author.
:::

This guide builds a plugin named `release-notes` with one step type and one command.

## 1. Make the folder

Plugins live in the `plugins` folder of DuckDock's data folder, one folder per plugin. The folder's name is
the plugin's id.

```text
~/.duckdock/plugins/
└── release-notes/
    ├── plugin.json
    └── index.js
```

The id is lower-case letters, digits and dashes, starts with a letter, and is 2 to 40 characters long.

## 2. Write the manifest

```json title="plugin.json"
{
  "id": "release-notes",
  "name": "Release notes",
  "version": "0.1.0",
  "description": "Adds a step that checks the changelog and a command that counts its entries.",
  "api": 1,
  "entry": "index.js"
}
```

| Field | Required | What it is |
|---|---|---|
| `id` | yes | Must be the same as the folder's name. |
| `name` | yes | Shown in the list of plugins. Up to 80 characters. |
| `version` | no | Up to 40 characters. |
| `description` | no | Up to 400 characters. |
| `api` | yes | The contract version the plugin was written for. Today it is `1`. A plugin written for another version is refused. |
| `entry` | no | The file to load, inside the folder. Default: `index.ts`. |

The manifest is read without running the plugin.

## 3. Write the entry

The entry's default export is the plugin: its `id`, the same as in the manifest, and `register`.

```js title="index.js"
export default {
  id: 'release-notes',
  register(api) {
    api.step(
      {
        id: 'release-notes.changelog',
        does: 'Passes when the task changed the changelog file.',
        performer: 'dock',
        section: 'checks',
        proves: true,
        outcomes: [
          { id: 'pass', to: 'next' },
          { id: 'fail', to: 'author', rework: true, failure: true },
        ],
        settings: [
          { id: 'file', required: true, does: 'The changelog file, a path in the repository.', words: { en: { label: 'Changelog file', hint: 'A path in the repository', example: 'CHANGELOG.md' } } },
        ],
        words: { en: { label: 'Changelog', hint: 'Passes when the task changed the changelog file.' } },
      },
      {
        inWorktree: true,
        run: async ({ task, project, stage }) => {
          const file = stage.settings?.file ?? '';
          const changed = await Bun.$`git -C ${task.worktree} diff --name-only ${project.base_branch}...HEAD`.text();
          return changed.split('\n').includes(file)
            ? api.ends('pass', { note: `${file} was updated.` })
            : api.ends('fail', { note: `${file} was not updated.`, input: `Add an entry for this task to ${file}.` });
        },
      },
    );

    api.command({
      name: 'release-notes.count',
      effect: 'read',
      description: 'How many version sections a changelog file of a project has.',
      input: api.z.object({ path: api.z.string() }),
      run: async ({ path }) => {
        const text = await Bun.file(path).text();
        return { sections: text.split('\n').filter((line) => line.startsWith('## ')).length };
      },
    });
  },
};
```

### The `api` object

`register` is called with an object scoped to your plugin.

| Member | What it does |
|---|---|
| `api.id` | The plugin's id. |
| `api.z` | The schema library. A command's input must be a shape made with it. |
| `api.step(type, run?)` | Adds a step type and, with the second argument, the code that performs it. |
| `api.perform(kind, run)` | Adds the performer of a step type this plugin added. |
| `api.service(spec)` | Adds a service: its connection form, its ready actions and its lists. |
| `api.command(command)` | Adds a command. With `rules: 'free'` a project's rules may run it too; `rules: 'decides'` marks a decision that is a person's, which a rule runs only when it is allowed to decide. Without `rules`, no rule runs it. |
| `api.tool(tool)` | Adds a tool an agent calls directly: a task agent, the lead agent or both. |
| `api.on(event, listener)` | Hears what happens: a task changed, a message came, a run ended. |
| `api.guard(event, policy)` | Decides before something happens: may an agent call a tool, may a pipeline go live. |
| `api.settings(shape)` | Declares the plugin's settings; DuckDock draws the form from it. |
| `api.setting(key)` | The current value of a setting, or its default. |
| `api.secret()` | A text setting that is stored encrypted and never shown. |
| `api.store({ migrations })` | The plugin's own SQLite database, kept outside its folder, with queries through `api.drizzle` and tables from `api.sqlite`. |
| `api.state(namespace?)` | Small values kept by key in DuckDock's database, with an optional time to live. |

**A plugin owns only names that start with its id and a dot**: `release-notes.changelog`,
`release-notes.count`. It cannot replace a step type or a command that exists.

When `register` throws, everything the plugin had added so far is taken back, and the plugin is shown as
failed with the reason.

## A step type

| Field | What it is |
|---|---|
| `id` | The name of the type. Starts with the plugin's id and a dot. |
| `performer` | Who performs it: `agent`, `dock` or `human`. |
| `section` | Where the step panel of the editor lists the type: `agents`, `people`, `checks`, `git`, `services`, `branching`, `waiting` or `pipelines`. |
| `outcomes` | The outcomes the step can end with. |
| `does` | One sentence in English on what the step does. The lead agent reads it in `list_workflow` when it builds a pipeline. |
| `settings` | The settings a step of this type takes: each has an `id`, may be `required`, carries `words`, and says in `does` what it is. |
| `words` | What the editor shows, per language: `label`, `hint`, `example`. Without the current language, `en` is shown. |
| `readOnly` | The step does not change files. |
| `timed` | The step's policy can set a time limit per try. |
| `proves` | The step counts as proof of the work, as a check does. |
| `runsChecks` | The step runs the project's tests or builds, so it counts against `machine_checks`, the check steps that run at once on the machine. |
| `needsProof` | The step cannot be reached from code changes without a proving step in between. |
| `together` | The step can stand inside a group. |
| `records` | The kinds of evidence the step records, such as `review`. An agent step that records `review` has its verdict and findings kept as review evidence, and `{{task.has.review}}` is yes for a route with it. |
| `merges` | The step merges the task's branch. The merge outlook before a decision is taken from the next step ahead marked so. |
| `delivers` | The step delivers the work (a merge, a pull request), so accepting a task with it ahead applies changes. |
| `standard` | A place the type takes in a route DuckDock builds itself: `after-work`, `last`, `delivery`, or `pull-delivery` for a task taken from a pull request. |

A setting's `pick` also tells DuckDock what the setting holds: a setting picked as `service` must name a working
connection, and one picked as `pipeline` or `pipelines` must name pipelines that exist, before the pipeline is
published.

An outcome is `{ id, to, rework?, failure? }`:

| Field | What it is |
|---|---|
| `id` | The name of the outcome, such as `pass`. |
| `to` | Where it leads by default in a chain: `next`, `author` (the last step where an agent changed files) or `start`. |
| `rework` | The outcome counts as a rework round. |
| `failure` | The outcome counts as a failure of the step, for its policy. |

The editor, the diagram and the task route take types and outcomes from the server, so they show a new type
without a change.

## The code that performs a step

The second argument of `api.step` is for steps DuckDock performs itself:

| Field | What it is |
|---|---|
| `run(ctx)` | Performs the step. `ctx` holds `task`, `project`, `stage` and `timeoutMs`. |
| `inWorktree` | `true` makes sure the task has a working copy before `run` is called. |
| `idle(project)` | Return `true` to have the step passed by in a project where it has nothing to do. |
| `tryOut({ stage, task, author })` | Lets a person try one step of this type from the editor without a task going through the pipeline (`pipeline.try_step`). Returns what was sent and the answer: `{ passed, status, sent, answer, fields }`, or a result made with `api.holds`. |

The step's own settings are in `ctx.stage.settings`, by setting id.

`run` returns one of three results, made with the functions on `api`:

| Result | Meaning |
|---|---|
| `api.ends(outcome, { note?, input?, output? })` | The step ended with this outcome. `note` goes into the task's feed. `input` is what the next performer receives, for example the worker the task returns to. |
| `api.holds(text, question?)` | DuckDock cannot go further: the task waits for a person with this text. |
| `api.waits(until, afterwards?)` | Park the task without a slot until this time, in milliseconds since the epoch, then run the step again. |

Each result carries a `kind` (`ends`, `holds`, `waits`), and DuckDock tells them apart by it.

## A service

A service is a description, not code. Once it is added, it is in the catalogue of connections, its actions
are in the "Service action" step of every pipeline, its fields draw themselves in the step panel, and the lead
agent reaches it through the same commands. Nothing else has to be touched.

```js
api.service({
  id: 'release-notes.tracker',
  name: 'Our tracker',
  popular: false,
  site: 'https://tracker.example.com/settings/tokens',
  fields: [{ key: 'token', secret: true }],
  auth: { kind: 'headers', headers: { authorization: 'Bearer {token}' } },
  test: { method: 'GET', url: 'https://tracker.example.com/api/me' },
  lists: [{ id: 'boards', path: '/api/boards', items: 'boards', value: 'id', label: 'name' }],
  actions: [{
    id: 'card',
    name: { en: 'Create a card' },
    method: 'POST',
    path: '/api/boards/{board}/cards',
    body: '{"title":"{title}"}',
    fields: [
      { id: 'board', required: true, list: 'boards', words: { en: { label: 'Board' } } },
      { id: 'title', required: true, words: { en: { label: 'Title' } } },
    ],
  }],
});
```

| Field | What it is |
|---|---|
| `fields` | What the connection form asks for. A `secret` field is stored encrypted and never shown again. |
| `auth` | How a request is signed: headers by a template, basic, or a key in the address. |
| `test` | The request that proves a connection works. The address of the service is taken from it, or from `base`. |
| `lists` | What a field can be picked from: a path, where the rows are in the answer, and which keys are the value and the label. `needs` names the fields that must be filled first. |
| `actions` | Ready actions: method, path, body and the fields they are filled from, each with its words. A value is escaped by where it lands, path or JSON body. |

A service can also describe `events`, and every one of them becomes a way to start a pipeline:

```js
events: [{
  id: 'card',
  name: { en: 'New card' },
  path: '/api/boards/{board}/cards',
  items: 'cards',
  key: 'id',
  fields: [{ id: 'board', required: true, list: 'boards', words: { en: { label: 'Board' } } }],
  outputs: [{ path: 'title', words: { en: 'Title' } }],
}],
```

`path` is asked with GET once a minute, `items` says where the rows are in the answer (empty when the answer
is the list itself) and `key` names what tells one row from another. A row whose key was not there at the last
check is new. `outputs` are the fields of a row offered for the title and description of the task.

An action can also have:

| Field | What it is |
|---|---|
| `group` | Words of the group the action is listed under, such as "Issues". Actions with the same group stand together in the picker. |
| `outputs` | The fields of the answer worth using in later steps: `{ path: 'number', words: { en: 'Number' } }`. They are in "Insert value" of every later step before the step has ever run. |

And a field of an action:

| Field | What it is |
|---|---|
| `required` | The step waits for a person when it is empty. |
| `long` | A text of several lines. |
| `list` | The list of the service the value is picked from. |
| `choices` | A fixed set to pick from: `[{ value: 'squash', words: { en: 'Squash' } }]`. Not together with `list`. |
| `numeric` | The value is sent as a number where it is the whole of a body value. |
| `whole` | In a path the value is one segment: its slashes are escaped. |

The body is a JSON template. A value that is exactly one field, `"{title}"`, is left out of the request when
that field is empty, so an optional field never sends an empty text.

A description is checked when it is added, and a plugin with a wrong one is shown as failed with the reason:

- every `{name}` in a path or a body is one of the fields of that action, and in a list path one of its `needs`.
  Braces that are not a field, as in a GraphQL query, are written with spaces inside: `{ id }`;
- a field's `list` is one of the lists of the service, and what that list needs are fields of the same action;
- ids are not repeated;
- the connection form takes only the keys DuckDock stores: `token`, `api_key`, `bot_token`, `email`, `site`,
  `url`, `header_name`, `header_value`, `client_id`, `client_secret`, `auth_url`, `token_url`, `scope`.

### An example instead of a test

An action, a list or an event may carry an `example`, and it should: this is how an integration is tested.
You write no test code, use no real key and no network.

```js
{
  id: 'issue', method: 'POST', path: '/repos/{repo}/issues', body: '{"title":"{title}","body":"{text}"}',
  fields: [repo, title, note], outputs: [{ path: 'number', words: { en: 'Number' } }],
  example: {
    values: { repo: 'acme/shop', title: 'Add promo codes', text: 'Details' },
    sends: { path: '/repos/acme/shop/issues', body: { title: 'Add promo codes', body: 'Details' } },
    answer: { number: 43 },
  },
}
```

Take `sends` and `answer` from the documentation of the service, not from what DuckDock builds. When the
description is added DuckDock builds the request from `values` and compares: a different path or body, a
required field left empty, or an answer field of `outputs` that the sample answer does not have fails the
plugin with the reason. A list gives `{ values, asks, answer, options }`, an event `{ values, asks, answer, keys }`.

### Several products on one sign-in

When one sign-in opens several products, describe the account once with `api.service` and each product with
`api.product({ id, account, name, base, scopes, actions, lists, events })`. A product has no connection form:
it uses the connection of its account, and the sign-in asks for the `scopes` of all its products together.

Words need `en`. When the plugin is turned off the service leaves
the catalogue; its connections stay stored and a step that uses one waits for a person with the reason.

## A command

| Field | What it is |
|---|---|
| `name` | `<plugin id>.<verb>`. |
| `effect` | `read` changes nothing, `write` changes data, `destructive` cannot be undone from the interface. |
| `description` | What the command does. Agents read it to decide when to call the command, so write it for them. |
| `input` | The shape of the input, made with `api.z`. It is the only check of the input. |
| `run(input, actor)` | Does the work and returns the output. |
| `lead` | Optional: how the lead agent may run it. `ask` makes it ask a person first, `draft` lets it only propose the command as a [draft](../concepts/drafts.md) the person saves, `never` hides the command from it. |

A person's role allows command effects, so `effect` must be honest. Without `lead`, the lead agent runs a `read`
or `write` command freely and asks a person before a `destructive` one.

## A tool for agents

A command is reachable by the lead agent through its list of commands. A tool is put straight into an agent's
hands: it appears in the agent's own list of tools, so the agent uses it without looking it up.

```js
api.tool({
  name: 'log_hours',
  for: 'task',
  roles: ['work'],
  effect: 'write',
  description: 'Record the hours spent on the task, with a short note.',
  input: api.z.object({ hours: api.z.number().positive(), note: api.z.string() }),
  run: ({ hours, note }, actor) => ({ logged: hours, by: actor.kind }),
});
```

| Field | What it is |
|---|---|
| `name` | Lowercase letters, digits and `_`. The agent sees it as `<plugin id>_<name>` (a `-` in the id becomes `_`). |
| `for` | `task` (agents working on a task), `lead` (the lead agent in the chat) or `both`. |
| `roles` | For task agents: `work`, `review` or both. Leave it out for every role. |
| `effect`, `description`, `input`, `run` | As for a command. `input` must be `api.z.object(...)`. |

A tool is a command of the plugin as well, named `<plugin id>.<name>`, so a person or a pipeline can run it too,
and the same rights apply everywhere: a step that only reads gets only `read` tools; the lead agent in read-only
mode does not write; it asks a person before a `destructive` tool. When `run` throws or does not answer within two
minutes, the agent gets the reason as the answer.

A plugin turned on during an agent's session gives its tools to the agent's next session.

## What a plugin needs

A plugin that builds on others says so in its manifest. It does not turn on until the
plugins it needs are on, and the plugins page shows each need and whether it is met.

```json
{ "id": "estimates-report", "name": "Estimates report", "api": 1, "entry": "index.js",
  "requires": { "plugins": ["estimates"], "services": ["github"] } }
```

Everything plugins and services bring is in one map: the lead agent and other tools ask
`capability.list` (step types, service actions with the connection they need, tools,
commands, task fields, actions and badges) and `capability.describe` for the inputs and
outputs of one. A pipeline that uses something that is gone says what it lacks in the
editor and in the new task dialog.

## Fields, actions and badges of tasks

A plugin can extend every task. A field becomes a task property in every project, named
`<plugin>.<field>`: it shows among the task properties, filters and sorts like any other.
Step texts cannot take it as a value yet: `{{task.props.…}}` reads only names without a dot. An action appears in the menu of
every task and runs one of the plugin's own commands with `task_id`; the lead agent reaches
the same command. A badge is computed for each task when the board is drawn.

```js
export default {
  id: 'estimates',
  register(api) {
    api.taskField({ id: 'points', name: { en: 'Points' }, type: 'number' });
    api.command({
      name: 'estimates.double', effect: 'write', description: 'Double the points of a task.',
      input: api.z.object({ task_id: api.z.string() }),
      run: ({ task_id }) => ({ doubled: task_id }),
    });
    api.taskAction({ id: 'double', label: { en: 'Double the points' }, command: 'estimates.double' });
    api.taskBadge({ id: 'big', compute: (task) => (JSON.parse(task.props || '{}')['estimates.points'] > 5 ? { text: 'big', tone: 'red' } : null) });
  },
};
```

A field takes the types of task properties: `select` (with `options`), `text`, `number`,
`date`, `checkbox`. A badge tone is `gray`, `blue`, `green`, `yellow`, `red` or `purple`.
Everything goes away when the plugin is turned off.

## A document format

Agents search the documents of a project's repository in every format DuckDock can read: Markdown and text, PDF,
Word, Excel, CSV, PowerPoint, HTML and pictures come with it. `api.documentParser` adds a format: the file extensions and MIME types it takes, and a
`parse` that turns the bytes into Markdown (headings become the sections of the search) or into numbered pages
(a finding then cites the page).

```js
api.documentParser({
  id: 'org',
  name: 'Org notes',
  extensions: ['.org'],
  mimeTypes: ['text/org'],
  parse: async (bytes) => ({ kind: 'markdown', text: new TextDecoder().decode(bytes).replace(/^\*+/gm, (stars) => '#'.repeat(stars.length + 1)) }),
});
```

When a file cannot be read, return `{ kind: 'unreadable', reason, detail }` with the reason `no_text`,
`encrypted`, `failed`, `empty` or `too_large`: the file is listed as left out with it. One extension belongs to
one format. The format goes away when the plugin is turned off.

## Hearing what happens and deciding before it happens

`api.on(event, listener)` calls the listener after something happened. It cannot stop anything, and when it throws
or its promise fails, the reason goes to the plugin's log (shown in <Label>Settings › Plugins</Label>) and the work goes on.

| Event | What the listener gets |
|---|---|
| `task.changed` | `{ id, project_id, title, status, stage_id, kind, parent_id, author }` |
| `task.deleted` | `{ id }` |
| `task.event` | `{ task_id, kind, author, text }`: a line of the task's history |
| `chat.message` | `{ project_id, role, text }` |
| `flow.changed` | `{ id, name, by }`: a pipeline was saved |
| `run.over` | `{ task_id, how }`: `done`, `stopped` or `deleted` |
| `task.failed` | `{ task_id, reason }` |
| `hold.repeated` | `{ task_id, reason, repeats, text }`: the same step stopped for the same reason `repeats` times in a row |
| `run.failed` | `{ task_id, failure, error, fingerprint }`: an agent run failed; runs that fail the same way share the fingerprint |
| `task.created` | `{ task_id }` |
| `task.moved` | `{ task_id, from, to, by }`: the task's state before and after, and who moved it |
| `task.waits` | `{ task_id }`: the task waits for a person |
| `step.finished` | `{ task_id, step, kind, outcome }` |
| `evidence.recorded` | `{ task_id, kind, status, source }` |
| `evidence.outdated` | `{ task_id, records }` |
| `decision.made` | `{ task_id, kind, decider, by }` |
| `task.scored` | `{ task_id, outcome, returns, cost, agent, agent_first_time }`: the task got its outcome (`first_time`, `after_returns`, `returned`, `failed`, `undone`); `agent_first_time` is the per cent of that agent's tasks in the project accepted the first time over 30 days |
| `schedule.fired` | `{ task_id, trigger }`: a schedule created the task |
| `service.event` | `{ task_id, trigger, key }`: a service event or a signed webhook delivery created the task |
| `pull_request.changed` | `{ task_id, number, state, review, checks }`: the task's pull request changed |

The same events start the project's rules, so a rule and a plugin hear one list.

Fields are only ever added to these, never renamed or taken away, so a listener written today keeps working.

`api.guard(event, policy)` asks the plugin before something happens:

- **`tool.call`** — before a task agent or the lead agent calls a tool. The policy gets
  `{ tool, input, agent, who, project_id, task_id }` (`who` is `task` or `lead`) and answers
  `{ allow: false, reason }` to refuse, or nothing to let it pass. It may answer with a promise. A policy that
  throws or does not answer within five seconds refuses: a rule that cannot be checked does not let things through.
  The agent sees the reason, prefixed with the plugin's id.
- **`flow.publish`** — before a pipeline is saved live or published. The policy gets
  `{ name, steps: [{ name, kind, settings }], edges: [{ from, to, on }] }` and answers a list of problems; any
  problem keeps the pipeline from going live, and the person sees it with the plugin's id. This policy answers at
  once, without a promise.

```js
api.guard('tool.call', (call) =>
  call.who === 'task' && call.tool === 'memory_save' ? { allow: false, reason: 'memory is written by people here' } : undefined);
```

## Settings

```js
api.settings(api.z.object({
  token: api.secret().describe('Token of the board'),
  board: api.z.string().default('main').describe('Which board to post to'),
  limit: api.z.number().int().min(1).max(10).default(3),
  loud: api.z.boolean().default(false),
  tone: api.z.enum(['warm', 'formal']).default('warm'),
}));
const board = api.setting('board');
```

A plugin declares its settings once, as an object made with `api.z`. <Label>Settings › Plugins</Label> draws the form from
it: text, numbers, a checkbox for `boolean`, a list for `enum`, and a password field for `api.secret()`; the
`describe` text is the field's hint and a default shows inside an empty field. What a person saves is checked
against the same shape, so a wrong value is refused with the reason and the plugin never sees it.

A secret is stored encrypted, like the keys of connections, and is never sent back to the interface — the form only
says whether it is set; leaving it empty keeps the stored one. `api.setting(key)` always reads the value saved now,
so a plugin does not need to be turned off and on after a change. The lead agent may change settings only with a
person's consent.

## Its own data

A plugin keeps data in one of two places: its own database, for tables of its own, or the state, for small values
kept by key.

```js
const { sqliteTable, text, integer } = api.sqlite;
const { desc } = api.drizzle;
const notes = sqliteTable('notes', { text: text().notNull(), at: integer().notNull() });
const db = api.store({ migrations: [
  { id: '0001_notes', up: ['CREATE TABLE notes (text TEXT NOT NULL)'] },
  { id: '0002_note_time', up: ['ALTER TABLE notes ADD COLUMN at INTEGER NOT NULL DEFAULT 0'] },
  { id: '0003_first_note', up: (db) => { db.insert(notes).values({ text: 'hello', at: Date.now() }).run(); } },
] });
db.insert(notes).values({ text: 'again', at: Date.now() }).run();
const latest = db.select().from(notes).orderBy(desc(notes.at)).limit(10).all();
```

`api.store` opens a SQLite database of the plugin's own, in DuckDock's data folder under `plugin-data/<id>/data.db`,
not in the plugin's folder: updating or reinstalling the plugin keeps the data. It answers a
[Drizzle](https://orm.drizzle.team) database over that file. Describe the tables with `api.sqlite` (the builders of
`drizzle-orm/sqlite-core`) and write conditions with `api.drizzle` (`eq`, `and`, `desc`, `sql`, `count`, …), so the
plugin needs no packages of its own.

Each migration has an `id` and `up`: a list of SQL statements, or a function given the database, for moving data.
The database keeps the ids that ran, so a migration runs once, and a new one runs when a version of the plugin that
has it turns on; the order of the list is the order new ones run in. Each runs in a transaction of its own: one
that fails is rolled back whole, the plugin is shown as failed with the reason, and the migrations before it stay.
Before new migrations run on a database that has data, a copy of it is put into `plugin-data/<id>/backups` (the last
five are kept). A database whose journal names a migration the plugin does not have was written by a newer version of
the plugin, and it is not opened. SQL made by `drizzle-kit generate` in the plugin's own repository fits `up` as it is:
split it at `--> statement-breakpoint`.

```js
const seen = api.state('seen');
seen.set('last-task', { id: 'T-12' });
seen.set('greeting', 'hello', { ttl_ms: 60_000 });
seen.get('last-task');
seen.entries();
seen.delete('greeting');
```

`api.state(namespace)` keeps JSON values by key in DuckDock's own database, under the plugin's id: another plugin
cannot read them. A namespace (`default` when none is given) holds at most 10 000 keys and 8 MB, and one value at
most 1 MB; a write past that is refused. A value set with `ttl_ms` is gone after that many milliseconds.

Turning a plugin off keeps its data. Removing it asks what happens to the data: with it, the database, the state,
the plugin's values on tasks and its settings are deleted; without it, they stay for a reinstall and `plugins list`
shows them under data without a plugin, with `plugins forget-data <id>` to delete them later.

## 4. Try it and turn it on

Try the folder before installing it. Nothing is kept: DuckDock reads the manifest, loads the plugin and says
what it would add, or why it fails.

```sh
duckdock plugins check ./release-notes
```

Then put it into the plugins folder. `--link` links your folder instead of copying it, so you keep working on
the plugin in place.

```sh
duckdock plugins install ./release-notes --link
```

A plugin is off until a person who may manage DuckDock turns it on.

```sh
duckdock plugins enable release-notes
duckdock plugins list
```

`plugins list` shows every plugin with its state (`on`, `off` or `failed`), the reason when it failed, and the
step types and commands it added. It also notices folders added since the start, and lists the data removed plugins
left behind.

Now the step type is in the editor's list, and the command answers:

```sh
duckdock run release-notes.count path=/path/to/CHANGELOG.md
```

After you change the code, have DuckDock read it again:

```sh
duckdock plugins reload release-notes
```

To take it away again:

```sh
duckdock plugins disable release-notes
duckdock plugins remove release-notes --keep-data
```

`disable` takes the plugin's step types and commands away at once. `remove` also deletes it from the plugins
folder; for a linked plugin only the link goes and your folder stays. It needs one of `--keep-data` and
`--with-data`, which say what happens to the plugin's data. The built-in plugins cannot be turned off.

`duckdock plugins init <id>` writes a new plugin with one step and one command to start from.

## Installing from git

A plugin can be installed from a git address, optionally at a branch, a tag or a commit:

```sh
duckdock plugins install https://example.com/team/release-notes.git
duckdock plugins install https://example.com/team/release-notes.git --ref v1.2.0
```

When the plugin has a `package.json`, its dependencies are installed without running their install scripts.

`duckdock plugins update <id>` moves the plugin to the newest commit of its branch, or to the `--ref` you
name. If the new version does not load, the previous commit comes back and the update is refused with the
reason. A plugin installed at a full commit id is pinned: it moves only when you name a new `--ref`.

## When it does not load

| What `plugins list` says | Cause |
|---|---|
| The manifest is broken | `plugin.json` is not valid JSON, or a field is missing or too long. |
| The folder name differs | The `id` in the manifest is not the folder's name. |
| The contract version differs | `api` is not the version this DuckDock speaks. |
| The entry is missing | The `entry` file does not exist, or points outside the folder. |
| The entry is wrong | The default export has no `register` function, or its `id` is not the manifest's. |
| A name must start with the id | A step type, a service or a command is not named `<plugin id>.…`. |
| Already registered | A step type or a command of that name exists. |

## The interface of a plugin

A plugin can put its own interface into DuckDock: a page with a tab in the side rail, a tab inside every task,
its own way to show a fenced block in an agent's answer, a panel for its own pipeline step, a mark in the status
line, or a replacement for a built-in page. There is no limit on what the page shows: it is your own React
component, so it can hold a table of your game's units, an embedded design file, a chart, anything.

Declare it in `plugin.json`:

```json
"ui": {
  "entry": "ui/index.js",
  "css": "ui/style.css",
  "tab": { "view": "math", "title": { "en": "Math" }, "icon": "code", "position": "after:code" },
  "slots": ["task:tab", "render:calc", "status"]
}
```

- `entry` and `css` live in the plugin's `ui` folder; DuckDock serves only that folder, and only while the plugin is on.
- `tab.view` is the plugin's id, or starts with `<id>.`. `position` is `end`, `after:<view>` or `before:<view>`.
  `override: "<built-in view>"` replaces that page instead of adding a tab; `hidden: true` registers the page without a tab.
  `tag: { "en": "beta" }` puts a small mark on the tab in the rail and in its hint (up to 12 characters).
  The rail shows For me, Board, Live, Knowledge, Agents and Pipelines; the other screens sit in
  <Label>More sections</Label>. A tab placed among the first six stays on the rail; one placed among the others,
  or at the `end`, goes into <Label>More sections</Label>.
- When you change a file in `ui`, the open DuckDock reloads the plugin's interface by itself.

The script needs no build step. It takes React and everything else from `window.__DUCKDOCK_PLUGIN_SDK__` and
registers itself with `window.__DUCKDOCK_PLUGINS__`:

```js
(function () {
  const sdk = window.__DUCKDOCK_PLUGIN_SDK__;
  const plugins = window.__DUCKDOCK_PLUGINS__;
  const { React, command, components } = sdk;
  const h = React.createElement;
  function Page({ project, tasks }) { return h(components.Text, null, `${project?.name}: ${tasks.length} tasks`); }
  plugins.register('math', Page);
  plugins.registerSlot('math', 'task:tab', ({ task }) => h('div', null, task.title), { label: 'Math' });
})();
```

### What the SDK gives

| Name | What it is |
| --- | --- |
| `sdkVersion` | Version of this contract. Additions do not change the major number. |
| `React`, `hooks` | React itself and `useState`, `useEffect`, `useCallback`, `useMemo`, `useRef`, `useContext`, `createContext`, plus `useLanguage()` and `useDark()`. |
| `command(name, input)` | Runs a DuckDock command with the rights of the person at the screen and returns its output. A plugin's own commands and tools are commands too (`<id>.<name>`). |
| `api(path, method, body)` | A plain request to the DuckDock server. |
| `components` | `Badge`, `Button`, `Dialog`, `DialogHeader`, `DropdownMenu`, `Selector`, `StatusDot`, `Switch`, `Tab`, `TabList`, `Text`, `TextArea`, `TextInput`. |
| `onTaskEvent(listener)` | Calls `listener` with every new event of a task as it happens (a tool call with its input in `detail`, an agent message, a review verdict, a note) and returns the function that stops listening. Earlier events of a task come from `api('/tasks/<id>/events')`. |
| `notify(text)` | A short message at the bottom of the window. |
| `navigate.view(view)`, `navigate.task(project, task)` | Open a page or a task. |

A page gets `state` (what the whole screen shows: projects, tasks, agents, pipelines), `project` (the open one) and
`tasks` (the tasks of that project); they change as the server reports changes, so the page needs no polling.

### Places

| Slot | Where | Props |
| --- | --- | --- |
| `rail` | The side rail, after the tabs | none |
| `header-right` | The bar above the page | none |
| `status` | The line under the chat | `project` |
| `overlay` | Above everything | none |
| `<view>:top`, `<view>:bottom` | Above and below a page (`mine`, `board`, `pipelines`, `agents`, `memory`, `code`, `review`, `customize`, `settings`) and `chat:top`, `chat:bottom` | `project` for chat |
| `task:tab` | A tab in every task; pass `{ label }` | `task`, `project` |
| `render:<language>` | A fenced block of that language in an agent's answer, a report or a knowledge page | `code`, `language` |
| `step:<step type>` | The settings panel of a pipeline step of that type | `step`, `set` |
| `view:<extension>` | How a file of that extension is shown: large in a task's chat and events, as a preview under Made in this task, as a thumbnail beside a step, and in the full-screen viewer | `src`, `name`, `path`, `fit` |

### A viewer for a file type

DuckDock shows the pictures a task makes or looks at (`png`, `jpg`, `jpeg`, `webp`, `gif`, `svg`) through the
`view:<extension>` slot, registered by the built-in `duckdock.pictures` the same way a plugin registers. A plugin adds
a file type by registering a viewer for its extension; files of that type that a task changed then show beside the
pictures, and the full-screen viewer pages through them with the rest (arrows, Home and End, Esc to close). The last
viewer registered for an extension is the one used, so a plugin can also replace the built-in picture viewer.

```js
function ModelView({ src, name, fit }) {
  if (fit === 'thumb') return h('span', { className: 'my-model-thumb', title: name }, '3D');
  return h('model-viewer', { src, alt: name, 'camera-controls': true, style: { width: '100%', height: fit === 'full' ? '80vh' : '320px' } });
}
plugins.registerSlot('glb-viewer', 'view:glb', ModelView);
```

`src` is the address DuckDock serves the file from: the task's working copy, or the delivered commit once the copy is
gone. Only files inside the copy are served, never a link out of it or git's own folder. `fit` says where the viewer
is drawn: `thumb` (a small mark beside a step), `tile` (a preview under Made in this task), `large` (in the chat and the
events) or `full` (the full-screen viewer).

A slot that throws is hidden and the rest of the screen keeps working. A complete example that uses a page, a task
tab, a rendered block, a status mark, a tool for agents and its own storage is in `docs/examples/plugins/math`.
